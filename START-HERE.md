# Jeo Stone Studio — source

Slab layout, vein matching and cut lists for stone fabricators (website and desktop app).

## Run locally

Install Node.js 22.13 or newer and pnpm, extract the ZIP, then open a terminal in the project folder:

    pnpm install --frozen-lockfile
    pnpm dev

Open http://localhost:5173 (or the address printed by the server).

To build:

    pnpm build

## Contents

- app/page.tsx: sales website (features, pricing, FAQ); app/site.css its styles
- app/login, app/account: sign in / free trial, licence, how to buy, downloads
- app/admin, components/admin: admin console with its own sign-in (customers, plans, activity, desktop app, security)
- app/studio/page.tsx: the studio (pieces, slab layout, 2D/3D assembly)
- app/api/auth, app/api/licence, app/api/admin: accounts, desktop licences, owner tools
- app/api/projects, app/api/images: saved projects and slab photos (per account)
- lib/model.ts: project data model and placement checks
- lib/plans.ts: prices, trial length, computers per licence

Storage is Cloudflare R2 when deployed there, otherwise files in DATA_DIR
(default ~/jeo-stone-studio-data) on the Node server.

## Desktop app (Windows and macOS)

The desktop app is the same studio wrapped in Electron. It runs the studio
server privately on the computer (127.0.0.1) and works offline. Projects and
slab photos are stored in:

- Windows: `%APPDATA%\Jeo Stone Studio\data`
- macOS: `~/Library/Application Support/Jeo Stone Studio/data`

(File → Open Data Folder in the app opens it.)

Commands:

    pnpm desktop        # build and open the desktop app (development)
    pnpm desktop:win    # Windows installer → release/Jeo Stone Studio Setup <version>.exe
    pnpm desktop:store  # Microsoft Store package → release/Jeo Stone Studio <version>.appx
    pnpm desktop:mac    # macOS .dmg (must run on a Mac)

Mac installers are built by GitHub: Actions → "Desktop installers" → Run
workflow, then download them under Artifacts. Pushing a tag such as `v1.0.1`
also attaches both installers to a GitHub Release.

The app version is in `desktop/app/package.json`.

### Signing the Windows installer

An unsigned installer makes Windows show the blue "Windows protected your PC"
screen to everyone who downloads it (they must click More info → Run anyway).
Signing it removes that screen:

1. Get a code-signing certificate: a .pfx file from Sectigo, SSL.com or
   DigiCert, or an Azure Trusted Signing account. Keep the .pfx outside this
   folder.
2. Copy `electron-builder.env.example` to `electron-builder.env` and fill in
   the path to the .pfx and its password (or the Azure settings). That file
   is private (in .gitignore), never commit it.
3. Run `pnpm desktop:win` as usual. At the end the build says whether the
   installer is signed, with a large warning when it is not.
4. Upload the new .exe on the admin page as usual.

To check any installer: `node desktop/check-signature.cjs "release/Jeo Stone Studio Setup 1.2.3.exe"`.
A newly signed installer can still show the warning for a while, until
Windows has seen enough downloads of it.

### Microsoft Store (free signing)

Installs from the Microsoft Store show no warning: the Store signs the app
with Microsoft's certificate. The site's .exe download is not affected.

1. Create a free developer account (steps:
   https://learn.microsoft.com/windows/apps/get-started/sign-up; personal
   Microsoft account, ID check), then in Partner Center make a new
   app and reserve the name "Jeo Stone Studio".
2. Partner Center → the app → Product identity: copy Package/Identity/Name and
   Package/Identity/Publisher into the `appx:` section of
   `electron-builder.yml` (replacing the placeholders).
3. `pnpm desktop:store` → `release/Jeo Stone Studio <version>.appx`. The build
   warns while the identity values are still placeholders.
