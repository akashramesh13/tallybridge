# TallyBridge

A modern, fast, clutter-free billing & purchase frontend built as a local companion for **TallyPrime / Tally.ERP 9 Silver** (via Tally's built-in XML/HTTP Gateway).

Features live Tally master sync (customers, suppliers, stock items, and next invoice number), exact Indian GST rate-wise ledger mapping, A4/A5/Thermal printing, vector PDF downloads, WhatsApp sharing, hospital/medical invoice fields (DC No, PO No, Patient Details), and one-click cloud-folder backups.

> **New to `.env` or setting up your parents' Windows laptop without Git?** Read **[SETUP_GUIDE.md](SETUP_GUIDE.md)** for a complete key-by-key `.env` reference and a 1-click Desktop `.bat` launcher.

> **Security:** All business details, bank account numbers, GSTIN, Tally server IP, ledger names, and cloud tokens live strictly in gitignored `.env` files (`backend/.env` and `frontend/.env`). Never commit `.env` files to Git.

---

## Quick Start on Windows (Single PowerShell Command — No Git Required)

Make sure **Node.js 18+** is installed on the Windows PC, open **PowerShell**, and paste this single command. It downloads the ZIP (no `git clone`), extracts it, installs backend + frontend dependencies using `npm.cmd` (avoids PowerShell `npm.ps1` ExecutionPolicy errors), starts **both** servers in their own windows, and opens the app in your browser:

```powershell
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $zip = "$env:USERPROFILE\Downloads\tallybridge.zip"; $dest = "$env:USERPROFILE\Downloads\tallybridge-app"; Invoke-WebRequest -Uri "https://github.com/akashramesh13/tallybridge/archive/refs/heads/master.zip" -OutFile $zip; Expand-Archive -Path $zip -DestinationPath $dest -Force; $dir = "$dest\tallybridge-master"; Set-Location $dir; npm.cmd run install:all; if ($LASTEXITCODE -ne 0) { throw "npm install failed" }; Start-Process powershell -ArgumentList "-NoExit","-Command","Set-Location '$dir'; npm.cmd run dev:backend"; Start-Process powershell -ArgumentList "-NoExit","-Command","Set-Location '$dir'; npm.cmd run dev:frontend"; Start-Sleep -Seconds 4; Start-Process "http://localhost:5173"
```

### Add Your `.env` Files Before Billing
Copy the two `.env` files shared with you privately (or start from the `.example` templates):
- `backend/.env` — sets `TALLY_URL`, `TALLY_COMPANY_NAME`, optional `TALLY_LEDGER_MAP_JSON`, and optional cloud tokens.
- `frontend/.env` — sets `VITE_BUSINESS_*`, `VITE_BANK_*`, and `VITE_INVOICE_*` so your invoice header and bank details are prefilled automatically.

Then restart the two PowerShell windows so Vite and Node pick up the new `.env` values.

### Why `npm.cmd` & PowerShell Notes
- Using **`npm.cmd`** instead of `npm` avoids the common Windows error: `npm.ps1 cannot be loaded because running scripts is disabled on this system`.
- Using **`Invoke-WebRequest`** instead of `curl` avoids PowerShell 5.1's `curl` alias issues.
- Setting **TLS 1.2** prevents download failures on older Windows 10 installations.
- Two separate PowerShell windows open — **keep both open** while using TallyBridge (one runs the backend proxy on port `3001`, the other runs the frontend on port `5173`).

---

## Folder Structure

```text
tally-ui/
├── package.json                      # Convenience scripts for backend + frontend
├── backend/
│   ├── .env.example                  # Backend env template (copy to backend/.env)
│   ├── package.json
│   ├── src/
│   │   ├── server.js                 # Express 5 local proxy (http://localhost:3001)
│   │   ├── config.js                 # Zero-dependency .env loader & validated config
│   │   ├── tallyXmlService.js        # Tally XML builder & fast-xml-parser module
│   │   ├── localStore.js             # Local JSON cache, ledger mapping & sync queue
│   │   ├── backupService.js          # Timestamped ZIP (.900 Data + JSON/CSV) backups
│   │   └── cloudBackupProviders.js   # Modular Google Drive API & OneDrive Graph API hooks
│   └── test/
│       └── tallyXmlService.test.js   # Unit tests for XML escaping, GST signs & parsers
└── frontend/
    ├── .env.example                  # Frontend env template (copy to frontend/.env)
    ├── package.json
    ├── vite.config.ts                # Dev server proxy (/api -> localhost:3001)
    ├── index.html
    └── src/
        ├── App.tsx                   # App shell, auto-sync, keyboard shortcuts, sync queue
        ├── data/                     # Indian GST states & .env-driven business profile loader
        ├── lib/                      # Exact paise GST engine, GSTIN validator, PDF, CSV, UPI QR
        └── components/
            ├── ui/                   # Native <dialog>, searchable Combobox, Badge, Toast
            ├── modals/               # PartyModal, ProductModal, RecordPaymentModal, PreviewModal
            ├── invoice/              # InvoiceComposer & A4/A5/Thermal InvoicePrintSheet
            └── views/                # Dashboard, Vouchers, Parties, Products, Backups, Settings
```

---

## Step 1: Enable Tally's HTTP / XML Server (Port `9000`)

1. Open **TallyPrime** (or Tally.ERP 9 Silver) and load your company.
2. Press **`F1` (Help)** → **Settings** → **Connectivity** → **Client/Server Configuration**.
3. Set:
   - **TallyPrime acts as:** `Both` (or `Server`)
   - **Enable ODBC / Server:** `Yes`
   - **Port:** `9000`
4. Press `Ctrl+A` to save and **restart TallyPrime** if prompted.
5. Verify it is running by opening `http://localhost:9000` (or `http://<tally-pc-ip>:9000` on another LAN computer) — you should see `TallyPrime Server is Running`.

> **Offline safety:** If Tally is closed when someone creates an invoice, TallyBridge keeps the bill safely locally, shows **Tally Offline**, and places it in the **Pending Sync Queue** to push once Tally opens.

---

## Step 2: Run Manually (Mac / Linux / Windows)

Make sure Node.js 18+ is installed.

```bash
# 1. Install dependencies for both backend and frontend
npm run install:all

# 2. Copy env templates (or drop in your shared .env files)
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env

# 3. Terminal 1 — start local Express proxy on http://localhost:3001
npm run dev:backend

# 4. Terminal 2 — start React frontend on http://localhost:5173
npm run dev:frontend
```

Open **`http://localhost:5173`** in Chrome, Edge, or Safari.

---

## Keyboard Shortcuts

- **`Enter`** (inside Invoice/Purchase form): Jumps to the next field smoothly
- **`Tab`**: Navigates through line-item table cells
- **`Ctrl+S` / `Cmd+S`**: Save & Sync invoice and open Print/PDF preview
- **`Alt+S`**: Open **New Sales Invoice**
- **`Alt+P`**: Open **New Purchase Entry**
- **`Alt+D`**: Return to **Dashboard**
- **`Esc`**: Close any open dialog or dropdown

---

## Backups (Google Drive / OneDrive)

1. Go to the **Backups** tab.
2. Enter your **Tally Data folder path** (e.g., `C:\TallyPrime\Data\10000` containing `.900` files — optional).
3. Enter your **Google Drive Desktop** or **OneDrive** synced folder path (e.g., `C:\Users\Parent\Google Drive\TallyBackups`).
4. Click **Backup Now** — TallyBridge generates a timestamped `.zip` archive of the Tally Data folder **plus** JSON and Excel-friendly CSV exports directly inside your cloud-synced folder.

Optional direct OAuth uploads are available in [`backend/src/cloudBackupProviders.js`](backend/src/cloudBackupProviders.js) via `GOOGLE_DRIVE_ACCESS_TOKEN` and `ONEDRIVE_ACCESS_TOKEN` in `backend/.env`.

---

## Running Tests & Production Build

```bash
# Run both backend XML service tests and frontend GST math tests
npm test

# Type-check & build the frontend bundle
npm run build
```
