// Jeo Stone Studio — desktop preload: the one thing the studio page may ask
// of the app. Windows' print dialog often has no PDF printer, so "Save PDF"
// goes straight to a file here.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("jeoDesktop", {
  /** Save a PDF: of `html` when given, else of the studio page as printed. Resolves to the file path, or "" when cancelled. */
  savePdf: (html, name) => ipcRenderer.invoke("jeo:save-pdf", { html: typeof html === "string" ? html : "", name: typeof name === "string" ? name : "" }),
});
