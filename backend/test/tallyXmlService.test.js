import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAlterStockItemXml,
  buildCancelVoucherXml,
  buildCreateLedgerXml,
  buildCreateStockItemXml,
  buildCreateVoucherXml,
  computeNextVoucherNumber,
  escapeXml,
  fromTallyDate,
  paiseToTallyAmount,
  parseCompaniesXml,
  parseLedgersXml,
  parseStockItemsXml,
  parseTallyWriteResult,
  parseVoucherDetailXml,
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
  assert.ok(xml.includes('<HSNDETAILS.LIST>'));
  assert.ok(xml.includes('<HSN>8544</HSN>'));
  assert.ok(xml.includes('<SRCOFHSNDETAILS>Specify Details Here</SRCOFHSNDETAILS>'));
  assert.ok(xml.includes('<GSTRATE>9.00</GSTRATE>'));
  assert.ok(xml.includes('<GSTRATE>18.00</GSTRATE>'));
  assert.ok(xml.includes('<OPENINGBALANCE>50 mtr</OPENINGBALANCE>'));
});

test('buildAlterStockItemXml supports safe HSN-only alter and full alter without wiping opening balance', () => {
  const hsnOnlyXml = buildAlterStockItemXml({
    companyName: 'Acme Traders',
    targetName: 'Surgical Plate',
    hsn: '90211000',
    hsnOnly: true,
  });
  assert.ok(hsnOnlyXml.includes('<STOCKITEM NAME="Surgical Plate" ACTION="Alter">'));
  assert.ok(hsnOnlyXml.includes('<HSNDETAILS.LIST>'));
  assert.ok(hsnOnlyXml.includes('<HSNCODE>90211000</HSNCODE>'));
  assert.ok(hsnOnlyXml.includes('<HSN>90211000</HSN>'));
  assert.ok(!hsnOnlyXml.includes('<OPENINGBALANCE>'));
  assert.ok(!hsnOnlyXml.includes('<GSTDETAILS.LIST>'));
  assert.ok(!hsnOnlyXml.includes('<BASEUNITS>'));

  const fullAlterXml = buildAlterStockItemXml({
    companyName: 'Acme Traders',
    targetName: 'Old Name',
    name: 'New Name',
    hsn: '9021',
    group: 'Implants',
    unit: 'Nos',
    gstRate: 5,
    hsnOnly: false,
  });
  assert.ok(fullAlterXml.includes('<STOCKITEM NAME="Old Name" ACTION="Alter">'));
  assert.ok(fullAlterXml.includes('<NAME>New Name</NAME>'));
  assert.ok(fullAlterXml.includes('<PARENT>Implants</PARENT>'));
  assert.ok(fullAlterXml.includes('<GSTRATE>2.50</GSTRATE>'));
  assert.ok(!fullAlterXml.includes('<OPENINGBALANCE>'));

  assert.throws(() => buildAlterStockItemXml({ targetName: 'Item', hsn: '', hsnOnly: true }));
});

test('parseStockItemsXml reads HSN from latest HSNDETAILS.LIST and falls back to GSTDETAILS.LIST', () => {
  const xml = `<ENVELOPE><BODY><DATA><COLLECTION>
    <STOCKITEM>
      <NAME>Plate A</NAME>
      <BASEUNITS>Nos</BASEUNITS>
      <HSNDETAILS.LIST>
        <APPLICABLEFROM>20220401</APPLICABLEFROM>
        <HSNCODE>90210000</HSNCODE>
      </HSNDETAILS.LIST>
      <HSNDETAILS.LIST>
        <APPLICABLEFROM>20240401</APPLICABLEFROM>
        <HSNCODE>90211000</HSNCODE>
      </HSNDETAILS.LIST>
      <CLOSINGBALANCE>10 Nos</CLOSINGBALANCE>
    </STOCKITEM>
    <STOCKITEM>
      <NAME>Screw B</NAME>
      <BASEUNITS>Nos</BASEUNITS>
      <GSTDETAILS.LIST>
        <APPLICABLEFROM>20230401</APPLICABLEFROM>
        <HSNCODE>90219090</HSNCODE>
      </GSTDETAILS.LIST>
    </STOCKITEM>
  </COLLECTION></DATA></BODY></ENVELOPE>`;
  const items = parseStockItemsXml(xml);
  assert.equal(items[0].hsn, '90211000');
  assert.equal(items[1].hsn, '90219090');
});

