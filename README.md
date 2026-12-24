# TallyBridge

A modern, fast, clutter-free billing & purchase frontend built as a local companion for **TallyPrime / Tally.ERP 9 Silver** (via Tally's built-in XML/HTTP Gateway on `http://localhost:9000`).

Designed specifically for small business owners and parents who find Tally's classic interface dated and want effortless invoicing, customer/product selection, Indian GST calculations, clean A4/PDF printing, WhatsApp sharing, and one-click cloud backups.

---

## Folder Structure

```text
tally-ui/
├── package.json                      # Convenience scripts for backend + frontend
├── backend/
│   ├── .env.example                  # Optional configuration & cloud API env vars
│   ├── package.json
│   ├── src/
│   │   ├── server.js                 # Express 5 local proxy (http://localhost:3001)
│   │   ├── config.js                 # Env-validated configuration
│   │   ├── tallyXmlService.js        # Documented Tally XML builder & fast-xml-parser module
│   │   ├── localStore.js             # Local JSON cache & offline Pending Sync Queue
│   │   ├── backupService.js          # Timestamped ZIP (.900 Data + JSON/CSV) backups
│   │   └── cloudBackupProviders.js   # Modular Google Drive API & OneDrive Graph API hooks
│   └── test/
│       └── tallyXmlService.test.js   # Unit tests for XML escaping, signs, GST & parsers
└── frontend/
    ├── package.json
    ├── vite.config.ts                # Dev server proxy (/api -> localhost:3001)
    ├── index.html
    └── src/
        ├── App.tsx                   # App shell, keyboard shortcuts, Tally status, sync queue
        ├── data/                     # Indian GST states & initial sample seed data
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
5. Verify it is running by opening `http://localhost:9000` in your browser — you should see `TallyPrime Server is Running`.

> **Note:** If Tally is closed when someone creates an invoice, TallyBridge does **not** lose the bill. It stays honest (red **Tally Offline** status), saves the voucher locally, and adds it to the **Pending Sync Queue** so you can push everything with one click once Tally opens.

---

## Step 2: Run TallyBridge Locally

Make sure Node.js 18+ is installed.

```bash
# 1. Install dependencies for both backend and frontend
npm run install:all

# 2. Optional: copy backend env template
cp backend/.env.example backend/.env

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

Optional direct OAuth uploads are ready as modular hooks in [`backend/src/cloudBackupProviders.js`](backend/src/cloudBackupProviders.js) via `GOOGLE_DRIVE_ACCESS_TOKEN` and `ONEDRIVE_ACCESS_TOKEN` in `backend/.env`.

---

## Important Tally Ledger Mapping Check

Before syncing your first Sales/Purchase voucher, open **Settings & Tally** and confirm these ledger names match your Tally company exactly:
- **Sales Ledger:** `Sales Accounts`
- **Purchase Ledger:** `Purchase Accounts`
- **Output CGST / SGST / IGST:** `Output CGST`, `Output SGST`, `Output IGST`
- **Input CGST / SGST / IGST:** `Input CGST`, `Input SGST`, `Input IGST`
- **Round Off:** `Round Off`

---

## Running Tests & Production Build

```bash
# Run both backend XML service tests and frontend GST math tests
npm test

# Type-check & build the frontend bundle
npm run build
```
