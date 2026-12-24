/**
 * tallyXmlService.js
 *
 * Production-ready XML builder and response parser for TallyPrime / Tally.ERP 9 Silver
 * running its built-in XML/HTTP Gateway (default: http://localhost:9000).
 *
 * Security & correctness invariants:
 * - Every interpolated user value passes through `escapeXml()` to prevent XML injection.
 * - Tally returns HTTP 200 even when a voucher/master fails validation! Always inspect
 *   `<CREATED>`, `<ALTERED>`, `<DELETED>`, `<ERRORS>`, `<EXCEPTIONS>`, and `<LINEERROR>`
 *   before treating any write as synced.
 * - Tally's XML uses attributes and repeated sibling tags unpredictably depending on version;
 *   `toArray()` normalizes single-object vs array results from fast-xml-parser.
 * - Monetary amounts sent to Tally use exact 2-decimal rupee strings formatted from integer paise
 *   so floating-point drift (e.g., 0.1 + 0.2) never enters the books.
 */

import { XMLParser } from 'fast-xml-parser';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false, // Keep GSTINs, phone numbers, HSN codes, and voucher numbers as exact strings
  trimValues: true,
  isArray: (tagName) =>
    [
      'COMPANY',
      'LEDGER',
      'STOCKITEM',
      'VOUCHER',
      'ALLLEDGERENTRIES.LIST',
      'ALLINVENTORYENTRIES.LIST',
      'LINEERROR',
      'STOCKGROUP',
      'UNIT',
    ].includes(tagName),
});

/** Escape special XML characters so untrusted user strings cannot break or inject XML tags. */
export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Strip illegal XML 1.0 control characters
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