4. Partner Center → new submission: upload the .appx under Packages, fill in
   the Store listing (description, screenshots, privacy policy URL), and
   submit. Review usually takes a few days. Each new version needs a higher
   version number in `desktop/app/package.json` and a new submission.

The Store version updates through the Store, so Help → Check for Updates is
hidden there and the app does not look for new versions on the website.
Projects and licences work the same as in the site version.

macOS needs right-click → Open the first time unless the Mac build is signed
and notarized (see .github/workflows/desktop.yml).

## Selling: accounts, licences and payments

The website sells the studio. Visitors create an account (14-day free trial,
no card). To buy, they contact you (details in lib/site-config.ts) and pay by
bank transfer. You then sign in at https://jeoadmin.jeostonestudio.com, find the
customer and press "Add plan" with the amount paid. Prices and plans are in
lib/plans.ts (Monthly €19, Yearly €199; 2 computers each, 1 during the trial).
Adding a plan again extends from the current end date; "End now" locks a
customer out. Plans do not renew by themselves.

Card payment with POK (lib/pok.ts): off until POK_KEY_ID, POK_KEY_SECRET and
POK_MERCHANT_ID are set (plus SITE_URL). Then My account shows "Pay €… by
card" under each plan; the customer pays on POK's page and comes back to
/account. POK also calls /api/pay/pok/webhook. Either way the site asks POK
itself whether the order is paid (POK webhooks are not signed) and extends
the licence once, if amount, currency (EUR) and reference match. The payment
shows as "Card payment (POK)" on the customer and in the activity log.
Start with POK_ENV unset (staging, test cards) and set POK_ENV=production
when POK approves you.

Fiscal invoices with fature.al (lib/fature.ts): off until FATURE_API_TOKEN is
set. Then every POK card payment gets a fiscal invoice from your fature.al
account right after POK confirms it: a cash sale paid by CARD, one line for
the plan, the price paid (no VAT by default: FATURE_VAT=0 for a small business), in EUR
at the Bank of Albania rate. The token's fature.al user needs a cash register
(TCR). The customer opens the PDF from My account; the admin page shows the
invoice number under Payments. If fature.al is down, the payment still goes
through and the invoice is tried again (site traffic, every 15 minutes, for
48 hours; also from /api/cron/reminders) with the same internalId, so it is
never issued twice. Start with FATURE_ENV unset (demo.fature.al) and set
FATURE_ENV=live once a demo invoice looks right.

- Online studio (/studio): needs a signed-in account with an active licence.
  Each account only sees its own projects. One account can be signed in on
  at most 2 browsers at a time (MAX_BROWSERS in lib/plans.ts); a third
  sign-in is refused until one browser signs out (My account → Browsers). A
  browser unused for 7 days gives up its place. On the admin page you can sign a
  customer out of every browser, and "Forgot password" makes a one-time
  reset link (24 hours) to send to a customer.
- Desktop app: on first start it asks for the website email and password and
  activates that computer. The licence is a signed token stored on the
  computer. When online the app checks the subscription on every start and
  every few hours (renewals, plan changes, removed computers). Offline it
  keeps full use for 24 hours since the last check (OFFLINE_GRACE_HOURS in
  lib/licence-token.ts) and shows a "No internet connection" warning; after that, or when the licence has ended, it runs
  in limited mode: projects can be opened and viewed, but adding pieces,
  saving, slab photos, exports and downloads are switched off until a check
  succeeds ("Check again"). Customers can remove a computer on My account.
  Website sync uses the computer's licence, not a browser place.
- Downloads: on the admin page → "Desktop app", choose the installers
  (Windows .exe from `pnpm desktop:win` → release/; Mac .dmg from GitHub →
  Actions → Desktop installers), check the version (taken from the file name;
  it must match the app, or installed apps keep offering an update) and press
  Upload and publish. Files go up in 4 MB pieces and are stored in the data
  folder under downloads/ with a SHA-256 checksum. Only accounts with an
  active licence can download (resumable); /api/app-version tells installed
  apps about the new version.

