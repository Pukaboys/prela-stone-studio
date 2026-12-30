// Jeo Stone Studio — desktop shell (Electron main process).
//
// The desktop app runs the same Node.js server as the website (vinext
// standalone build), privately on 127.0.0.1, and shows it in a window.
// Projects and slab photos are stored on this computer in
//   Windows: %APPDATA%\Jeo Stone Studio\data
//   macOS:   ~/Library/Application Support/Jeo Stone Studio/data
"use strict";

const { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, session, shell } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const PREFERRED_PORT = 47821;
const isMac = process.platform === "darwin";

// Packaged: the server is sealed in one archive next to the app
// (resources/server.asar, see desktop/before-pack.cjs).
// Development (`pnpm desktop`): use the fresh build in dist/standalone.
const serverDir = app.isPackaged
  ? path.join(process.resourcesPath, "server.asar")
  : path.join(__dirname, "..", "..", "dist", "standalone");

/**
 * The packaged server must be exactly the one this app was built with: its
 * SHA-256 is stored in server-integrity.json inside app.asar (which Electron
 * checks itself at start). A changed server (e.g. a licence check removed)
 * is refused.
 */
function verifyServer() {
  if (!app.isPackaged) return;
  // original-fs reads the archive as a file (plain fs would open it like a folder).
  const ofs = require("original-fs");
  const expected = require("./server-integrity.json").sha256;
  const hash = crypto.createHash("sha256");
  const fd = ofs.openSync(serverDir, "r");
  try {
    const buf = Buffer.alloc(4 * 1024 * 1024);
    let n;
    while ((n = ofs.readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, n));
  } finally {
    ofs.closeSync(fd);
  }
  if (hash.digest("hex") !== expected) throw new Error("The app's files were changed or are damaged. Please reinstall Jeo Stone Studio.");
}

// The smoke test must never write into the user's real projects folder.
if (process.env.JEO_SMOKE_TEST === "1")
  app.setPath("userData", path.join(require("node:os").tmpdir(), `jeo-smoke-${Date.now()}`));

if (!app.requestSingleInstanceLock()) app.quit();

let mainWindow = null;
let baseUrl = "";

// A new random key at every start. The local server only answers requests
// that carry it (see lib/studio-access.ts → desktopRequestOk); this app adds
// it to its own window's requests, so web pages open in the customer's
// browser cannot use the server on 127.0.0.1.
const DESKTOP_KEY = crypto.randomBytes(32).toString("hex");
const DESKTOP_HEADER = "X-Jeo-Desktop";

/**
 * Key that encrypts the licence in the data folder, kept encrypted by the
 * operating system (Windows DPAPI / macOS Keychain) so a copied data folder
 * cannot be used on another computer or by another user.
 */
function dataKey() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return "";
    const file = path.join(app.getPath("userData"), "data-key.bin");
    if (fs.existsSync(file)) {
      try {
        return safeStorage.decryptString(fs.readFileSync(file));
      } catch (error) {
        console.error("Could not read the data key; a new one is made (sign in to the app again).", error);
      }
    }
    const key = crypto.randomBytes(32).toString("hex");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, safeStorage.encryptString(key));
    return key;
  } catch (error) {
    console.error("Encryption is not available; the licence is stored unencrypted.", error);
    return "";
  }
}

/** Only web and mail links leave the app (never file:, custom protocols, ...). */
function openOutside(url) {
  try {
    if (["https:", "http:", "mailto:"].includes(new URL(url).protocol)) shell.openExternal(url);
  } catch {
    // not a valid URL: ignore
  }
}

/**
 * Before the rename the app was "Prela Stone Studio" and kept its data in
 * that app-data folder. Copy it into the new folder once so nothing is lost.
 */
function migrateOldData(dataDir) {
  const old = path.join(app.getPath("appData"), "Prela Stone Studio", "data");
  try {
    if (fs.existsSync(old) && !fs.existsSync(dataDir)) fs.cpSync(old, dataDir, { recursive: true });
  } catch (error) {
    console.error("Could not copy data from the old app folder", error);
  }
}