/** Convert ISO date (YYYY-MM-DD) to Tally date format (YYYYMMDD). */
export function toTallyDate(isoDate) {
  const cleaned = String(isoDate ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleaned);
  if (match) {
    return `${match[1]}${match[2]}${match[3]}`;
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/** Convert Tally date (YYYYMMDD) to ISO date (YYYY-MM-DD). */
export function fromTallyDate(tallyDate) {
  const s = String(tallyDate ?? '').trim();
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return s;
}

/** Format integer paise as a fixed 2-decimal rupee string for Tally XML. */
export function paiseToTallyAmount(paise) {
  const safe = Number.isFinite(Number(paise)) ? Math.round(Number(paise)) : 0;
  return (safe / 100).toFixed(2);
}

/** Parse Tally amount strings like "-12,500.00" or "5400.00 Dr" / "100 Nos" into integer paise. */
export function parseTallyAmountToPaise(raw) {
  if (raw === null || raw === undefined) return 0;
  const str = String(raw).trim();
  if (!str) return 0;
  const numericMatch = /-?\d+(?:,\d+)*(?:\.\d+)?/.exec(str);
  if (!numericMatch) return 0;
  const num = Number.parseFloat(numericMatch[0].replace(/,/g, ''));
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

/** Parse Tally quantity strings like "25 Nos" or "12.50 Kg" into number + unit. */
export function parseTallyQuantity(raw) {
  const str = String(raw ?? '').trim();
  if (!str) return { qty: 0, unit: 'pcs' };
  const match = /^(-?\d+(?:,\d+)*(?:\.\d+)?)\s*(.*)$/.exec(str);
  if (!match) return { qty: 0, unit: 'pcs' };
  const qty = Number.parseFloat((match[1] ?? '0').replace(/,/g, ''));
  const unit = (match[2] ?? '').trim() || 'pcs';
  return { qty: Number.isFinite(qty) ? qty : 0, unit };
}

function toArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function textValue(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'object') {
    if ('#text' in node) return String(node['#text'] ?? '').trim();
    return '';
  }
  return String(node).trim();
}

function companyHeader(companyName) {
  if (!companyName || !companyName.trim()) return '';
  return `<SVCURRENTCOMPANY>${escapeXml(companyName.trim())}</SVCURRENTCOMPANY>`;
}

/**
 * Send raw XML payload to TallyPrime / Tally.ERP 9 HTTP Gateway.
 */
export async function postToTally(xmlPayload, { tallyUrl, timeoutMs = 6000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(tallyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
      },
      body: xmlPayload,
      signal: controller.signal,
    });

    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(`Tally HTTP Gateway returned status ${response.status}`);
    }
    return rawText;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Timed out connecting to Tally at ${tallyUrl} after ${timeoutMs}ms`, {
        cause: err,
      });
    }
    throw new Error(
      `Could not reach Tally at ${tallyUrl}. Make sure Tally is open and XML Server is enabled on port 9000.`,
      { cause: err },
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Parse raw Tally XML string into JS object using fast-xml-parser. */
export function parseXmlResponse(rawXml) {
  const cleaned = String(rawXml ?? '')
    // Tally occasionally emits malformed numeric entities like &#4; that break XML parsers
    .replace(/&#(?:0*[0-8]|1[124-9]|2[0-9]|3[01]);/g, '');
  return xmlParser.parse(cleaned);
}

/**
 * Strictly inspect Tally's import/create response XML.
 * Tally returns `<CREATED>1</CREATED>` or `<ALTERED>1</ALTERED>` on success,
 * and `<LINEERROR>...</LINEERROR>` or `<ERRORS>1</ERRORS>` on business/validation errors.
 */
export function parseTallyWriteResult(rawXml) {
  const parsed = parseXmlResponse(rawXml);
  const response =
    parsed?.ENVELOPE?.BODY?.DATA ??
    parsed?.RESPONSE ??
    parsed?.ENVELOPE?.HEADER ??
    parsed;

  const created = Number.parseInt(textValue(response?.CREATED ?? parsed?.RESPONSE?.CREATED), 10) || 0;
  const altered = Number.parseInt(textValue(response?.ALTERED ?? parsed?.RESPONSE?.ALTERED), 10) || 0;
  const deleted = Number.parseInt(textValue(response?.DELETED ?? parsed?.RESPONSE?.DELETED), 10) || 0;
  const errors = Number.parseInt(textValue(response?.ERRORS ?? parsed?.RESPONSE?.ERRORS), 10) || 0;
  const exceptions =
    Number.parseInt(textValue(response?.EXCEPTIONS ?? parsed?.RESPONSE?.EXCEPTIONS), 10) || 0;

  const rawLineErrors = [
    ...toArray(response?.LINEERROR),
    ...toArray(parsed?.RESPONSE?.LINEERROR),
    ...toArray(parsed?.ENVELOPE?.BODY?.DATA?.LINEERROR),
  ]
    .map(textValue)
    .filter(Boolean);

  const uniqueErrors = Array.from(new Set(rawLineErrors));
  const lastVchId = textValue(response?.LASTVCHID ?? parsed?.RESPONSE?.LASTVCHID);
  const success = (created > 0 || altered > 0) && errors === 0 && uniqueErrors.length === 0;

  return {
    success,
    created,
    altered,
    deleted,
    errors,
    exceptions,
    lastVchId,
    lineErrors: uniqueErrors,
    message: success
      ? created > 0
        ? 'Successfully created in Tally.'
        : 'Successfully updated in Tally.'
      : uniqueErrors[0] ||
        (exceptions > 0
          ? 'Tally raised an exception while importing. Check ledger/tax names and voucher date.'
          : 'Tally did not confirm creation (<CREATED> was 0). Verify the active company and XML fields.'),
  };
}

/* ============================================================================
 * XML REQUEST TEMPLATES — READ (EXPORT) OPERATIONS
 * ========================================================================== */

/** 1. List open companies in Tally. */
export function buildGetCompaniesXml() {
  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>TallyBridgeCompanies</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="TallyBridgeCompanies">
            <TYPE>Company</TYPE>
            <NATIVEMETHOD>NAME</NATIVEMETHOD>
            <NATIVEMETHOD>GUID</NATIVEMETHOD>
            <NATIVEMETHOD>STATENAME</NATIVEMETHOD>
            <NATIVEMETHOD>PINCODE</NATIVEMETHOD>
            <NATIVEMETHOD>ADDRESS</NATIVEMETHOD>
            <NATIVEMETHOD>PHONENUMBER</NATIVEMETHOD>
            <NATIVEMETHOD>EMAIL</NATIVEMETHOD>
            <NATIVEMETHOD>GSTREGISTRATIONTYPE</NATIVEMETHOD>
            <NATIVEMETHOD>STARTINGFROM</NATIVEMETHOD>
            <NATIVEMETHOD>BOOKSFROM</NATIVEMETHOD>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

export function parseCompaniesXml(rawXml) {
  const parsed = parseXmlResponse(rawXml);
  const items = toArray(parsed?.ENVELOPE?.BODY?.DATA?.COLLECTION?.COMPANY);
  return items
    .map((c) => ({
      name: textValue(c?.NAME) || textValue(c?.['@_NAME']),
      guid: textValue(c?.GUID),
      stateName: textValue(c?.STATENAME),
      pincode: textValue(c?.PINCODE),
      phone: textValue(c?.PHONENUMBER),
      email: textValue(c?.EMAIL),
      address: toArray(c?.['ADDRESS.LIST']?.ADDRESS ?? c?.ADDRESS).map(textValue).filter(Boolean).join(', '),
      gstRegistrationType: textValue(c?.GSTREGISTRATIONTYPE),
      startingFrom: fromTallyDate(textValue(c?.STARTINGFROM)),
      booksFrom: fromTallyDate(textValue(c?.BOOKSFROM)),
    }))
    .filter((c) => Boolean(c.name));
}

/** 2. Fetch Ledgers (Sundry Debtors / Sundry Creditors / All). */
export function buildGetLedgersXml({ companyName = '', groupFilter = '' } = {}) {
  const filterBlock = groupFilter
    ? `<FILTERS>GroupFilter</FILTERS>`
    : '';
  const systemFormula = groupFilter
    ? `<SYSTEM TYPE="Formulae" NAME="GroupFilter">$$IsChildOf:$Parent:"${escapeXml(groupFilter)}" OR $Parent = "${escapeXml(groupFilter)}"</SYSTEM>`
    : '';

  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>TallyBridgeLedgers</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        ${companyHeader(companyName)}
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="TallyBridgeLedgers">
            <TYPE>Ledger</TYPE>
            <NATIVEMETHOD>NAME</NATIVEMETHOD>
            <NATIVEMETHOD>PARENT</NATIVEMETHOD>
            <NATIVEMETHOD>PARTYGSTIN</NATIVEMETHOD>
            <NATIVEMETHOD>INCOMETAXNUMBER</NATIVEMETHOD>
            <NATIVEMETHOD>LEDGERPHONE</NATIVEMETHOD>
            <NATIVEMETHOD>LEDGERMOBILE</NATIVEMETHOD>
            <NATIVEMETHOD>EMAIL</NATIVEMETHOD>
            <NATIVEMETHOD>ADDRESS</NATIVEMETHOD>
            <NATIVEMETHOD>LEDSTATENAME</NATIVEMETHOD>
            <NATIVEMETHOD>PINCODE</NATIVEMETHOD>
            <NATIVEMETHOD>CLOSINGBALANCE</NATIVEMETHOD>
            <NATIVEMETHOD>OPENINGBALANCE</NATIVEMETHOD>
            ${filterBlock}
          </COLLECTION>
          ${systemFormula}
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

export function parseLedgersXml(rawXml) {
  const parsed = parseXmlResponse(rawXml);
  const items = toArray(parsed?.ENVELOPE?.BODY?.DATA?.COLLECTION?.LEDGER);
  return items
    .map((l) => {
      const parent = textValue(l?.PARENT);
      const role = /debtor/i.test(parent)
        ? 'customer'
        : /creditor/i.test(parent)
          ? 'supplier'
          : 'other';
      const addressList = toArray(l?.['ADDRESS.LIST']?.ADDRESS ?? l?.ADDRESS)
        .map(textValue)
        .filter(Boolean);
      return {
        name: textValue(l?.NAME) || textValue(l?.['@_NAME']),
        parent,
        role,
        gstin: textValue(l?.PARTYGSTIN),
        pan: textValue(l?.INCOMETAXNUMBER),
        phone: textValue(l?.LEDGERMOBILE) || textValue(l?.LEDGERPHONE),
        email: textValue(l?.EMAIL),
        address: addressList.join(', '),
        stateName: textValue(l?.LEDSTATENAME),
        pincode: textValue(l?.PINCODE),
        openingBalancePaise: parseTallyAmountToPaise(textValue(l?.OPENINGBALANCE)),
        closingBalancePaise: parseTallyAmountToPaise(textValue(l?.CLOSINGBALANCE)),
      };
    })
    .filter((l) => Boolean(l.name));
}

/** 3. Fetch Stock Items with HSN, GST rate, unit, and closing stock balance. */
export function buildGetStockItemsXml({ companyName = '' } = {}) {
  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>TallyBridgeStockItems</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        ${companyHeader(companyName)}
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="TallyBridgeStockItems">
            <TYPE>StockItem</TYPE>
            <NATIVEMETHOD>NAME</NATIVEMETHOD>
            <NATIVEMETHOD>PARENT</NATIVEMETHOD>
            <NATIVEMETHOD>BASEUNITS</NATIVEMETHOD>
            <NATIVEMETHOD>HSNCODE</NATIVEMETHOD>
            <NATIVEMETHOD>GSTAPPLICABLE</NATIVEMETHOD>
            <NATIVEMETHOD>TAXABILITY</NATIVEMETHOD>
            <NATIVEMETHOD>CLOSINGBALANCE</NATIVEMETHOD>
            <NATIVEMETHOD>CLOSINGRATE</NATIVEMETHOD>
            <NATIVEMETHOD>OPENINGRATE</NATIVEMETHOD>
            <NATIVEMETHOD>STANDARDPRICE</NATIVEMETHOD>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

export function parseStockItemsXml(rawXml) {
  const parsed = parseXmlResponse(rawXml);
  const items = toArray(parsed?.ENVELOPE?.BODY?.DATA?.COLLECTION?.STOCKITEM);
  return items
    .map((s) => {
      const closing = parseTallyQuantity(textValue(s?.CLOSINGBALANCE));
      const ratePaise =
        parseTallyAmountToPaise(textValue(s?.CLOSINGRATE)) ||
        parseTallyAmountToPaise(textValue(s?.STANDARDPRICE)) ||
        parseTallyAmountToPaise(textValue(s?.OPENINGRATE));
      return {
        name: textValue(s?.NAME) || textValue(s?.['@_NAME']),
        group: textValue(s?.PARENT) || 'Primary',
        unit: textValue(s?.BASEUNITS) || closing.unit || 'Nos',
        hsn: textValue(s?.HSNCODE),
        stockQty: closing.qty,
        ratePaise,
        gstApplicable: textValue(s?.GSTAPPLICABLE),
        taxability: textValue(s?.TAXABILITY),
      };
    })
    .filter((s) => Boolean(s.name));
}

/** 4. Fetch Recent Sales & Purchase Vouchers from Tally. */
export function buildGetVouchersXml({ companyName = '', fromDate = '', toDate = '' } = {}) {
  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>TallyBridgeVouchers</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        ${companyHeader(companyName)}
        ${fromDate ? `<SVFROMDATE>${toTallyDate(fromDate)}</SVFROMDATE>` : ''}
        ${toDate ? `<SVTODATE>${toTallyDate(toDate)}</SVTODATE>` : ''}
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="TallyBridgeVouchers">
            <TYPE>Voucher</TYPE>
            <NATIVEMETHOD>DATE</NATIVEMETHOD>
            <NATIVEMETHOD>VOUCHERTYPENAME</NATIVEMETHOD>
            <NATIVEMETHOD>VOUCHERNUMBER</NATIVEMETHOD>
            <NATIVEMETHOD>PARTYLEDGERNAME</NATIVEMETHOD>
            <NATIVEMETHOD>REFERENCE</NATIVEMETHOD>
            <NATIVEMETHOD>NARRATION</NATIVEMETHOD>
            <NATIVEMETHOD>AMOUNT</NATIVEMETHOD>
            <NATIVEMETHOD>PERSISTEDVIEW</NATIVEMETHOD>
            <NATIVEMETHOD>ALLINVENTORYENTRIES.LIST</NATIVEMETHOD>
            <FILTERS>SaleOrPurchase</FILTERS>
          </COLLECTION>
          <SYSTEM TYPE="Formulae" NAME="SaleOrPurchase">$VoucherTypeName = "Sales" OR $VoucherTypeName = "Purchase"</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

export function parseVouchersXml(rawXml) {
  const parsed = parseXmlResponse(rawXml);
  const items = toArray(parsed?.ENVELOPE?.BODY?.DATA?.COLLECTION?.VOUCHER);
  return items
    .map((v) => {
      const vTypeName = textValue(v?.VOUCHERTYPENAME);
      return {
        date: fromTallyDate(textValue(v?.DATE)),
        type: /purchase/i.test(vTypeName) ? 'purchase' : 'sale',
        voucherTypeName: vTypeName,
        voucherNumber: textValue(v?.VOUCHERNUMBER),
        partyName: textValue(v?.PARTYLEDGERNAME),
        reference: textValue(v?.REFERENCE),
        narration: textValue(v?.NARRATION),
        amountPaise: Math.abs(parseTallyAmountToPaise(textValue(v?.AMOUNT))),
      };
    })
    .filter((v) => Boolean(v.voucherNumber || v.partyName));
}

/* ============================================================================
 * XML REQUEST TEMPLATES — WRITE (IMPORT) OPERATIONS
 * ========================================================================== */

/** 5. Create or update a Customer / Supplier Ledger in Tally. */
export function buildCreateLedgerXml({
  companyName = '',
  name,
  group = 'Sundry Debtors',
  phone = '',
  email = '',
  address = '',
  stateName = '',
  pincode = '',
  gstin = '',
  pan = '',
  openingBalancePaise = 0,
}) {
  const addressLines = String(address ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<ADDRESS>${escapeXml(line)}</ADDRESS>`)
    .join('\n                ');

  const regType = gstin.trim() ? 'Regular' : 'Unregistered';
  // In Tally XML, Debit balance is negative and Credit balance is positive.
  const isDebtor = /debtor/i.test(group);
  const tallyOpening =
    openingBalancePaise === 0
      ? '0.00'
      : paiseToTallyAmount(isDebtor ? -openingBalancePaise : openingBalancePaise);

  return `<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters</REPORTNAME>
        <STATICVARIABLES>
          ${companyHeader(companyName)}
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <LEDGER NAME="${escapeXml(name)}" ACTION="Create">
            <NAME.LIST>
              <NAME>${escapeXml(name)}</NAME>
            </NAME.LIST>
            <PARENT>${escapeXml(group)}</PARENT>
            <ISBILLWISEON>Yes</ISBILLWISEON>
            <COUNTRYOFRESIDENCE>India</COUNTRYOFRESIDENCE>
            ${stateName ? `<LEDSTATENAME>${escapeXml(stateName)}</LEDSTATENAME>` : ''}
            ${pincode ? `<PINCODE>${escapeXml(pincode)}</PINCODE>` : ''}
            ${phone ? `<LEDGERMOBILE>${escapeXml(phone)}</LEDGERMOBILE>` : ''}
            ${email ? `<EMAIL>${escapeXml(email)}</EMAIL>` : ''}
            ${addressLines ? `<ADDRESS.LIST TYPE="String">\n                ${addressLines}\n            </ADDRESS.LIST>` : ''}
            <GSTREGISTRATIONTYPE>${regType}</GSTREGISTRATIONTYPE>
            ${gstin.trim() ? `<PARTYGSTIN>${escapeXml(gstin.trim().toUpperCase())}</PARTYGSTIN>` : ''}
            ${pan.trim() ? `<INCOMETAXNUMBER>${escapeXml(pan.trim().toUpperCase())}</INCOMETAXNUMBER>` : ''}
            <OPENINGBALANCE>${tallyOpening}</OPENINGBALANCE>
          </LEDGER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/** 6. Create a new Stock Item (with HSN, GST %, unit, opening qty/rate) in Tally. */
export function buildCreateStockItemXml({
  companyName = '',
  name,
  group = 'Primary',
  unit = 'Nos',
  hsn = '',
  gstRate = 18,
  openingQty = 0,
  openingRatePaise = 0,
  taxability = 'Taxable',
}) {
  const halfRate = (Number(gstRate) / 2).toFixed(2);
  const fullRate = Number(gstRate).toFixed(2);
  const safeQty = Number.isFinite(Number(openingQty)) ? Number(openingQty) : 0;
  const rateStr = paiseToTallyAmount(openingRatePaise);
  const valueStr = paiseToTallyAmount(Math.round(safeQty * Number(openingRatePaise)));

  return `<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters</REPORTNAME>
        <STATICVARIABLES>
          ${companyHeader(companyName)}
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <STOCKITEM NAME="${escapeXml(name)}" ACTION="Create">
            <NAME.LIST>
              <NAME>${escapeXml(name)}</NAME>
            </NAME.LIST>
            <PARENT>${escapeXml(group)}</PARENT>
            <BASEUNITS>${escapeXml(unit)}</BASEUNITS>
            <GSTAPPLICABLE>&#4; Applicable</GSTAPPLICABLE>
            <GSTTYPEOFSUPPLY>Goods</GSTTYPEOFSUPPLY>
            <GSTDETAILS.LIST>
              <APPLICABLEFROM>20240401</APPLICABLEFROM>
              <HSNCODE>${escapeXml(hsn)}</HSNCODE>
              <TAXABILITY>${escapeXml(taxability)}</TAXABILITY>
              <STATEWISEDETAILS.LIST>
                <STATENAME>&#4; Any</STATENAME>
                <RATEDETAILS.LIST>
                  <GSTRATEDUTYHEAD>Central Tax</GSTRATEDUTYHEAD>
                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>
                  <GSTRATE>${halfRate}</GSTRATE>
                </RATEDETAILS.LIST>
                <RATEDETAILS.LIST>
                  <GSTRATEDUTYHEAD>State Tax</GSTRATEDUTYHEAD>
                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>
                  <GSTRATE>${halfRate}</GSTRATE>
                </RATEDETAILS.LIST>
                <RATEDETAILS.LIST>
                  <GSTRATEDUTYHEAD>Integrated Tax</GSTRATEDUTYHEAD>
                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>
                  <GSTRATE>${fullRate}</GSTRATE>
                </RATEDETAILS.LIST>
              </STATEWISEDETAILS.LIST>
            </GSTDETAILS.LIST>
            ${
              safeQty > 0
                ? `<OPENINGBALANCE>${safeQty} ${escapeXml(unit)}</OPENINGBALANCE>
            <OPENINGRATE>${rateStr}/${escapeXml(unit)}</OPENINGRATE>
            <OPENINGVALUE>-${valueStr}</OPENINGVALUE>`
                : ''
            }
          </STOCKITEM>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/**
 * 7. Create a Sales or Purchase Voucher (`OBJVIEW="Invoice Voucher View"`) with GST tax ledgers.
 *
 * Sign convention in Tally XML:
 * - SALES:    Party Ledger is Debit  (`ISDEEMEDPOSITIVE="Yes"`, negative amount).
 *             Sales & Tax Ledgers are Credit (`ISDEEMEDPOSITIVE="No"`, positive amount).
 * - PURCHASE: Party Ledger is Credit (`ISDEEMEDPOSITIVE="No"`, positive amount).
 *             Purchase & Tax Ledgers are Debit (`ISDEEMEDPOSITIVE="Yes"`, negative amount).
 */
