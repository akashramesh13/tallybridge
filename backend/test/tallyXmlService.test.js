import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCreateLedgerXml,
  buildCreateStockItemXml,
  buildCreateVoucherXml,
  escapeXml,
  fromTallyDate,
  paiseToTallyAmount,
  parseCompaniesXml,
  parseLedgersXml,
  parseStockItemsXml,
  parseTallyWriteResult,
  toTallyDate,
} from '../src/tallyXmlService.js';

test('escapeXml escapes dangerous XML characters and strips control chars', () => {
  assert.equal(
    escapeXml(`Sharma & Sons <"Pvt"> 'Ltd'\u0007`),
    'Sharma &amp; Sons &lt;&quot;Pvt&quot;&gt; &apos;Ltd&apos;',
  );
});

test('date helpers round-trip ISO <-> Tally format', () => {
  assert.equal(toTallyDate('2026-12-24'), '20261224');
  assert.equal(fromTallyDate('20261224'), '2026-12-24');
});

test('paiseToTallyAmount formats exact 2 decimal rupees', () => {
  assert.equal(paiseToTallyAmount(123456), '1234.56');
  assert.equal(paiseToTallyAmount(-500), '-5.00');
  assert.equal(paiseToTallyAmount(0), '0.00');
});

test('parseTallyWriteResult handles CREATED=1, ALTERED=1, and LINEERROR strictly', () => {
  const createdXml = `<RESPONSE><CREATED>1</CREATED><ALTERED>0</ALTERED><ERRORS>0</ERRORS><LASTVCHID>42</LASTVCHID></RESPONSE>`;
  const r1 = parseTallyWriteResult(createdXml);
  assert.equal(r1.success, true);
  assert.equal(r1.created, 1);
  assert.equal(r1.lastVchId, '42');

  const alteredXml = `<RESPONSE><CREATED>0</CREATED><ALTERED>1</ALTERED><ERRORS>0</ERRORS></RESPONSE>`;
  const r2 = parseTallyWriteResult(alteredXml);
  assert.equal(r2.success, true);
  assert.equal(r2.altered, 1);

  const errorXml = `<RESPONSE><CREATED>0</CREATED><ERRORS>1</ERRORS><LINEERROR>Ledger 'Output CGST' does not exist!</LINEERROR></RESPONSE>`;
  const r3 = parseTallyWriteResult(errorXml);
  assert.equal(r3.success, false);
  assert.equal(r3.lineErrors[0], "Ledger 'Output CGST' does not exist!");

  const emptyXml = `<RESPONSE><CREATED>0</CREATED><ALTERED>0</ALTERED><ERRORS>0</ERRORS></RESPONSE>`;
  const r4 = parseTallyWriteResult(emptyXml);
  assert.equal(r4.success, false);
});

test('buildCreateLedgerXml escapes user input and assigns correct opening balance sign', () => {
  const xml = buildCreateLedgerXml({
    companyName: 'Ramesh Traders',
    name: 'A & B Enterprises',
    group: 'Sundry Debtors',
    gstin: '29abcde1234f1z5',
    stateName: 'Karnataka',
    openingBalancePaise: 150000,
  });
  assert.ok(xml.includes('A &amp; B Enterprises'));
  assert.ok(xml.includes('<PARTYGSTIN>29ABCDE1234F1Z5</PARTYGSTIN>'));
  assert.ok(xml.includes('<OPENINGBALANCE>-1500.00</OPENINGBALANCE>'));
});

test('buildCreateStockItemXml splits GST rate equally into CGST and SGST', () => {
  const xml = buildCreateStockItemXml({
    name: 'Copper Wire 1mm',
    unit: 'mtr',
    hsn: '8544',
    gstRate: 18,
    openingQty: 50,
    openingRatePaise: 4200,
  });
  assert.ok(xml.includes('<HSNCODE>8544</HSNCODE>'));
  assert.ok(xml.includes('<GSTRATE>9.00</GSTRATE>'));
  assert.ok(xml.includes('<GSTRATE>18.00</GSTRATE>'));
  assert.ok(xml.includes('<OPENINGBALANCE>50 mtr</OPENINGBALANCE>'));
});

test('buildCreateVoucherXml uses Invoice Voucher View and proper debit/credit signs for Sales', () => {
  const xml = buildCreateVoucherXml({
    companyName: 'Ramesh Traders',
    voucher: {
      type: 'sale',
      voucherNumber: 'INV-0042',
      date: '2026-12-24',
      partySnapshot: { name: 'Kaveri Hardware', gstin: '29AAACK1234F1Z5' },
      placeOfSupplyStateName: 'Karnataka',
      items: [{ name: 'LED Bulb 9W', qty: 10, unit: 'pcs', ratePaise: 10000, discountMode: 'percent', discountValue: 0 }],
      totals: {
        taxableTotalPaise: 100000,
        cgstTotalPaise: 9000,
        sgstTotalPaise: 9000,
        igstTotalPaise: 0,
        roundOffPaise: 0,
        grandTotalPaise: 118000,
        lines: [{ taxablePaise: 100000 }],
      },
      notes: 'Thank you for your business',
    },
  });
  assert.ok(xml.includes('OBJVIEW="Invoice Voucher View"'));
  assert.ok(xml.includes('<AMOUNT>-1180.00</AMOUNT>')); // Party Debit
  assert.ok(xml.includes('<AMOUNT>90.00</AMOUNT>')); // CGST/SGST Credit
  assert.ok(xml.includes('<LEDGERNAME>Output CGST</LEDGERNAME>'));
});

test('parseCompaniesXml, parseLedgersXml, and parseStockItemsXml parse single & array nodes', () => {
  const compXml = `<ENVELOPE><BODY><DATA><COLLECTION><COMPANY NAME="Shree Ganesh Traders"><NAME>Shree Ganesh Traders</NAME><STATENAME>Karnataka</STATENAME></COMPANY></COLLECTION></DATA></BODY></ENVELOPE>`;
  assert.equal(parseCompaniesXml(compXml)[0].name, 'Shree Ganesh Traders');

  const ledgerXml = `<ENVELOPE><BODY><DATA><COLLECTION><LEDGER><NAME>Mehta Mart</NAME><PARENT>Sundry Debtors</PARENT><PARTYGSTIN>27ABCDE1234F1Z5</PARTYGSTIN><CLOSINGBALANCE>-4500.50</CLOSINGBALANCE></LEDGER></COLLECTION></DATA></BODY></ENVELOPE>`;
  const ledgers = parseLedgersXml(ledgerXml);
  assert.equal(ledgers.length, 1);
  assert.equal(ledgers[0].role, 'customer');
  assert.equal(ledgers[0].closingBalancePaise, -450050);

  const stockXml = `<ENVELOPE><BODY><DATA><COLLECTION><STOCKITEM><NAME>Steel Bolt</NAME><BASEUNITS>Box</BASEUNITS><HSNCODE>7318</HSNCODE><CLOSINGBALANCE>40 Box</CLOSINGBALANCE><CLOSINGRATE>250.00/Box</CLOSINGRATE></STOCKITEM></COLLECTION></DATA></BODY></ENVELOPE>`;
  const items = parseStockItemsXml(stockXml);
  assert.equal(items[0].stockQty, 40);
  assert.equal(items[0].unit, 'Box');
  assert.equal(items[0].ratePaise, 25000);
});
