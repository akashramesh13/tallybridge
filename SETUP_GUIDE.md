# TallyBridge `.env` & Parents' Windows Laptop Setup Guide

Everything sensitive (company name, bank account, GSTIN, LAN IP, signature/logo paths, custom save folder, and Tally ledger names) stays inside two **gitignored** files:

- `backend/.env`
- `frontend/.env`

**Never commit either `.env` file to Git.**

---

## Part 1: Setting Up on a Windows Laptop (NO Git Needed)

### Prerequisites
1. Install **Node.js LTS (20+ or 22+)** from [nodejs.org](https://nodejs.org) (default installer options).
2. Ensure **TallyPrime** has XML Server enabled:
   - Open TallyPrime → **`F1` (Help)** → **Settings** → **Connectivity** → **Client/Server Configuration**
   - **TallyPrime acts as:** `Both` (or `Server`)
   - **Port:** `9000`
   - Save (`Ctrl+A`) and restart TallyPrime.

### Step 1: Download & Extract ZIP (One PowerShell Command)
Open **PowerShell** on the Windows laptop and paste:

```powershell
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $zip = "$env:USERPROFILE\Downloads\tallybridge.zip"; $dest = "$env:USERPROFILE\Downloads\tallybridge-app"; Invoke-WebRequest -Uri "https://github.com/akashramesh13/tallybridge/archive/refs/heads/master.zip" -OutFile $zip; Expand-Archive -Path $zip -DestinationPath $dest -Force; Set-Location "$dest\tallybridge-master"; npm.cmd run install:all
```

> If your GitHub repo is **Private**, download the ZIP while signed into GitHub in the browser (**Code → Download ZIP**), extract it to `Downloads\tallybridge-app\tallybridge-master`, open PowerShell inside that folder, and run `npm.cmd run install:all`.

### Step 2: Copy Your Two `.env` Files
Share `backend/.env` and `frontend/.env` privately (USB drive, AirDrop, Google Drive, or WhatsApp file) and drop them into:
- `tallybridge-master\backend\.env`
- `tallybridge-master\frontend\.env`

*(If running on the **same PC as TallyPrime**, change `TALLY_URL` inside `backend/.env` to `http://localhost:9000` — then the backend can also read your Windows logo & signature image files automatically!)*

### Step 3: Create a 1-Click Desktop Shortcut (`Start TallyBridge.bat`)
Save a file named **`Start TallyBridge.bat`** on the Desktop with this content (adjust the path if you moved the folder):

```bat
@echo off
set APP_DIR=%USERPROFILE%\Downloads\tallybridge-app\tallybridge-master
start "TallyBridge Backend" cmd /k "cd /d %APP_DIR% && npm.cmd run dev:backend"
start "TallyBridge Frontend" cmd /k "cd /d %APP_DIR% && npm.cmd run dev:frontend"
timeout /t 4 >nul
start "" "http://localhost:5173"
```

Now your parents just **double-click `Start TallyBridge.bat`** each morning!

---

## Part 2: Complete `backend/.env` Reference

Copy `backend/.env.example` → `backend/.env` and fill in your values:

| Key | Example | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | Port for the local Express proxy |
| `TALLY_URL` | `http://localhost:9000` | TallyPrime XML/HTTP Gateway (`http://<LAN-IP>:9000` from another computer) |
| `TALLY_COMPANY_NAME` | `Your Company Name` | Default company opened on TallyPrime |
| `TALLY_TIMEOUT_MS` | `15000` | Request timeout in ms |
| `PDF_EXPORT_DIR` | `C:\Users\Parent\Documents\TallyPDFs` | Exact folder where **Save to Server** and **Month/Customer PDFs** save (`<PDF_EXPORT_DIR>\YYYY-MM\`) |
| `TALLY_SIGN_NAME` | `Signer Name` | Custom Tally UDF `AUTHRSIGNLOGONAME` value (optional) |
| `TALLY_SIGN_PATH` | `C:\Program Files\TallyPrime\Signature.jpg` | Local Windows path to Authorised Signatory image (auto-served by `/api/assets/signature` on the Tally PC) |
| `TALLY_LOGO_PATH` | `C:\Users\Public\TallyPrime\Data\Logo.jpg` | Local Windows path to Company Logo (auto-served by `/api/assets/logo` on the Tally PC) |
| `TALLY_LEDGER_MAP_JSON` | `{"salesLedger":"Local Sales @ 5%",...}` | Single-line JSON mapping exact Tally ledger names by GST rate (`5`, `12`, `18`) + `roundOffLedger` |
| `GOOGLE_DRIVE_ACCESS_TOKEN` | *(optional)* | For direct Google Drive API v3 upload from Backups |
| `ONEDRIVE_ACCESS_TOKEN` | *(optional)* | For direct OneDrive Graph API upload from Backups |

### Finding Your Exact Ledger Names in TallyPrime
1. In TallyPrime, open **Chart of Accounts → Ledgers**.
2. Copy the **exact spelling and spacing** of:
   - Your Sales accounts (`Local Sales @ 5%`, `Local Sales @ 12%`, `Local Sales @ 18%`, Interstate equivalents)
   - Your Purchase accounts
   - Your `Duties & Taxes` ledgers (`Output CGST @ 2.50%`, `Output SGST @ 2.50%`, etc.)
   - Your Round Off ledger (e.g., `Rounded Off` or `Round Off`)
3. Put them as a single-line JSON string in `TALLY_LEDGER_MAP_JSON`.

---

## Part 3: Complete `frontend/.env` Reference

Copy `frontend/.env.example` → `frontend/.env` and fill in your values:

| Key | Purpose |
| --- | --- |
| `VITE_BUSINESS_NAME` | Name printed at top of every Tax Invoice |
| `VITE_BUSINESS_TAGLINE` | Optional subtitle |
| `VITE_BUSINESS_GSTIN` | Your 15-character GSTIN/UIN |
| `VITE_BUSINESS_PAN` | Your PAN |
| `VITE_BUSINESS_PHONE` | Phone number printed on invoice |
| `VITE_BUSINESS_EMAIL` | Email printed on invoice |
| `VITE_BUSINESS_ADDRESS` | Street / flat address |
| `VITE_BUSINESS_CITY` | City |
| `VITE_BUSINESS_PINCODE` | 6-digit pincode |
| `VITE_BUSINESS_STATE_CODE` | 2-digit GST state code (e.g. `33` Tamil Nadu, `29` Karnataka, `27` Maharashtra) |
| `VITE_BANK_ACCOUNT_HOLDER` | Bank A/c Holder's Name |
| `VITE_BANK_NAME` | Bank Name |
| `VITE_BANK_BRANCH` | Bank Branch |
| `VITE_BANK_ACCOUNT_NUMBER` | Bank Account Number |
| `VITE_BANK_IFSC` | Bank IFSC Code |
| `VITE_BANK_UPI_ID` | Optional UPI ID (for optional UPI QR checkbox in print preview) |
| `VITE_INVOICE_PREFIX` / `VITE_INVOICE_SUFFIX` | Invoice numbering format, e.g., `INV/` and `/26-27` |
| `VITE_INVOICE_NEXT_SEQ` | Fallback starting sequence (auto-updated from Tally once connected) |
| `VITE_PURCHASE_PREFIX` / `VITE_PURCHASE_SUFFIX` | Purchase numbering format |

> After editing either `.env` file, **close and reopen** the two PowerShell windows (or `.bat` script) so Vite and Node reload the new values.

---

## Part 4: Choosing Where PDFs Save & Printing Directly
- **Chrome / Edge (recommended on Windows):** Clicking **PDF** or **Export Selected PDFs (ZIP)** opens the native Windows **Save As** dialog so you pick the exact folder every time.
- **Any browser (including Firefox):** Set `PDF_EXPORT_DIR` inside `backend/.env` and click **Save to Server** to save straight into that folder automatically.
- **Direct Printing (`Ctrl+P` / `Cmd+P`):** While creating, editing, or previewing a bill, press **`Ctrl+P`** (Windows) or **`Cmd+P`** (Mac) to open your printer dialog showing **only the Classic Tally Tax Invoice** (no web menus or buttons).