export function buildCreateVoucherXml({
  companyName = '',
  voucher,
  ledgerNames = {},
}) {
  const isSale = voucher.type === 'sale';
  const vchTypeName = isSale ? 'Sales' : 'Purchase';
  const tallyDate = toTallyDate(voucher.date);
  const partyName = voucher.partySnapshot?.name || voucher.partyName || 'Cash';
  const partyState = voucher.placeOfSupplyStateName || voucher.partySnapshot?.stateName || '';
  const partyGstin = voucher.partySnapshot?.gstin || '';

  const salesLedger = ledgerNames.salesLedger || 'Sales Accounts';
  const purchaseLedger = ledgerNames.purchaseLedger || 'Purchase Accounts';
  const cgstLedger = ledgerNames.cgstLedger || (isSale ? 'Output CGST' : 'Input CGST');
  const sgstLedger = ledgerNames.sgstLedger || (isSale ? 'Output SGST' : 'Input SGST');
  const igstLedger = ledgerNames.igstLedger || (isSale ? 'Output IGST' : 'Input IGST');
  const roundOffLedger = ledgerNames.roundOffLedger || 'Round Off';

  const grandTotalPaise = Math.round(voucher.totals.grandTotalPaise);
  const taxablePaise = Math.round(voucher.totals.taxableTotalPaise);
  const cgstPaise = Math.round(voucher.totals.cgstTotalPaise);
  const sgstPaise = Math.round(voucher.totals.sgstTotalPaise);
  const igstPaise = Math.round(voucher.totals.igstTotalPaise);
  const roundOffPaise = Math.round(voucher.totals.roundOffPaise || 0);

  // Party Ledger Entry
  const partyAmount = paiseToTallyAmount(isSale ? -grandTotalPaise : grandTotalPaise);
  const partyLedgerXml = `
            <LEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(partyName)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isSale ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>
              <AMOUNT>${partyAmount}</AMOUNT>
            </LEDGERENTRIES.LIST>`;

  // Tax Ledger Entries
  const taxLines = [];
  if (cgstPaise > 0) {
    taxLines.push(`
            <LEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(cgstLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isSale ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${paiseToTallyAmount(isSale ? cgstPaise : -cgstPaise)}</AMOUNT>
            </LEDGERENTRIES.LIST>`);
  }
  if (sgstPaise > 0) {
    taxLines.push(`
            <LEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(sgstLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isSale ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${paiseToTallyAmount(isSale ? sgstPaise : -sgstPaise)}</AMOUNT>
            </LEDGERENTRIES.LIST>`);
  }
  if (igstPaise > 0) {
    taxLines.push(`
            <LEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(igstLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isSale ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${paiseToTallyAmount(isSale ? igstPaise : -igstPaise)}</AMOUNT>
            </LEDGERENTRIES.LIST>`);
  }
  if (roundOffPaise !== 0) {
    const signedRound = isSale ? roundOffPaise : -roundOffPaise;
    taxLines.push(`
            <LEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(roundOffLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${signedRound < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${paiseToTallyAmount(signedRound)}</AMOUNT>
            </LEDGERENTRIES.LIST>`);
  }

  // Inventory Item Entries
  const inventoryXml = (voucher.items || [])
    .map((item, idx) => {
      const lineTotals = voucher.totals.lines?.[idx];
      const lineTaxablePaise = lineTotals ? Math.round(lineTotals.taxablePaise) : 0;
      const amtStr = paiseToTallyAmount(isSale ? lineTaxablePaise : -lineTaxablePaise);
      const qtyStr = `${item.qty} ${escapeXml(item.unit || 'Nos')}`;
      const rateStr = `${paiseToTallyAmount(item.ratePaise)}/${escapeXml(item.unit || 'Nos')}`;
      const acctLedger = isSale ? salesLedger : purchaseLedger;
      const discountPct = item.discountMode === 'percent' ? Number(item.discountValue || 0) : 0;

      return `
            <ALLINVENTORYENTRIES.LIST>
              <STOCKITEMNAME>${escapeXml(item.name)}</STOCKITEMNAME>
              <ISDEEMEDPOSITIVE>${isSale ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
              <RATE>${rateStr}</RATE>
              ${discountPct > 0 ? `<DISCOUNT>${discountPct.toFixed(2)}</DISCOUNT>` : ''}
              <AMOUNT>${amtStr}</AMOUNT>
              <ACTUALQTY>${qtyStr}</ACTUALQTY>
              <BILLEDQTY>${qtyStr}</BILLEDQTY>
              <ACCOUNTINGALLOCATIONS.LIST>
                <LEDGERNAME>${escapeXml(acctLedger)}</LEDGERNAME>
                <ISDEEMEDPOSITIVE>${isSale ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
                <AMOUNT>${amtStr}</AMOUNT>
              </ACCOUNTINGALLOCATIONS.LIST>
            </ALLINVENTORYENTRIES.LIST>`;
    })
    .join('');

  // Fallback accounting ledger line if no inventory items (service-only edge case)
  const fallbackAcctXml =
    (!voucher.items || voucher.items.length === 0) && taxablePaise > 0
      ? `
            <LEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(isSale ? salesLedger : purchaseLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isSale ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${paiseToTallyAmount(isSale ? taxablePaise : -taxablePaise)}</AMOUNT>
            </LEDGERENTRIES.LIST>`
      : '';

  const reference = voucher.supplierInvoiceNumber || voucher.voucherNumber || '';

  return `<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          ${companyHeader(companyName)}
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <VOUCHER VCHTYPE="${vchTypeName}" ACTION="Create" OBJVIEW="Invoice Voucher View">
            <DATE>${tallyDate}</DATE>
            <EFFECTIVEDATE>${tallyDate}</EFFECTIVEDATE>
            <VOUCHERTYPENAME>${vchTypeName}</VOUCHERTYPENAME>
            ${voucher.voucherNumber ? `<VOUCHERNUMBER>${escapeXml(voucher.voucherNumber)}</VOUCHERNUMBER>` : ''}
            ${reference ? `<REFERENCE>${escapeXml(reference)}</REFERENCE>` : ''}
            <PARTYLEDGERNAME>${escapeXml(partyName)}</PARTYLEDGERNAME>
            <BASICBASEPARTYNAME>${escapeXml(partyName)}</BASICBASEPARTYNAME>
            ${partyState ? `<STATENAME>${escapeXml(partyState)}</STATENAME>` : ''}
            ${partyState ? `<PLACEOFSUPPLY>${escapeXml(partyState)}</PLACEOFSUPPLY>` : ''}
            ${partyGstin ? `<PARTYGSTIN>${escapeXml(partyGstin.toUpperCase())}</PARTYGSTIN>` : ''}
            <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>
            <ISINVOICE>Yes</ISINVOICE>
            <NARRATION>${escapeXml(voucher.notes || '')}</NARRATION>
            ${partyLedgerXml}
            ${fallbackAcctXml}
            ${inventoryXml}
            ${taxLines.join('')}
          </VOUCHER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}