test('buildCreateVoucherXml uses Invoice Voucher View, rate-wise GST ledgers, and exact signs for Sales', () => {
  const xml = buildCreateVoucherXml({
    companyName: 'Acme Traders',
    voucher: {
      type: 'sale',
      voucherNumber: 'INV/0258/26-27',
      date: '2026-12-24',
      partySnapshot: { name: 'City Hospital' },
      placeOfSupplyStateName: 'Tamil Nadu',
      patientDetails: 'TEST PATIENT 30/M | IP.1001',
      items: [
        {
          name: 'Sample Item',
          qty: 1,
          unit: 'pcs',
          ratePaise: 475000,
          discountMode: 'percent',
          discountValue: 0,
          gstRate: 5,
        },
      ],
      totals: {
        taxMode: 'intra',
        taxableTotalPaise: 475000,
        cgstTotalPaise: 11875,
        sgstTotalPaise: 11875,
        igstTotalPaise: 0,
        roundOffPaise: 0,
        grandTotalPaise: 498750,
        lines: [
          {
            taxablePaise: 475000,
            cgstPaise: 11875,
            sgstPaise: 11875,
            igstPaise: 0,
            effectiveGstRate: 5,
          },
        ],
      },
      notes: '',
    },
    ledgerNames: {
      salesByRate: { '5': 'Local Sales @ 5%' },
      outputCgstByRate: { '5': 'Output CGST @ 2.50%' },
      outputSgstByRate: { '5': 'Output SGST @ 2.50%' },
      roundOffLedger: 'Rounded Off',
    },
    extensionConfig: {
      signName: 'Test Signer',
      signPath: 'C:\\TallyPrime\\sig.jpg',
    },
  });
  assert.ok(xml.includes('OBJVIEW="Invoice Voucher View"'));
  assert.ok(xml.includes('<AMOUNT>-4987.50</AMOUNT>')); // Party Debit
  assert.ok(xml.includes('<AMOUNT>118.75</AMOUNT>')); // CGST/SGST Credit
  assert.ok(xml.includes('<LEDGERNAME>Output CGST @ 2.50%</LEDGERNAME>'));
  assert.ok(xml.includes('<LEDGERNAME>Output SGST @ 2.50%</LEDGERNAME>'));
  assert.ok(xml.includes('<LEDGERNAME>Local Sales @ 5%</LEDGERNAME>'));
  assert.ok(xml.includes('<BASICORDERTERMS>TEST PATIENT 30/M | IP.1001</BASICORDERTERMS>'));
  assert.ok(xml.includes('UDF:AUTHRSIGNLOGONAME'));
  assert.ok(xml.includes('Test Signer'));
  assert.ok(xml.includes('UDF:AUTHRSIGNLOGOPATH'));
});