/** A free localhost port, preferring a fixed one so the app's origin is stable. */
function findPort(preferred) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => {
      const any = net.createServer();
      any.listen(0, "127.0.0.1", () => {
        const { port } = any.address();
        any.close(() => resolve(port));
      });
    });
    probe.listen(preferred, "127.0.0.1", () => probe.close(() => resolve(preferred)));
  });
}

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { method: "HEAD" });
      if (res.status < 500) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("The studio server did not start in time.");
}

async function startServer() {
  const port = await findPort(PREFERRED_PORT);
  process.env.PORT = String(port);
  process.env.HOST = "127.0.0.1";
  process.env.NODE_ENV = "production";
  process.env.DATA_DIR = path.join(app.getPath("userData"), "data");
  migrateOldData(process.env.DATA_DIR);
  // Enables desktop-only features in the server (website sync).
  process.env.JEO_DESKTOP = "1";
  process.env.JEO_DESKTOP_KEY = DESKTOP_KEY;
  process.env.JEO_DATA_KEY = dataKey();
  // Where licences are activated and checked.
  process.env.JEO_LICENSE_SERVER = LICENSE_SERVER;
  verifyServer();
  // server.js reads PORT/HOST and starts listening when imported.
  await import(pathToFileURL(path.join(serverDir, "server.js")).href);
  baseUrl = `http://127.0.0.1:${port}`;
  // Add the key to every request this app makes to its own server.
  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    if (isInternal(details.url)) details.requestHeaders[DESKTOP_HEADER] = DESKTOP_KEY;
    callback({ requestHeaders: details.requestHeaders });
  });
  await waitForServer(baseUrl + "/");
}

function isInternal(url) {
  return url === baseUrl || url.startsWith(baseUrl + "/");
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: "Jeo Stone Studio",
    backgroundColor: "#141a1e",
    show: false,
    autoHideMenuBar: !isMac,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // Only adds window.jeoDesktop.savePdf (see preload.cjs).
      preload: path.join(__dirname, "preload.cjs"),
      // No developer tools in the version customers get.
      devTools: !app.isPackaged,
    },
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());

  // Keep the window on the studio; open any other link in the browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isInternal(url)) openOutside(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isInternal(url)) {
      event.preventDefault();
      openOutside(url);
    }
  });

  mainWindow.loadURL(baseUrl + "/studio");
  mainWindow.on("closed", () => (mainWindow = null));
}

