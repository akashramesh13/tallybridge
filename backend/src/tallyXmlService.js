/**
 * tallyXmlService.js
 *
 * Production-ready XML builder and response parser for TallyPrime / Tally.ERP 9 Silver
 * running its built-in XML/HTTP Gateway (default: http://localhost:9000).
 *
 * Uses Node's native `http`/`https` client with explicit `Content-Length` because TallyPrime's
 * embedded HTTP server can be picky about chunked transfer encoding from `fetch()`.
 *
 * Security & correctness invariants:
 * - Every interpolated user value passes through `escapeXml()` to prevent XML injection.
 * - Tally returns HTTP 200 even when a voucher/master fails validation! Always inspect
 *   `<CREATED>`, `<ALTERED>`, `<DELETED>`, `<ERRORS>`, `<EXCEPTIONS>`, and `<LINEERROR>`
 *   before treating any write as synced.
 * - Monetary amounts sent to Tally use exact 2-decimal rupee strings formatted from integer paise.
 */

import http from 'node:http';
import https from 'node:https';
import { XMLParser } from 'fast-xml-parser';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  trimValues: true,
  isArray: (tagName) =>
    [
      'COMPANY',
      'COMPANYONDISK',
      'LEDGER',
      'STOCKITEM',
      'VOUCHER',
      'ALLLEDGERENTRIES.LIST',
      'LEDGERENTRIES.LIST',
      'ALLINVENTORYENTRIES.LIST',
      'BASICORDERTERMS',
      'BASICBUYERADDRESS',
      'HSNDETAILS.LIST',
      'GSTDETAILS.LIST',
      'STATEWISEDETAILS.LIST',
      'RATEDETAILS.LIST',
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

/** Parse Tally amount strings like "-12,500.00" or "5400.00 Dr" into integer paise. */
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
 * Send raw XML payload to TallyPrime / Tally.ERP 9 HTTP Gateway using Node's native HTTP client.
 * Serialized through a single-flight FIFO queue because TallyPrime Silver is single-threaded
 * and resets concurrent or rapid back-to-back sockets with ECONNRESET.
 */
let tallyQueueChain = Promise.resolve();
let lastTallyCallEndedAt = 0;
const MIN_TALLY_GAP_MS = 90;

function rawPostToTally(xmlPayload, { tallyUrl, timeoutMs = 15000 }) {
  return new Promise((resolve, reject) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(tallyUrl);
    } catch {
      reject(new Error(`Invalid Tally Server URL: ${tallyUrl}`));
      return;
    }

    const client = parsedUrl.protocol === 'https:' ? https : http;
    const bodyBuffer = Buffer.from(xmlPayload, 'utf8');

    const req = client.request(
      {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
        path: parsedUrl.pathname || '/',
        method: 'POST',
        headers: {
          'Content-Type': 'text/xml; charset=utf-8',
          'Content-Length': bodyBuffer.length,
          Connection: 'close',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const rawText = Buffer.concat(chunks).toString('utf8');
          if ((res.statusCode ?? 500) >= 400) {
            reject(new Error(`Tally HTTP Gateway returned status ${res.statusCode}`));
            return;
          }
          resolve(rawText);
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Timed out connecting to Tally at ${tallyUrl} after ${timeoutMs}ms`));
    });

    req.on('error', (err) => {
      reject(
        new Error(
          `Could not reach Tally at ${tallyUrl}. Make sure TallyPrime is open and XML Server is enabled on port 9000.`,
          { cause: err },
        ),
      );
    });

    req.write(bodyBuffer);
    req.end();
  });
}

export function postToTally(xmlPayload, options) {
  const isRead = /<TALLYREQUEST>\s*Export/i.test(xmlPayload);
  const run = async () => {
    const gap = Date.now() - lastTallyCallEndedAt;
    if (gap < MIN_TALLY_GAP_MS) {
      await new Promise((r) => setTimeout(r, MIN_TALLY_GAP_MS - gap));
    }
    try {
      return await rawPostToTally(xmlPayload, options);
    } catch (err) {
      // Retry READ (Export) calls once on transient ECONNRESET — NEVER retry non-idempotent writes
      const causeCode = err?.cause?.code || '';
      if (isRead && (causeCode === 'ECONNRESET' || causeCode === 'EPIPE')) {
        await new Promise((r) => setTimeout(r, 250));
        return await rawPostToTally(xmlPayload, options);
      }
      throw err;
    } finally {
      lastTallyCallEndedAt = Date.now();
    }
  };

  const next = tallyQueueChain.then(run, run);
  tallyQueueChain = next.catch(() => undefined);
  return next;
}

/** Parse raw Tally XML string into JS object using fast-xml-parser. */
export function parseXmlResponse(rawXml) {
  const cleaned = String(rawXml ?? '')
    .replace(/&#(?:0*[0-8]|1[124-9]|2[0-9]|3[01]);/g, '');
  return xmlParser.parse(cleaned);
}

/**
 * Strictly inspect Tally's import/create response XML.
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

/**
 * Given a list of sales vouchers from Tally (e.g., `INV/0257/26-27`), compute the next number.
 */
export function computeNextVoucherNumber(vouchers, type = 'sale') {
  const matching = (vouchers || []).filter((v) => v.type === type && v.voucherNumber);
  let bestPrefix = type === 'sale' ? 'INV/' : 'PUR/';
  let bestSuffix = '/26-27';
  let bestSeq = 0;
  let bestPad = 4;

  for (const v of matching) {
    const raw = String(v.voucherNumber).trim();
    // Prefer middle sequence before financial-year suffix like INV/0257/26-27
    const fyMatch = /^(.*\/)(\d+)(\/\d{2}-\d{2})$/.exec(raw);
    const m = fyMatch || /^(.*?)(\d+)([^0-9]*)$/.exec(raw);
    if (!m) continue;
    const seq = Number.parseInt(m[2], 10);
    if (Number.isFinite(seq) && seq >= bestSeq) {
      bestPrefix = m[1];
      bestPad = m[2].length;
      bestSuffix = m[3];
      bestSeq = seq;
    }
  }

  return {
    prefix: bestPrefix,
    suffix: bestSuffix,
    nextSeq: bestSeq + 1,
    nextNumber: `${bestPrefix}${String(bestSeq + 1).padStart(bestPad, '0')}${bestSuffix}`,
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

/** 1b. List ALL companies on Tally's disk (both open and closed). */
export function buildGetCompaniesOnDiskXml() {
  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>TallyBridgeCompaniesOnDisk</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="TallyBridgeCompaniesOnDisk">
            <TYPE>CompanyOnDisk</TYPE>
            <NATIVEMETHOD>NAME</NATIVEMETHOD>
            <NATIVEMETHOD>COMPANYNUMBER</NATIVEMETHOD>
            <NATIVEMETHOD>STARTINGFROM</NATIVEMETHOD>
            <NATIVEMETHOD>ENDINGAT</NATIVEMETHOD>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

export function parseCompaniesOnDiskXml(rawXml) {
  const parsed = parseXmlResponse(rawXml);
  const items = toArray(parsed?.ENVELOPE?.BODY?.DATA?.COLLECTION?.COMPANYONDISK);
  return items
    .map((c) => ({
      name: textValue(c?.NAME),
      companyNumber: textValue(c?.COMPANYNUMBER),
      startingFrom: fromTallyDate(textValue(c?.STARTINGFROM)),
      endingAt: fromTallyDate(textValue(c?.ENDINGAT)),
    }))
    .filter((c) => Boolean(c.name || c.companyNumber));
}

/** 2. Fetch Ledgers (Sundry Debtors / Sundry Creditors / Duties & Taxes / Bank / All). */
export function buildGetLedgersXml({ companyName = '', groupFilter = '' } = {}) {
  const filterBlock = groupFilter ? `<FILTERS>GroupFilter</FILTERS>` : '';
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

/** 3. Fetch Stock Items with HSN, GST applicability, unit, and closing stock balance. */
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
            <NATIVEMETHOD>HSNDETAILS.LIST</NATIVEMETHOD>
            <NATIVEMETHOD>GSTDETAILS.LIST</NATIVEMETHOD>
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

function pickLatestByApplicableFrom(list) {
  const entries = toArray(list);
  if (entries.length === 0) return null;
  let best = entries[0];
  let bestDate = textValue(best?.APPLICABLEFROM);
  for (let i = 1; i < entries.length; i += 1) {
    const candidate = entries[i];
    const d = textValue(candidate?.APPLICABLEFROM);
    if (d && d >= bestDate) {
      best = candidate;
      bestDate = d;
    }
  }
  return best;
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
      const latestHsnDetail = pickLatestByApplicableFrom(s?.['HSNDETAILS.LIST']);
      const latestGstDetail = pickLatestByApplicableFrom(s?.['GSTDETAILS.LIST']);
      const hsn =
        textValue(latestHsnDetail?.HSNCODE) ||
        textValue(latestHsnDetail?.HSN) ||
        textValue(latestGstDetail?.HSNCODE) ||
        textValue(s?.HSNCODE);
      return {
        name: textValue(s?.NAME) || textValue(s?.['@_NAME']),
        group: textValue(s?.PARENT) || 'Primary',
        unit: textValue(s?.BASEUNITS) || closing.unit || 'Nos',
        hsn,
        stockQty: closing.qty,
        ratePaise,
        gstApplicable: textValue(s?.GSTAPPLICABLE),
        taxability: textValue(latestGstDetail?.TAXABILITY) || textValue(s?.TAXABILITY),
      };
    })
    .filter((s) => Boolean(s.name));
}

/** 4. Fetch Recent Sales & Purchase Vouchers from Tally (fast lightweight summary). */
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
            <FILTERS>SaleOrPurchase</FILTERS>
          </COLLECTION>
          <SYSTEM TYPE="Formulae" NAME="SaleOrPurchase">$VoucherTypeName CONTAINS "Sales" OR $VoucherTypeName CONTAINS "Purchase"</SYSTEM>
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

/** 4c. Official Tally XML Export — All Masters (List of Accounts) */
export function buildExportAllMastersXml({ companyName = '' } = {}) {
  return `<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Export Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <EXPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>List of Accounts</REPORTNAME>
        <STATICVARIABLES>
          <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
          ${companyHeader(companyName)}
          <ACCOUNTTYPE>All Masters</ACCOUNTTYPE>
        </STATICVARIABLES>
      </REQUESTDESC>
    </EXPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/** 4d. Official Tally XML Export — Vouchers (Day Book) */
export function buildExportVouchersXml({ companyName = '', fromDate = '', toDate = '' } = {}) {
  return `<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Export Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <EXPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Day Book</REPORTNAME>
        <STATICVARIABLES>
          <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
          ${companyHeader(companyName)}
          ${fromDate ? `<SVFROMDATE>${toTallyDate(fromDate)}</SVFROMDATE>` : ''}
          ${toDate ? `<SVTODATE>${toTallyDate(toDate)}</SVTODATE>` : ''}
        </STATICVARIABLES>
      </REQUESTDESC>
    </EXPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/** 4b. Fetch a single Tally voucher's complete details (items, tax entries, Patient Details / BASICORDERTERMS). */
export function buildGetVoucherDetailXml({ companyName = '', voucherNumber, date }) {
  const tallyDate = toTallyDate(date);
  return `<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>TallyBridgeVoucherDetail</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        ${companyHeader(companyName)}
        <SVFROMDATE>${tallyDate}</SVFROMDATE>
        <SVTODATE>${tallyDate}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="TallyBridgeVoucherDetail">
            <TYPE>Voucher</TYPE>
            <NATIVEMETHOD>DATE</NATIVEMETHOD>
            <NATIVEMETHOD>GUID</NATIVEMETHOD>
            <NATIVEMETHOD>MASTERID</NATIVEMETHOD>
            <NATIVEMETHOD>VOUCHERNUMBER</NATIVEMETHOD>
            <NATIVEMETHOD>VOUCHERTYPENAME</NATIVEMETHOD>
            <NATIVEMETHOD>PARTYLEDGERNAME</NATIVEMETHOD>
            <NATIVEMETHOD>BASICBUYERNAME</NATIVEMETHOD>
            <NATIVEMETHOD>BASICBUYERADDRESS.LIST</NATIVEMETHOD>
            <NATIVEMETHOD>BASICORDERTERMS.LIST</NATIVEMETHOD>
            <NATIVEMETHOD>REFERENCE</NATIVEMETHOD>
            <NATIVEMETHOD>NARRATION</NATIVEMETHOD>
            <NATIVEMETHOD>AMOUNT</NATIVEMETHOD>
            <NATIVEMETHOD>PLACEOFSUPPLY</NATIVEMETHOD>
            <NATIVEMETHOD>STATENAME</NATIVEMETHOD>
            <NATIVEMETHOD>PARTYGSTIN</NATIVEMETHOD>
            <NATIVEMETHOD>LEDGERENTRIES.LIST</NATIVEMETHOD>
            <NATIVEMETHOD>ALLINVENTORYENTRIES.LIST</NATIVEMETHOD>
            <FILTERS>MatchVoucherNo</FILTERS>
          </COLLECTION>
          <SYSTEM TYPE="Formulae" NAME="MatchVoucherNo">$VoucherNumber = "${escapeXml(voucherNumber)}"</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

export function parseVoucherDetailXml(rawXml) {
  const parsed = parseXmlResponse(rawXml);
  const v = toArray(parsed?.ENVELOPE?.BODY?.DATA?.COLLECTION?.VOUCHER)[0];
  if (!v) return null;

  const vTypeName = textValue(v?.VOUCHERTYPENAME);
  const isSale = !/purchase/i.test(vTypeName);

  const patientTerms = toArray(v?.['BASICORDERTERMS.LIST']?.BASICORDERTERMS ?? v?.BASICORDERTERMS)
    .map(textValue)
    .filter(Boolean);

  const buyerAddr = toArray(v?.['BASICBUYERADDRESS.LIST']?.BASICBUYERADDRESS ?? v?.BASICBUYERADDRESS)
    .map(textValue)
    .filter(Boolean);

  const rawLedgers = toArray(v?.['LEDGERENTRIES.LIST'] ?? v?.['ALLLEDGERENTRIES.LIST']);
  const ledgerEntries = rawLedgers.map((entry) => ({
    ledgerName: textValue(entry?.LEDGERNAME),
    amountPaise: parseTallyAmountToPaise(textValue(entry?.AMOUNT)),
  })).filter((e) => Boolean(e.ledgerName));

  // Detect tax rates from ledger entries (e.g. "Output CGST @ 2.50%" -> 5%, "Output IGST @18%" -> 18%)
  let detectedTaxMode = 'intra';
  let detectedGstRate = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  let roundOffPaise = 0;

  for (const le of ledgerEntries) {
    const name = le.ledgerName;
    const absAmt = Math.abs(le.amountPaise);
    const rateMatch = /@\s*(\d+(?:\.\d+)?)\s*%?/.exec(name) || /(\d+(?:\.\d+)?)\s*%/.exec(name);
    const parsedRate = rateMatch ? Number.parseFloat(rateMatch[1]) : 0;

    if (/cgst/i.test(name)) {
      cgstPaise += absAmt;
      if (parsedRate > 0) detectedGstRate = Math.round(parsedRate * 2);
    } else if (/sgst/i.test(name)) {
      sgstPaise += absAmt;
      if (parsedRate > 0) detectedGstRate = Math.round(parsedRate * 2);
    } else if (/igst/i.test(name)) {
      detectedTaxMode = 'inter';
      igstPaise += absAmt;
      if (parsedRate > 0) detectedGstRate = Math.round(parsedRate);
    } else if (/round/i.test(name)) {
      roundOffPaise = isSale ? le.amountPaise : -le.amountPaise;
    }
  }

  const rawInv = toArray(v?.['ALLINVENTORYENTRIES.LIST']);
  const items = rawInv.map((inv, idx) => {
    const billed = parseTallyQuantity(textValue(inv?.BILLEDQTY) || textValue(inv?.ACTUALQTY));
    const ratePaise = parseTallyAmountToPaise(textValue(inv?.RATE));
    const discountValue = Number.parseFloat(textValue(inv?.DISCOUNT)) || 0;
    const acctLedger = textValue(
      toArray(inv?.['ACCOUNTINGALLOCATIONS.LIST'])[0]?.LEDGERNAME,
    );
    const acctRateMatch = /@\s*(\d+(?:\.\d+)?)\s*%?/.exec(acctLedger) || /(\d+(?:\.\d+)?)\s*%/.exec(acctLedger);
    const itemRate = acctRateMatch ? Number.parseFloat(acctRateMatch[1]) : detectedGstRate;
    const gstRate = [0, 5, 12, 18, 28].includes(Math.round(itemRate))
      ? Math.round(itemRate)
      : detectedGstRate;
    return {
      id: `tli_${idx + 1}`,
      name: textValue(inv?.STOCKITEMNAME),
      unit: billed.unit || 'Nos',
      qty: billed.qty || 1,
      ratePaise,
      discountMode: 'percent',
      discountValue,
      gstRate,
      amountPaise: Math.abs(parseTallyAmountToPaise(textValue(inv?.AMOUNT))),
      salesLedger: acctLedger,
    };
  }).filter((item) => Boolean(item.name));

  return {
    masterId: textValue(v?.MASTERID),
    guid: textValue(v?.GUID),
    remoteId: textValue(v?.['@_REMOTEID']),
    date: fromTallyDate(textValue(v?.DATE)),
    type: isSale ? 'sale' : 'purchase',
    voucherTypeName: vTypeName,
    voucherNumber: textValue(v?.VOUCHERNUMBER),
    partyName: textValue(v?.PARTYLEDGERNAME) || textValue(v?.BASICBUYERNAME),
    partyAddress: buyerAddr.join(', '),
    partyGstin: textValue(v?.PARTYGSTIN),
    placeOfSupply: textValue(v?.PLACEOFSUPPLY) || textValue(v?.STATENAME),
    reference: textValue(v?.REFERENCE),
    narration: textValue(v?.NARRATION),
    patientDetails: patientTerms.join('\n'),
    amountPaise: Math.abs(parseTallyAmountToPaise(textValue(v?.AMOUNT))),
    taxMode: detectedTaxMode,
    cgstPaise,
    sgstPaise,
    igstPaise,
    roundOffPaise,
    items,
    ledgerEntries,
  };
}

/** 5. Create a Customer / Supplier Ledger in Tally. */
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
  gstRate = 5,
  openingQty = 0,
  openingRatePaise = 0,
  taxability = 'Taxable',
}) {
  const halfRate = (Number(gstRate) / 2).toFixed(2);
  const fullRate = Number(gstRate).toFixed(2);
  const safeQty = Number.isFinite(Number(openingQty)) ? Number(openingQty) : 0;
  const rateStr = paiseToTallyAmount(openingRatePaise);
  const valueStr = paiseToTallyAmount(Math.round(safeQty * Number(openingRatePaise)));

  const cleanHsn = String(hsn ?? '').trim();
  const hsnDetailsXml = cleanHsn
    ? `
            <HSNDETAILS.LIST>
              <APPLICABLEFROM>20240401</APPLICABLEFROM>
              <HSNCODE>${escapeXml(cleanHsn)}</HSNCODE>
              <HSN>${escapeXml(cleanHsn)}</HSN>
              <SRCOFHSNDETAILS>Specify Details Here</SRCOFHSNDETAILS>
            </HSNDETAILS.LIST>`
    : '';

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
            <GSTTYPEOFSUPPLY>Goods</GSTTYPEOFSUPPLY>${hsnDetailsXml}
            <GSTDETAILS.LIST>
              <APPLICABLEFROM>20240401</APPLICABLEFROM>
              <HSNCODE>${escapeXml(cleanHsn)}</HSNCODE>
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

/** 6b. Safely alter an existing Stock Item in Tally (never touches opening balance). */
export function buildAlterStockItemXml({
  companyName = '',
  targetName,
  name,
  hsn = '',
  hsnOnly = false,
  group = '',
  unit = '',
  gstRate = null,
  taxability = 'Taxable',
  applicableFrom = '20240401',
}) {
  const existingName = String(targetName || name || '').trim();
  const nextName = String(name || targetName || '').trim();
  if (!existingName) {
    throw new Error('Stock item name is required to alter an existing product.');
  }

  const cleanHsn = String(hsn ?? '').trim();
  const appDate = /^\d{8}$/.test(String(applicableFrom)) ? String(applicableFrom) : toTallyDate(applicableFrom);

  const hsnDetailsXml = cleanHsn
    ? `
            <HSNDETAILS.LIST>
              <APPLICABLEFROM>${appDate}</APPLICABLEFROM>
              <HSNCODE>${escapeXml(cleanHsn)}</HSNCODE>
              <HSN>${escapeXml(cleanHsn)}</HSN>
              <SRCOFHSNDETAILS>Specify Details Here</SRCOFHSNDETAILS>
            </HSNDETAILS.LIST>`
    : '';

  if (hsnOnly) {
    if (!cleanHsn) {
      throw new Error('HSN code is required for an HSN-only update.');
    }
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
          <STOCKITEM NAME="${escapeXml(existingName)}" ACTION="Alter">
            <NAME>${escapeXml(existingName)}</NAME>${hsnDetailsXml}
          </STOCKITEM>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
  }

  const hasRate = gstRate !== null && gstRate !== undefined && Number.isFinite(Number(gstRate));
  const halfRate = hasRate ? (Number(gstRate) / 2).toFixed(2) : '';
  const fullRate = hasRate ? Number(gstRate).toFixed(2) : '';
  const gstDetailsXml =
    cleanHsn || hasRate
      ? `
            <GSTDETAILS.LIST>
              <APPLICABLEFROM>${appDate}</APPLICABLEFROM>
              ${cleanHsn ? `<HSNCODE>${escapeXml(cleanHsn)}</HSNCODE>` : ''}
              <TAXABILITY>${escapeXml(taxability || 'Taxable')}</TAXABILITY>${
                hasRate
                  ? `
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
              </STATEWISEDETAILS.LIST>`
                  : ''
              }
            </GSTDETAILS.LIST>`
      : '';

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
          <STOCKITEM NAME="${escapeXml(existingName)}" ACTION="Alter">
            <NAME.LIST>
              <NAME>${escapeXml(nextName)}</NAME>
            </NAME.LIST>
            ${group ? `<PARENT>${escapeXml(group)}</PARENT>` : ''}
            ${unit ? `<BASEUNITS>${escapeXml(unit)}</BASEUNITS>` : ''}${hsnDetailsXml}${gstDetailsXml}
          </STOCKITEM>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/** Resolve rate-specific Tally ledger name (matching real ledgers like `Output CGST @ 2.50%`). */
function pickRateLedger(mapObj, rate, fallback) {
  const key = String(rate);
  if (mapObj && typeof mapObj === 'object' && mapObj[key]) {
    return mapObj[key];
  }
  return fallback;
}

/** 8. Safely cancel a voucher in Tally by Master ID / GUID (keeps audit trail, marks amount ₹0). */
export function buildCancelVoucherXml({
  companyName = '',
  type = 'sale',
  date,
  masterId = '',
  guid = '',
  remoteId = '',
  voucherNumber = '',
}) {
  const mId = String(masterId || '').trim();
  const gId = String(guid || '').trim();
  const rId = String(remoteId || '').trim();
  if (!mId && !gId && !rId) {
    throw new Error('Cannot cancel voucher without its Tally Master ID / GUID.');
  }
  const vchTypeName = type === 'purchase' ? 'Purchase' : 'Sales';
  const tallyDate = toTallyDate(date);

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
          <VOUCHER${rId ? ` REMOTEID="${escapeXml(rId)}"` : ''} VCHTYPE="${vchTypeName}" ACTION="Cancel"${
            mId
              ? ` TAGNAME="Master ID" TAGVALUE="${escapeXml(mId)}"`
              : ` TAGNAME="GUID" TAGVALUE="${escapeXml(gId)}"`
          }>
            ${gId ? `<GUID>${escapeXml(gId)}</GUID>` : ''}
            ${mId ? `<MASTERID>${escapeXml(mId)}</MASTERID>` : ''}
            <DATE>${tallyDate}</DATE>
            <VOUCHERTYPENAME>${vchTypeName}</VOUCHERTYPENAME>
            ${voucherNumber ? `<VOUCHERNUMBER>${escapeXml(voucherNumber)}</VOUCHERNUMBER>` : ''}
          </VOUCHER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/**
 * 7. Create a Sales or Purchase Voucher (`OBJVIEW="Invoice Voucher View"`) with rate-wise GST ledgers.
 */
export function buildCreateVoucherXml({
  companyName = '',
  voucher,
  ledgerNames = {},
  extensionConfig = {},
  action = 'Create',
}) {
  const isAlter = action === 'Alter';
  const tallyAction = isAlter ? 'Alter' : 'Create';
  const masterId = String(voucher.tallyMasterId || voucher.masterId || '').trim();
  const guid = String(voucher.tallyGuid || voucher.guid || '').trim();
  const remoteId = String(voucher.tallyRemoteId || voucher.remoteId || '').trim();

  if (isAlter && !masterId && !remoteId && !guid) {
    throw new Error(
      'Cannot alter this voucher in Tally safely without its Master ID / GUID (would create a duplicate instead). Please open the bill from Tally History first.',
    );
  }
  const isSale = voucher.type === 'sale';
  const isInter = voucher.totals?.taxMode === 'inter';
  const vchTypeName = isSale ? 'Sales' : 'Purchase';
  const tallyDate = toTallyDate(voucher.date);
  const partyName = voucher.partySnapshot?.name || voucher.partyName || 'Cash';
  const partyState = voucher.placeOfSupplyStateName || voucher.partySnapshot?.stateName || '';
  const partyGstin = voucher.partySnapshot?.gstin || '';

  const fallbackSales = ledgerNames.salesLedger || 'Sales Accounts';
  const fallbackPurchase = ledgerNames.purchaseLedger || 'Purchase Accounts';
  const roundOffLedger = ledgerNames.roundOffLedger || 'Round Off';

  const grandTotalPaise = Math.round(voucher.totals.grandTotalPaise);
  const taxablePaise = Math.round(voucher.totals.taxableTotalPaise);
  const roundOffPaise = Math.round(voucher.totals.roundOffPaise || 0);

  // Aggregate tax ledgers BY GST RATE so multi-rate bills hit the exact Tally ledger (e.g. Output CGST @ 2.50%, Output CGST @ 6%)
  const cgstByLedger = new Map();
  const sgstByLedger = new Map();
  const igstByLedger = new Map();

  (voucher.items || []).forEach((item, idx) => {
    const lineTotals = voucher.totals.lines?.[idx];
    if (!lineTotals) return;
    const rate = lineTotals.effectiveGstRate ?? item.gstRate ?? 0;
    if (lineTotals.cgstPaise > 0) {
      const name = isSale
        ? pickRateLedger(ledgerNames.outputCgstByRate, rate, ledgerNames.cgstLedger || `Output CGST @ ${rate / 2}%`)
        : pickRateLedger(ledgerNames.inputCgstByRate, rate, ledgerNames.inputCgstLedger || `Input CGST @ ${rate / 2}%`);
      cgstByLedger.set(name, (cgstByLedger.get(name) || 0) + Math.round(lineTotals.cgstPaise));
    }
    if (lineTotals.sgstPaise > 0) {
      const name = isSale
        ? pickRateLedger(ledgerNames.outputSgstByRate, rate, ledgerNames.sgstLedger || `Output SGST @ ${rate / 2}%`)
        : pickRateLedger(ledgerNames.inputSgstByRate, rate, ledgerNames.inputSgstLedger || `Input SGST @ ${rate / 2}%`);
      sgstByLedger.set(name, (sgstByLedger.get(name) || 0) + Math.round(lineTotals.sgstPaise));
    }
    if (lineTotals.igstPaise > 0) {
      const name = isSale
        ? pickRateLedger(ledgerNames.outputIgstByRate, rate, ledgerNames.igstLedger || `Output IGST @ ${rate}%`)
        : pickRateLedger(ledgerNames.inputIgstByRate, rate, ledgerNames.inputIgstLedger || `Input IGST @ ${rate}%`);
      igstByLedger.set(name, (igstByLedger.get(name) || 0) + Math.round(lineTotals.igstPaise));
    }
  });

  // Fallback if totals carried tax not tied to line items (e.g. extra charges or legacy payloads)
  if (cgstByLedger.size === 0 && Math.round(voucher.totals.cgstTotalPaise || 0) > 0) {
    const name = ledgerNames.cgstLedger || (isSale ? 'Output CGST @ 2.50%' : 'Input CGST @ 2.50%');
    cgstByLedger.set(name, Math.round(voucher.totals.cgstTotalPaise));
  }
  if (sgstByLedger.size === 0 && Math.round(voucher.totals.sgstTotalPaise || 0) > 0) {
    const name = ledgerNames.sgstLedger || (isSale ? 'Output SGST @ 2.50%' : 'Input SGST @ 2.50%');
    sgstByLedger.set(name, Math.round(voucher.totals.sgstTotalPaise));
  }
  if (igstByLedger.size === 0 && Math.round(voucher.totals.igstTotalPaise || 0) > 0) {
    const name = ledgerNames.igstLedger || (isSale ? 'Output IGST @ 5%' : 'Input IGST @ 5%');
    igstByLedger.set(name, Math.round(voucher.totals.igstTotalPaise));
  }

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
  for (const [ledgerName, paise] of cgstByLedger) {
    taxLines.push(`
            <LEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(ledgerName)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isSale ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${paiseToTallyAmount(isSale ? paise : -paise)}</AMOUNT>
            </LEDGERENTRIES.LIST>`);
  }
  for (const [ledgerName, paise] of sgstByLedger) {
    taxLines.push(`
            <LEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(ledgerName)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isSale ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${paiseToTallyAmount(isSale ? paise : -paise)}</AMOUNT>
            </LEDGERENTRIES.LIST>`);
  }
  for (const [ledgerName, paise] of igstByLedger) {
    taxLines.push(`
            <LEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(ledgerName)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isSale ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${paiseToTallyAmount(isSale ? paise : -paise)}</AMOUNT>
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
      const rate = lineTotals?.effectiveGstRate ?? item.gstRate ?? 5;
      const amtStr = paiseToTallyAmount(isSale ? lineTaxablePaise : -lineTaxablePaise);
      const unitStr = item.unit === 'pcs' ? 'Nos' : item.unit || 'Nos';
      const qtyStr = `${item.qty} ${escapeXml(unitStr)}`;
      const rateStr = `${paiseToTallyAmount(item.ratePaise)}/${escapeXml(unitStr)}`;
      const acctLedger = isSale
        ? isInter
          ? pickRateLedger(ledgerNames.interSalesByRate, rate, fallbackSales)
          : pickRateLedger(ledgerNames.salesByRate, rate, fallbackSales)
        : isInter
          ? pickRateLedger(ledgerNames.interPurchaseByRate, rate, fallbackPurchase)
          : pickRateLedger(ledgerNames.purchaseByRate, rate, fallbackPurchase);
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

  const fallbackAcctXml =
    (!voucher.items || voucher.items.length === 0) && taxablePaise > 0
      ? `
            <LEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(isSale ? fallbackSales : fallbackPurchase)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isSale ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${paiseToTallyAmount(isSale ? taxablePaise : -taxablePaise)}</AMOUNT>
            </LEDGERENTRIES.LIST>`
      : '';

  const reference = voucher.supplierInvoiceNumber || voucher.dcNo || voucher.voucherNumber || '';
  const patientLines = String(voucher.patientDetails ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const basicOrderTermsXml =
    patientLines.length > 0
      ? `\n            <BASICORDERTERMS.LIST TYPE="String">\n${patientLines.map((line) => `              <BASICORDERTERMS>${escapeXml(line)}</BASICORDERTERMS>`).join('\n')}\n            </BASICORDERTERMS.LIST>`
      : '';

  const signName = extensionConfig.signName || '';
  const signPath = extensionConfig.signPath || '';
  const signatureUdfXml =
    signName || signPath
      ? `${
          signName
            ? `\n            <UDF:AUTHRSIGNLOGONAME.LIST DESC="\`AuthrSignLogoName\`" ISLIST="YES" TYPE="String" INDEX="4004">\n              <UDF:AUTHRSIGNLOGONAME DESC="\`AuthrSignLogoName\`">${escapeXml(signName)}</UDF:AUTHRSIGNLOGONAME>\n            </UDF:AUTHRSIGNLOGONAME.LIST>`
            : ''
        }${
          signPath
            ? `\n            <UDF:AUTHRSIGNLOGOPATH.LIST DESC="\`AuthrSignLogoPath\`" ISLIST="YES" TYPE="String" INDEX="4005">\n              <UDF:AUTHRSIGNLOGOPATH DESC="\`AuthrSignLogoPath\`">${escapeXml(signPath)}</UDF:AUTHRSIGNLOGOPATH>\n            </UDF:AUTHRSIGNLOGOPATH.LIST>`
            : ''
        }`
      : '';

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
          <VOUCHER${remoteId ? ` REMOTEID="${escapeXml(remoteId)}"` : ''} VCHTYPE="${vchTypeName}" ACTION="${tallyAction}" OBJVIEW="Invoice Voucher View"${
            isAlter && masterId
              ? ` TAGNAME="Master ID" TAGVALUE="${escapeXml(masterId)}"`
              : isAlter && guid
                ? ` TAGNAME="GUID" TAGVALUE="${escapeXml(guid)}"`
                : ''
          }>
            ${guid ? `<GUID>${escapeXml(guid)}</GUID>` : ''}
            ${masterId ? `<MASTERID>${escapeXml(masterId)}</MASTERID>` : ''}
            <DATE>${tallyDate}</DATE>
            <EFFECTIVEDATE>${tallyDate}</EFFECTIVEDATE>
            <VOUCHERTYPENAME>${vchTypeName}</VOUCHERTYPENAME>
            ${voucher.voucherNumber ? `<VOUCHERNUMBER>${escapeXml(voucher.voucherNumber)}</VOUCHERNUMBER>` : ''}
            ${reference ? `<REFERENCE>${escapeXml(reference)}</REFERENCE>` : ''}
            <PARTYLEDGERNAME>${escapeXml(partyName)}</PARTYLEDGERNAME>
            <BASICBASEPARTYNAME>${escapeXml(partyName)}</BASICBASEPARTYNAME>
            ${basicOrderTermsXml}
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
            ${signatureUdfXml}
          </VOUCHER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}