test('parseVoucherDetailXml extracts BASICORDERTERMS patient details, items, and GST rate', () => {
  const xml = `<ENVELOPE><BODY><DATA><COLLECTION><VOUCHER>
    <DATE>20261224</DATE>
    <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
    <VOUCHERNUMBER>INV/0256/26-27</VOUCHERNUMBER>
    <PARTYLEDGERNAME>City Hospital</PARTYLEDGERNAME>
    <AMOUNT>-4987.50</AMOUNT>
    <BASICORDERTERMS.LIST>
      <BASICORDERTERMS>LINE 1</BASICORDERTERMS>
      <BASICORDERTERMS>LINE 2</BASICORDERTERMS>
    </BASICORDERTERMS.LIST>
    <ALLINVENTORYENTRIES.LIST>
      <STOCKITEMNAME>Surgical Item</STOCKITEMNAME>
      <RATE>4750.00/Nos</RATE>
      <BILLEDQTY>1 Nos</BILLEDQTY>
      <AMOUNT>4750.00</AMOUNT>
      <ACCOUNTINGALLOCATIONS.LIST><LEDGERNAME>Local Sales @ 5%</LEDGERNAME></ACCOUNTINGALLOCATIONS.LIST>
    </ALLINVENTORYENTRIES.LIST>
    <LEDGERENTRIES.LIST><LEDGERNAME>Output CGST @ 2.50%</LEDGERNAME><AMOUNT>118.75</AMOUNT></LEDGERENTRIES.LIST>
    <LEDGERENTRIES.LIST><LEDGERNAME>Output SGST @ 2.50%</LEDGERNAME><AMOUNT>118.75</AMOUNT></LEDGERENTRIES.LIST>
  </VOUCHER></COLLECTION></DATA></BODY></ENVELOPE>`;
  const detail = parseVoucherDetailXml(xml);
  assert.equal(detail.patientDetails, 'LINE 1\nLINE 2');
  assert.equal(detail.items.length, 1);
  assert.equal(detail.items[0].gstRate, 5);
  assert.equal(detail.cgstPaise, 11875);
  assert.equal(detail.sgstPaise, 11875);
});

test('buildCreateVoucherXml uses TAGNAME="Master ID" on Alter and refuses Alter without ID', () => {
  const baseVoucher = {
    type: 'sale',
    voucherNumber: 'INV/0256/26-27',
    date: '2026-12-24',
    partySnapshot: { name: 'City Hospital' },
    items: [{ name: 'Item A', qty: 1, unit: 'pcs', ratePaise: 10000, discountMode: 'percent', discountValue: 0, gstRate: 5 }],
    totals: {
      taxMode: 'intra',
      taxableTotalPaise: 10000,
      cgstTotalPaise: 250,
      sgstTotalPaise: 250,
      igstTotalPaise: 0,
      roundOffPaise: 0,
      grandTotalPaise: 10500,
      lines: [{ taxablePaise: 10000, cgstPaise: 250, sgstPaise: 250, igstPaise: 0, effectiveGstRate: 5 }],
    },
  };

  assert.throws(() => buildCreateVoucherXml({ voucher: baseVoucher, action: 'Alter' }));

  const xml = buildCreateVoucherXml({
    voucher: { ...baseVoucher, tallyMasterId: '3677', tallyGuid: 'abc-guid-123' },
    action: 'Alter',
  });
  assert.ok(xml.includes('ACTION="Alter"'));
  assert.ok(xml.includes('TAGNAME="Master ID" TAGVALUE="3677"'));
  assert.ok(xml.includes('<GUID>abc-guid-123</GUID>'));
  assert.ok(xml.includes('<MASTERID>3677</MASTERID>'));
});

test('buildCancelVoucherXml requires Master ID / GUID and uses ACTION="Cancel"', () => {
  assert.throws(() => buildCancelVoucherXml({ type: 'sale', date: '2026-12-24' }));
  const xml = buildCancelVoucherXml({
    companyName: 'Acme Traders',
    type: 'sale',
    date: '2026-12-24',
    masterId: '3678',
    guid: 'guid-xyz',
    voucherNumber: 'INV/0259/26-27',
  });
  assert.ok(xml.includes('ACTION="Cancel"'));
  assert.ok(xml.includes('TAGNAME="Master ID" TAGVALUE="3678"'));
  assert.ok(xml.includes('<GUID>guid-xyz</GUID>'));
});

test('computeNextVoucherNumber increments INV/0257/26-27 to INV/0258/26-27', () => {
  const next = computeNextVoucherNumber(
    [
      { type: 'sale', voucherNumber: 'INV/0255/26-27' },
      { type: 'sale', voucherNumber: 'INV/0257/26-27' },
      { type: 'sale', voucherNumber: 'INV/0256/26-27' },
    ],
    'sale',
  );
  assert.equal(next.prefix, 'INV/');
  assert.equal(next.suffix, '/26-27');
  assert.equal(next.nextSeq, 258);
  assert.equal(next.nextNumber, 'INV/0258/26-27');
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