// ---------------------------------------------------------------- PDF
// "Save PDF" in the studio: ask where, write the PDF, open it. The Windows
// print dialog often lists no PDF printer, so this does not go through it.
const MAX_PDF_HTML = 40 * 1024 * 1024;
ipcMain.handle("jeo:save-pdf", async (event, request) => {
  const sender = event.sender;
  if (!mainWindow || sender !== mainWindow.webContents || !isInternal(event.senderFrame?.url || "")) return "";
  const html = typeof request?.html === "string" ? request.html : "";
  if (html.length > MAX_PDF_HTML) throw new Error(tr("The document is too large to save as PDF."));
  const clean = String(request?.name || "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 120);
  // The smoke test saves without asking (JEO_SMOKE_PDF names the folder).
  const smokeDir = process.env.JEO_SMOKE_TEST === "1" ? process.env.JEO_SMOKE_PDF : "";
  const { canceled, filePath } = smokeDir
    ? { canceled: false, filePath: path.join(smokeDir, (clean || "Jeo Stone Studio") + ".pdf") }
    : await dialog.showSaveDialog(mainWindow, {
        title: tr("Save PDF"),
        defaultPath: path.join(app.getPath("documents"), (clean || "Jeo Stone Studio") + ".pdf"),
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
  if (canceled || !filePath) return "";
  const options = { printBackground: true, pageSize: "A4", preferCSSPageSize: true, margins: { marginType: "default" } };
  let data;
  if (html) {
    // A hidden, script-free window for the document (its images may come from the studio).
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    try {
      await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html), { baseURLForDataURL: baseUrl + "/" });
      data = await win.webContents.printToPDF(options);
    } finally {
      win.destroy();
    }
  } else data = await sender.printToPDF(options);
  await fs.promises.writeFile(filePath, data);
  if (!smokeDir) shell.openPath(filePath);
  return filePath;
});

// ---------------------------------------------------------------- language
// The menu and the app's own messages follow the language chosen in the
// studio (lib/i18n.ts keeps it in the "jeo-lang" cookie), else the
// computer's language. English is the key, as on the website.
const TEXTS = {
  sq: {
    "Save PDF": "Ruaj PDF", "The document is too large to save as PDF.": "Dokumenti është shumë i madh për t’u ruajtur si PDF.",
    File: "Skedari", "Open Data Folder": "Hap dosjen e të dhënave", Exit: "Dil", Close: "Mbyll",
    Edit: "Ndrysho", Undo: "Zhbëj", Redo: "Ribëj", Cut: "Prit", Copy: "Kopjo", Paste: "Ngjit", Delete: "Fshi", "Select All": "Përzgjidh të gjitha",
    View: "Pamja", Reload: "Ringarko", "Full Screen": "Ekran i plotë", "Actual Size": "Madhësia reale", "Zoom In": "Zmadho", "Zoom Out": "Zvogëlo",
    Window: "Dritarja", Minimize: "Minimizo", Help: "Ndihmë",
    "Check for Updates…": "Kontrollo për përditësime…", "My Account (website)": "Llogaria ime (faqja)", "Version {v}": "Versioni {v}",
    Download: "Shkarko", Later: "Më vonë",
    "Jeo Stone Studio {v} is available": "Jeo Stone Studio {v} është gati",
    "You have version {v}. Your account page opens in the browser; download and install it over this version — your projects stay.":
      "Keni versionin {v}. Faqja e llogarisë hapet në shfletues; shkarkojeni dhe instalojeni mbi këtë version — projektet tuaja mbeten.",
    "You have the latest version.": "Keni versionin më të ri.", "Version {v}.": "Versioni {v}.",
    "Could not check for updates.": "Përditësimet nuk u kontrolluan dot.",
    "Jeo Stone Studio could not start": "Jeo Stone Studio nuk u nis dot",
  },
  it: {
    "Save PDF": "Salva PDF", "The document is too large to save as PDF.": "Il documento è troppo grande per essere salvato come PDF.",
    File: "File", "Open Data Folder": "Apri cartella dati", Exit: "Esci", Close: "Chiudi",
    Edit: "Modifica", Undo: "Annulla", Redo: "Ripeti", Cut: "Taglia", Copy: "Copia", Paste: "Incolla", Delete: "Elimina", "Select All": "Seleziona tutto",
    View: "Visualizza", Reload: "Ricarica", "Full Screen": "Schermo intero", "Actual Size": "Dimensioni reali", "Zoom In": "Ingrandisci", "Zoom Out": "Riduci",
    Window: "Finestra", Minimize: "Riduci a icona", Help: "Aiuto",
    "Check for Updates…": "Cerca aggiornamenti…", "My Account (website)": "Il mio account (sito web)", "Version {v}": "Versione {v}",
    Download: "Scarica", Later: "Più tardi",
    "Jeo Stone Studio {v} is available": "È disponibile Jeo Stone Studio {v}",
    "You have version {v}. Your account page opens in the browser; download and install it over this version — your projects stay.":
      "Hai la versione {v}. La pagina del tuo account si apre nel browser: scarica la nuova versione e installala sopra questa — i tuoi progetti restano.",
    "You have the latest version.": "Hai l'ultima versione.", "Version {v}.": "Versione {v}.",
    "Could not check for updates.": "Impossibile cercare aggiornamenti.",
    "Jeo Stone Studio could not start": "Impossibile avviare Jeo Stone Studio",
  },
  de: {
    "Save PDF": "PDF speichern", "The document is too large to save as PDF.": "Das Dokument ist zu groß, um es als PDF zu speichern.",
    File: "Datei", "Open Data Folder": "Datenordner öffnen", Exit: "Beenden", Close: "Schließen",
    Edit: "Bearbeiten", Undo: "Rückgängig", Redo: "Wiederholen", Cut: "Ausschneiden", Copy: "Kopieren", Paste: "Einfügen", Delete: "Löschen", "Select All": "Alles auswählen",
    View: "Ansicht", Reload: "Neu laden", "Full Screen": "Vollbild", "Actual Size": "Originalgröße", "Zoom In": "Vergrößern", "Zoom Out": "Verkleinern",
    Window: "Fenster", Minimize: "Minimieren", Help: "Hilfe",
    "Check for Updates…": "Nach Updates suchen…", "My Account (website)": "Mein Konto (Website)", "Version {v}": "Version {v}",
    Download: "Herunterladen", Later: "Später",
    "Jeo Stone Studio {v} is available": "Jeo Stone Studio {v} ist verfügbar",
    "You have version {v}. Your account page opens in the browser; download and install it over this version — your projects stay.":
      "Sie haben Version {v}. Ihre Kontoseite öffnet sich im Browser; laden Sie die neue Version herunter und installieren Sie sie über diese – Ihre Projekte bleiben erhalten.",
    "You have the latest version.": "Sie haben die neueste Version.", "Version {v}.": "Version {v}.",
    "Could not check for updates.": "Die Suche nach Updates ist fehlgeschlagen.",
    "Jeo Stone Studio could not start": "Jeo Stone Studio konnte nicht gestartet werden",
  },
  es: {
    "Save PDF": "Guardar PDF", "The document is too large to save as PDF.": "El documento es demasiado grande para guardarlo como PDF.",
    File: "Archivo", "Open Data Folder": "Abrir carpeta de datos", Exit: "Salir", Close: "Cerrar",
    Edit: "Editar", Undo: "Deshacer", Redo: "Rehacer", Cut: "Cortar", Copy: "Copiar", Paste: "Pegar", Delete: "Eliminar", "Select All": "Seleccionar todo",
    View: "Ver", Reload: "Recargar", "Full Screen": "Pantalla completa", "Actual Size": "Tamaño real", "Zoom In": "Acercar", "Zoom Out": "Alejar",
    Window: "Ventana", Minimize: "Minimizar", Help: "Ayuda",
    "Check for Updates…": "Buscar actualizaciones…", "My Account (website)": "Mi cuenta (sitio web)", "Version {v}": "Versión {v}",
    Download: "Descargar", Later: "Más tarde",
    "Jeo Stone Studio {v} is available": "Jeo Stone Studio {v} está disponible",
    "You have version {v}. Your account page opens in the browser; download and install it over this version — your projects stay.":
      "Tienes la versión {v}. La página de tu cuenta se abre en el navegador; descarga la nueva versión e instálala sobre esta — tus proyectos se conservan.",
    "You have the latest version.": "Tienes la última versión.", "Version {v}.": "Versión {v}.",
    "Could not check for updates.": "No se pudieron buscar actualizaciones.",
    "Jeo Stone Studio could not start": "Jeo Stone Studio no pudo iniciarse",
  },
  fr: {
    "Save PDF": "Enregistrer en PDF", "The document is too large to save as PDF.": "Le document est trop volumineux pour être enregistré en PDF.",
    File: "Fichier", "Open Data Folder": "Ouvrir le dossier des données", Exit: "Quitter", Close: "Fermer",
    Edit: "Édition", Undo: "Annuler", Redo: "Rétablir", Cut: "Couper", Copy: "Copier", Paste: "Coller", Delete: "Supprimer", "Select All": "Tout sélectionner",
    View: "Affichage", Reload: "Recharger", "Full Screen": "Plein écran", "Actual Size": "Taille réelle", "Zoom In": "Zoom avant", "Zoom Out": "Zoom arrière",
    Window: "Fenêtre", Minimize: "Réduire", Help: "Aide",
    "Check for Updates…": "Rechercher des mises à jour…", "My Account (website)": "Mon compte (site web)", "Version {v}": "Version {v}",
    Download: "Télécharger", Later: "Plus tard",
    "Jeo Stone Studio {v} is available": "Jeo Stone Studio {v} est disponible",
    "You have version {v}. Your account page opens in the browser; download and install it over this version — your projects stay.":
      "Vous avez la version {v}. La page de votre compte s'ouvre dans le navigateur ; téléchargez la nouvelle version et installez-la par-dessus celle-ci — vos projets sont conservés.",
    "You have the latest version.": "Vous avez la dernière version.", "Version {v}.": "Version {v}.",
    "Could not check for updates.": "Impossible de rechercher des mises à jour.",
    "Jeo Stone Studio could not start": "Jeo Stone Studio n'a pas pu démarrer",
  },
  pt: {
    "Save PDF": "Guardar PDF", "The document is too large to save as PDF.": "O documento é demasiado grande para guardar como PDF.",
    File: "Ficheiro", "Open Data Folder": "Abrir pasta de dados", Exit: "Sair", Close: "Fechar",
    Edit: "Editar", Undo: "Anular", Redo: "Refazer", Cut: "Cortar", Copy: "Copiar", Paste: "Colar", Delete: "Eliminar", "Select All": "Selecionar tudo",
    View: "Ver", Reload: "Recarregar", "Full Screen": "Ecrã inteiro", "Actual Size": "Tamanho real", "Zoom In": "Ampliar", "Zoom Out": "Reduzir",
    Window: "Janela", Minimize: "Minimizar", Help: "Ajuda",
    "Check for Updates…": "Procurar atualizações…", "My Account (website)": "A minha conta (site)", "Version {v}": "Versão {v}",
    Download: "Descarregar", Later: "Mais tarde",
    "Jeo Stone Studio {v} is available": "O Jeo Stone Studio {v} está disponível",
    "You have version {v}. Your account page opens in the browser; download and install it over this version — your projects stay.":
      "Tem a versão {v}. A página da sua conta abre no navegador; descarregue a nova versão e instale-a por cima desta — os seus projetos mantêm-se.",
    "You have the latest version.": "Tem a versão mais recente.", "Version {v}.": "Versão {v}.",
    "Could not check for updates.": "Não foi possível procurar atualizações.",
    "Jeo Stone Studio could not start": "Não foi possível iniciar o Jeo Stone Studio",
  },
  el: {
    "Save PDF": "Αποθήκευση PDF", "The document is too large to save as PDF.": "Το έγγραφο είναι πολύ μεγάλο για αποθήκευση ως PDF.",
    File: "Αρχείο", "Open Data Folder": "Άνοιγμα φακέλου δεδομένων", Exit: "Έξοδος", Close: "Κλείσιμο",
    Edit: "Επεξεργασία", Undo: "Αναίρεση", Redo: "Επανάληψη", Cut: "Αποκοπή", Copy: "Αντιγραφή", Paste: "Επικόλληση", Delete: "Διαγραφή", "Select All": "Επιλογή όλων",
    View: "Προβολή", Reload: "Επαναφόρτωση", "Full Screen": "Πλήρης οθόνη", "Actual Size": "Πραγματικό μέγεθος", "Zoom In": "Μεγέθυνση", "Zoom Out": "Σμίκρυνση",
    Window: "Παράθυρο", Minimize: "Ελαχιστοποίηση", Help: "Βοήθεια",
    "Check for Updates…": "Έλεγχος για ενημερώσεις…", "My Account (website)": "Ο λογαριασμός μου (ιστότοπος)", "Version {v}": "Έκδοση {v}",
    Download: "Λήψη", Later: "Αργότερα",
    "Jeo Stone Studio {v} is available": "Το Jeo Stone Studio {v} είναι διαθέσιμο",
    "You have version {v}. Your account page opens in the browser; download and install it over this version — your projects stay.":
      "Έχετε την έκδοση {v}. Η σελίδα του λογαριασμού σας ανοίγει στον περιηγητή· κατεβάστε τη νέα έκδοση και εγκαταστήστε την πάνω από αυτήν — τα έργα σας διατηρούνται.",
    "You have the latest version.": "Έχετε την πιο πρόσφατη έκδοση.", "Version {v}.": "Έκδοση {v}.",
    "Could not check for updates.": "Δεν ήταν δυνατός ο έλεγχος για ενημερώσεις.",
    "Jeo Stone Studio could not start": "Δεν ήταν δυνατή η εκκίνηση του Jeo Stone Studio",
  },
  tr: {
    "Save PDF": "PDF olarak kaydet", "The document is too large to save as PDF.": "Belge PDF olarak kaydedilemeyecek kadar büyük.",
    File: "Dosya", "Open Data Folder": "Veri klasörünü aç", Exit: "Çıkış", Close: "Kapat",
    Edit: "Düzen", Undo: "Geri al", Redo: "Yinele", Cut: "Kes", Copy: "Kopyala", Paste: "Yapıştır", Delete: "Sil", "Select All": "Tümünü seç",
    View: "Görünüm", Reload: "Yeniden yükle", "Full Screen": "Tam ekran", "Actual Size": "Gerçek boyut", "Zoom In": "Yakınlaştır", "Zoom Out": "Uzaklaştır",
    Window: "Pencere", Minimize: "Simge durumuna küçült", Help: "Yardım",
    "Check for Updates…": "Güncellemeleri denetle…", "My Account (website)": "Hesabım (web sitesi)", "Version {v}": "Sürüm {v}",
    Download: "İndir", Later: "Daha sonra",
    "Jeo Stone Studio {v} is available": "Jeo Stone Studio {v} yayımlandı",
    "You have version {v}. Your account page opens in the browser; download and install it over this version — your projects stay.":
      "Sürüm {v} kullanıyorsunuz. Hesap sayfanız tarayıcıda açılır; yeni sürümü indirip bu sürümün üzerine kurun — projeleriniz korunur.",
    "You have the latest version.": "En son sürümü kullanıyorsunuz.", "Version {v}.": "Sürüm {v}.",
    "Could not check for updates.": "Güncellemeler denetlenemedi.",
    "Jeo Stone Studio could not start": "Jeo Stone Studio başlatılamadı",
  },
  pl: {
    "Save PDF": "Zapisz PDF", "The document is too large to save as PDF.": "Dokument jest zbyt duży, aby zapisać go jako PDF.",
    File: "Plik", "Open Data Folder": "Otwórz folder danych", Exit: "Zakończ", Close: "Zamknij",
    Edit: "Edycja", Undo: "Cofnij", Redo: "Ponów", Cut: "Wytnij", Copy: "Kopiuj", Paste: "Wklej", Delete: "Usuń", "Select All": "Zaznacz wszystko",
    View: "Widok", Reload: "Odśwież", "Full Screen": "Pełny ekran", "Actual Size": "Rzeczywisty rozmiar", "Zoom In": "Powiększ", "Zoom Out": "Pomniejsz",
    Window: "Okno", Minimize: "Minimalizuj", Help: "Pomoc",
    "Check for Updates…": "Sprawdź aktualizacje…", "My Account (website)": "Moje konto (strona)", "Version {v}": "Wersja {v}",
    Download: "Pobierz", Later: "Później",
    "Jeo Stone Studio {v} is available": "Dostępna jest nowa wersja Jeo Stone Studio: {v}",
    "You have version {v}. Your account page opens in the browser; download and install it over this version — your projects stay.":
      "Masz wersję {v}. Strona Twojego konta otworzy się w przeglądarce; pobierz nową wersję i zainstaluj ją na obecnej — Twoje projekty zostaną zachowane.",
    "You have the latest version.": "Masz najnowszą wersję.", "Version {v}.": "Wersja {v}.",
    "Could not check for updates.": "Nie udało się sprawdzić aktualizacji.",
    "Jeo Stone Studio could not start": "Nie udało się uruchomić Jeo Stone Studio",
  },
};
const LANG_COOKIE = "jeo-lang";
let lang = "en";

/** The text in the app's language; {v} is replaced by `v`. */
function tr(text, v = "") {
  return (TEXTS[lang]?.[text] ?? text).replace("{v}", v);
}

/** The computer's language when nothing was chosen in the studio. */
function systemLang() {
  const code = app.getLocale().slice(0, 2).toLowerCase();
  return code in TEXTS ? code : "en";
}

/** Read the studio's choice and rebuild the menu when it changes. */
async function followStudioLang() {
  const pick = async () => {
    const [cookie] = baseUrl ? await session.defaultSession.cookies.get({ url: baseUrl, name: LANG_COOKIE }) : [];
    const next = cookie && (cookie.value === "en" || cookie.value in TEXTS) ? cookie.value : systemLang();
    if (next !== lang) {
      lang = next;
      buildMenu();
    }
  };
  await pick().catch(() => {});
  session.defaultSession.cookies.on("changed", (_event, cookie) => {
    if (cookie.name === LANG_COOKIE) pick().catch(() => {});
  });
}

// ---------------------------------------------------------------- updates
// The website sells the app, issues licences and hosts the installers.
// Set "licenseServer" in desktop/app/package.json to the website address.
// For testing an unpackaged build, JEO_LICENSE_SERVER can point at a local server.
const LICENSE_SERVER = String(
  (!app.isPackaged && process.env.JEO_LICENSE_SERVER) || require("./package.json").licenseServer || "",
).replace(/\/+$/, "");

// Installed from the Microsoft Store (MSIX): the Store updates the app itself
// and does not allow it to send people elsewhere for new versions, so the
// update check is off there.
const STORE_INSTALL = process.windowsStore === true;

/** Compare "1.2.3" style versions: >0 when a is newer than b. */
function compareVersions(a, b) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

/**
 * Ask the website for the newest version and offer it. `manual` shows a
 * message even when the app is up to date or offline.
 */
async function checkForUpdates(manual = false) {
  try {
    if (!LICENSE_SERVER) throw new Error("No website is configured for updates.");
    const res = await fetch(`${LICENSE_SERVER}/api/app-version`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`The website replied ${res.status}`);
    const latest = String((await res.json()).version || "").replace(/^v/, "");
    if (latest && compareVersions(latest, app.getVersion()) > 0) {
      const { response } = await dialog.showMessageBox({
        type: "info",
        buttons: [tr("Download"), tr("Later")],
        defaultId: 0,
        cancelId: 1,
        message: tr("Jeo Stone Studio {v} is available", latest),
        detail: tr("You have version {v}. Your account page opens in the browser; download and install it over this version — your projects stay.", app.getVersion()),
      });
      if (response === 0) openOutside(`${LICENSE_SERVER}/account`);
    } else if (manual) {
      dialog.showMessageBox({ type: "info", message: tr("You have the latest version."), detail: tr("Version {v}.", app.getVersion()) });
    }
  } catch (error) {
    if (manual) dialog.showMessageBox({ type: "warning", message: tr("Could not check for updates."), detail: String(error?.message || error) });
  }
}

function buildMenu() {
  const openData = {
    label: tr("Open Data Folder"),
    click: () => shell.openPath(path.join(app.getPath("userData"), "data")),
  };
  // Each item names its role (which brings its shortcut) and a translated label.
  const item = (role, label) => ({ role, label: tr(label) });
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    { label: tr("File"), submenu: [openData, { type: "separator" }, isMac ? item("close", "Close") : item("quit", "Exit")] },
    {
      label: tr("Edit"),
      submenu: [
        item("undo", "Undo"),
        item("redo", "Redo"),
        { type: "separator" },
        item("cut", "Cut"),
        item("copy", "Copy"),
        item("paste", "Paste"),
        item("delete", "Delete"),
        { type: "separator" },
        item("selectAll", "Select All"),
      ],
    },
    {
      label: tr("View"),
      submenu: [
        item("reload", "Reload"),
        item("togglefullscreen", "Full Screen"),
        { type: "separator" },
        item("resetZoom", "Actual Size"),
        item("zoomIn", "Zoom In"),
        item("zoomOut", "Zoom Out"),
        ...(app.isPackaged ? [] : [{ type: "separator" }, { role: "toggleDevTools" }]),
      ],
    },
    { label: tr("Window"), role: "windowMenu", submenu: [item("minimize", "Minimize"), item("close", "Close")] },
    {
      label: tr("Help"),
      role: "help",
      submenu: [
        ...(STORE_INSTALL ? [] : [{ label: tr("Check for Updates…"), click: () => checkForUpdates(true) }]),
        { label: tr("My Account (website)"), click: () => LICENSE_SERVER && openOutside(`${LICENSE_SERVER}/account`) },
        { type: "separator" },
        { label: tr("Version {v}", app.getVersion()), enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.on("window-all-closed", () => {
  if (!isMac) app.quit();
});

app.on("activate", () => {
  if (app.isReady() && baseUrl && !BrowserWindow.getAllWindows().length) createWindow();
});

/**
 * `JEO_SMOKE_TEST=1`: start the server, load the studio in a hidden window,
 * print what rendered and whether saving works, then quit. Used to verify a
 * build without opening a window.
 */
async function smokeTest() {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, preload: path.join(__dirname, "preload.cjs") } });
  mainWindow = win;
  // Optional: activate with a test account first (JEO_SMOKE_EMAIL / JEO_SMOKE_PASSWORD).
  let activation = null;
  if (process.env.JEO_SMOKE_EMAIL) {
    const res = await fetch(baseUrl + "/api/desktop/licence", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl, [DESKTOP_HEADER]: DESKTOP_KEY },
      body: JSON.stringify({ action: "activate", email: process.env.JEO_SMOKE_EMAIL, password: process.env.JEO_SMOKE_PASSWORD }),
    });
    activation = res.status;
  }
  await win.loadURL(baseUrl + "/studio");
  await new Promise((r) => setTimeout(r, 2500));
  const report = await win.webContents.executeJavaScript(`(async () => {
    const save = await fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "", name: "Smoke test", slabs: [{ id: "s1", name: "x", w: 3200, h: 2000, thickness: 20, image: "/demo-slab.png" }], pieces: [], defects: [], kerf: 4, margin: 20 }) });
    const listRes = await fetch("/api/projects");
    const list = listRes.ok ? await listRes.json() : [];
    return {
      title: document.title,
      tabs: [...document.querySelectorAll("[data-slot=tabs-trigger]")].map((t) => t.textContent),
      pieceCards: document.querySelectorAll(".piece-card").length,
      activationScreen: !!document.querySelector(".signin-card"),
      licence: await (await fetch("/api/desktop/licence")).json(),
      saveStatus: save.status,
      savedProjects: listRes.ok ? list.length : "locked (" + listRes.status + ")",
      // JEO_SMOKE_PDF: save a document and the page as PDF into that folder.
      pdf: ${JSON.stringify(!!process.env.JEO_SMOKE_PDF)} && window.jeoDesktop
        ? [await window.jeoDesktop.savePdf("<h1>Smoke test</h1><img src='/demo-slab.png' width='300'>", "smoke-document"), await window.jeoDesktop.savePdf(undefined, "smoke-page")]
        : typeof window.jeoDesktop?.savePdf,
    };
  })()`);
  const line = "SMOKE " + JSON.stringify({ activation, ...report, dataDir: process.env.DATA_DIR, serverDir });
  console.log(line);
  // A packaged Windows app has no console: JEO_SMOKE_OUT names a file for the report.
  if (process.env.JEO_SMOKE_OUT) fs.writeFileSync(process.env.JEO_SMOKE_OUT, line + "\n");
  app.exit(0);
}

app.whenReady().then(async () => {
  lang = systemLang();
  buildMenu();
  try {
    await startServer();
    await followStudioLang();
    if (process.env.JEO_SMOKE_TEST === "1") return smokeTest();
    createWindow();
    // Quietly look for a newer release a few seconds after start (not in the Store version).
    if (!STORE_INSTALL) setTimeout(() => checkForUpdates(false), 5000);
  } catch (error) {
    if (process.env.JEO_SMOKE_TEST === "1") {
      const line = "SMOKE-FAILED " + (error instanceof Error ? error.message : String(error));
      console.error(line);
      if (process.env.JEO_SMOKE_OUT) fs.writeFileSync(process.env.JEO_SMOKE_OUT, line + "\n");
      return app.exit(1);
    }
    dialog.showErrorBox(
      tr("Jeo Stone Studio could not start"),
      `${error instanceof Error ? error.message : String(error)}\n\nServer folder: ${serverDir}`,
    );
    app.quit();
  }
});