Environment variables on the host (Hostinger: website → Environment variables):

| Name | Value |
| --- | --- |
| LICENSE_PRIVATE_KEY | Contents of release/LICENSE_PRIVATE_KEY.txt. Required. Keep it secret, never commit it. |
| ADMIN_EMAIL | The admin account. It opens the admin page only: it cannot sign in on the website, the studio or the desktop app, so use another email for your own studio account. Counts only after the address is proven by its confirmation (or reset) link, so nobody can claim it by signing up first |
| ADMIN_ACCOUNT_ID | Optional: the admin account's ID instead (the folder name under accounts/ in the data folder). Needed while email is not set up |
| SESSION_SECRET | Optional; otherwise generated once and stored in the data folder |
| SITE_URL | The website address used in email links, e.g. `https://jeostonestudio.com`. **Required for email**: without it no email is sent (links are never built from the request, which an attacker could fake) |
| SMTP_HOST, SMTP_PORT | Hostinger: `smtp.hostinger.com`, `465` |
| SMTP_USER, SMTP_PASS | The mailbox that sends, e.g. `info@your-domain.com`, and its password |
| SMTP_SECURE | Optional: `ssl` (default on 465) or `starttls` (587) |
| MAIL_FROM | Optional sender name, e.g. `Jeo Stone Studio <info@your-domain.com>` |
| CRON_SECRET | Optional, 16+ characters: lets a cron job call `/api/cron/reminders` with the header `Authorization: Bearer <secret>` (or `?key=…`, which ends up in access logs) |
| POK_KEY_ID, POK_KEY_SECRET | Card payments: the API key from the POK merchant dashboard. Keep the secret private |
| POK_MERCHANT_ID | Card payments: your POK merchant id |
| POK_ENV | `production` for real payments; anything else (or unset) uses POK's staging (test) system |
| FATURE_API_TOKEN | Fiscal invoices for card payments: API token of your fature.al user with a cash register (fature.al → Konfigurime → API Tokens). Keep it private |
| FATURE_CLIENT_ID, FATURE_CLIENT_SECRET | The app keys fature.al gave Jeo Stone Studio (`ft_id_…`, `ft_sk_…`). Keep the secret private |
| FATURE_ENV | `live` for real fiscal invoices; anything else (or unset) uses demo.fature.al |
| FATURE_VAT | Optional, default `0` (small business, not registered for VAT). Once registered: the VAT % included in the plan prices (20, 10 or 6) |
| FATURE_VAT_EXEMPT | Leave unset for a small business. Only for a VAT-registered business selling VAT-exempt: fature.al's exemption type, e.g. `TYPE_1` |
| GA_SERVICE_ACCOUNT | Optional: the live "Website right now" card on the admin Overview. The whole JSON key file (or `base64 -w0` of it, safest in an env file) of a Google Cloud service account (Analytics Data API enabled) that is a Viewer on the Google Analytics property. Keep it private |
| GA_PROPERTY_ID | Optional, default `571963250` (jeostonestudio.com). The Google Analytics property the live card reads |
| NEXT_PUBLIC_GA_ID | Build time, optional: Google Analytics Measurement ID for the website, default `G-ZT83Q8GS5B`. Set it empty to build without analytics |
| PROXY_HOPS | Optional, default `1`: how many proxies of your host sit in front of the app. Rate limits use the visitor address those proxies add to X-Forwarded-For; addresses the visitor sends themselves are ignored. If every visitor shows the same IP in the admin activity log, raise it by one |

The public half of the licence key is built into the app
(lib/licence-public-key.ts). If the private key is ever lost or leaked,
generate a new pair; existing desktop activations will then need to sign in
again. The website address the desktop app talks to is "licenseServer" in
desktop/app/package.json.

### Email

With the SMTP settings above, the website sends:

- a confirmation link at sign-up (the studio and desktop activation open once
  the address is confirmed; accounts made before email was set up count as
  confirmed),
- "Forgot password?" reset links (1 hour, single use; signs out every browser),
- reminders 7 days and 1 day before a licence ends, and when it has ended
  (once each per end date; checked hourly while the site has visitors, or by
  a cron job calling `/api/cron/reminders?key=CRON_SECRET`),
- "Payment received" when you add a plan on the admin page, and a note to ADMIN_EMAIL
  for every new trial.

Without SMTP settings none of this is sent and sign-up works without
confirmation. The password is only read from the environment, never stored
in the code.

### Admin page security

The admin page is at https://jeoadmin.jeostonestudio.com (locally: /admin) and has
its own sign-in, separate from customers: email, password and a code from an
authenticator app (Google/Microsoft Authenticator, 1Password…) in one go. The
first sign-in shows the QR code to scan and 10 one-time recovery codes. A
session ends after 60 minutes without use and after 12 hours in any case, at
most 5 browsers are signed in at a time, and 5 wrong codes block for 15
minutes. Security on the admin page changes the password or phone and ends
other sessions. On the server nginx serves the admin page and its API on that
address only. Every admin action and sign-in is in the admin log (time, IP,
before/after), stored per month in the data folder under audit/. Lost phone
and no recovery codes: delete the "totp" entry from your account file in the
data folder (accounts/<id>/account.json) and set it up again.

### Saving

The studio saves by itself about 3 seconds after the last change (not in
limited mode), keeps a copy of unsaved changes in the browser / app so a crash
or a lost connection loses nothing ("Unsaved changes found → Restore" on the
next start), and reopens the last project on start.

### Settings (gear button in the studio header)

- Cutting rules, saved with each project: saw blade thickness, edge trim,
  space between pieces (snap, Auto-arrange and checks), distance from
  defects, smallest distance from a cut-out to the piece edge (default 50 mm)
  and between cut-outs. "Use for new projects" makes them the start values.
- Working preferences, kept on each computer/browser: magnetic snap on/off,
  snap distance, move grid, arrow-key step, wheel rotation step, new slab
  thickness, new piece size, autosave, reopen the last project.

## Desktop ↔ website sync

In the desktop app: Projects → Website sync → enter the website address and
your account email and password once. Then "Upload this project" sends the
open project with its slab photos; "Show website projects" lists them for
download. The same project ID is used on both sides, so uploading again
updates the copy.

## Production output

Export → Print cut list / Save PDF (drawing and table per slab), Download DXF
for CNC / saw (R12, millimetres; layers SLAB, MARGIN, CUT, OPENING,
MITRE_BELOW, MITRE_ABOVE, TEXT) and Quote… (prices saved with the project).
Slab layout → Auto-arrange places all pieces; Fix problems moves only pieces
that overlap, overhang or hit a defect.

## Tests and checks

    pnpm test        # unit tests (geometry, placement, mitres, openings,
                     # scanner, accounts, licences, owner page,
                     # quote/DXF, auto-arrange)
    pnpm typecheck
    pnpm lint

GitHub runs all of these plus a production build on every push (.github/workflows/ci.yml).

## Releases, updates and signing

Push a tag such as `v1.0.1` to build the Windows and Mac installers on
GitHub and attach them to a release. The tag sets the app version; the
desktop app asks the website (/api/app-version) for newer versions on start
and in Help → Check for Updates. Local builds stay at 1.0.0; the sidebar shows the build date and
commit so builds can be told apart.

To sign the installers, add these repository secrets (Settings → Secrets →
Actions): Windows `WIN_CSC_LINK` (base64 .pfx) and `WIN_CSC_KEY_PASSWORD`;
macOS `MAC_CSC_LINK` (base64 Developer ID .p12), `MAC_CSC_KEY_PASSWORD`,
`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`. Without them the
installers are built unsigned.
