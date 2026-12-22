import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { createConnectorRegistry } from '../src/connectorRegistry.js';
import { parseDefinition, modelToDefinition, flattenNodes } from '../src/definitionParser.js';
import { flowToMermaid, parseMermaid } from '../src/mermaidBridge.js';
import { extractFlowsFromSolutionZip, createStoredZip } from '../src/zipReader.js';
import {
  oSharePointApprovalFlow,
  oAgentTriageSwitchFlow,
  oScheduledHttpSyncFlow,
  sPlainMermaidSample
} from '../demo/sampleFlows.js';

// Load real connectors.js via vm
const sConnectorsSource = fs.readFileSync('connectors.js', 'utf8');
const oVmCtx = {};
vm.runInNewContext(sConnectorsSource + '\nthis.__exports = { aStandardImages, aConnectionTier };', oVmCtx);
const { aStandardImages, aConnectionTier } = oVmCtx.__exports;

let iPassed = 0;
const runTest = async (sName, fnTest) => {
  await fnTest();
  iPassed += 1;
  console.log(`PASS: ${sName}`);
};

await runTest('Connector registry loads connectors.js and resolves built-ins & API connectors', () => {
  const oRegistry = createConnectorRegistry({ aStandardImages, aConnectionTier });
  const oStats = oRegistry.getStats();
  assert.ok(oStats.standardCount >= 20, 'Should load standard built-in icons');
  assert.ok(oStats.connectorCount >= 800, 'Should load connectors from aConnectionTier');

  const oSp = oRegistry.resolveConnector({
    apiId: '/providers/Microsoft.PowerApps/apis/shared_sharepointonline',
    type: 'OpenApiConnection'
  });
  assert.equal(oSp.displayName, 'SharePoint');
  assert.ok(oSp.iconUri.includes('sharepointonline/icon.png'));

  const oIf = oRegistry.resolveConnector({ type: 'If' });
  assert.ok(oIf.iconUri.startsWith('data:image/svg+xml;base64,'));

  const oCustomFallback = oRegistry.resolveConnector({
    apiId: '/providers/Microsoft.PowerApps/apis/shared_autoreview',
    type: 'OpenApiConnection'
  });
  assert.equal(oCustomFallback.isCustom, true);
  assert.equal(oCustomFallback.tier, 'Custom');
  assert.ok(oCustomFallback.iconUri.startsWith('data:image/svg+xml;base64,'), 'Unregistered custom connector should use bundled SVG data URI');
  const sDecodedCustomSvg = Buffer.from(oCustomFallback.iconUri.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8');
  assert.ok(sDecodedCustomSvg.includes('#00C853'), 'Default custom connector icon should use generic green globe SVG');

  // Register custom connector without uploading an icon -> uses default green globe icon
  const oRegisteredNoIcon = oRegistry.registerCustomConnector('shared_noicon_erp', {
    displayName: 'No Icon ERP'
  });
  assert.equal(oRegisteredNoIcon.iconUri, oCustomFallback.iconUri, 'Custom connector without uploaded icon should fall back to generic green globe icon');

  // Register custom connector override
  oRegistry.registerCustomConnector('shared_autoreview', {
    displayName: 'AutoReview ERP',
    iconUri: 'https://example.com/autoreview.svg'
  });
  const oCustomResolved = oRegistry.resolveConnector({
    apiId: '/providers/Microsoft.PowerApps/apis/shared_autoreview',
    type: 'OpenApiConnection'
  });
  assert.equal(oCustomResolved.displayName, 'AutoReview ERP');
  assert.equal(oCustomResolved.iconUri, 'https://example.com/autoreview.svg');
});

await runTest('Definition parser handles nested Scope, Foreach, If, Switch, and non-success runAfter', () => {
  const oRegistry = createConnectorRegistry({ aStandardImages, aConnectionTier });
  const oModel = parseDefinition(oSharePointApprovalFlow, oRegistry);
  assert.equal(oModel.trigger.id, 'When_an_item_is_created');
  assert.equal(oModel.trigger.connector.displayName, 'SharePoint');

  const aAll = flattenNodes(oModel);
  assert.equal(aAll.length, 13, `Expected 13 total nodes, got ${aAll.length}`);

  const oCatch = aAll.find((oN) => oN.id === 'Catch_Send_Failure_Notification');
  assert.ok(oCatch);
  assert.deepEqual(oCatch.runAfter[0].statuses, ['Failed', 'TimedOut']);

  const oSwitchModel = parseDefinition(oAgentTriageSwitchFlow, oRegistry);
  const oSwitchNode = flattenNodes(oSwitchModel).find((oN) => oN.type === 'Switch');
  assert.ok(oSwitchNode);
  assert.equal(oSwitchNode.branches.length, 3);
});

await runTest('Mermaid bidirectional round-trip with %% pa-meta preserves structure, types, inputs & connectors', () => {
  const oRegistry = createConnectorRegistry({ aStandardImages, aConnectionTier });
  const oOriginal = parseDefinition(oSharePointApprovalFlow, oRegistry);
  const sMermaid = flowToMermaid(oOriginal, { includeMetadata: true });
  assert.ok(sMermaid.startsWith('flowchart TD'));
  assert.ok(sMermaid.includes('%% pa-meta:'));

  const oReimported = parseMermaid(sMermaid, oRegistry);
  assert.equal(oReimported.sourceFormat, 'mermaid-with-meta');
  assert.equal(oReimported.trigger.id, oOriginal.trigger.id);
  assert.equal(oReimported.trigger.connector.displayName, 'SharePoint');

  const aOrigNodes = flattenNodes(oOriginal);
  const aReNodes = flattenNodes(oReimported);
  assert.equal(aReNodes.length, aOrigNodes.length, 'Round-trip should preserve all nodes including nested containers');

  const oReErp = aReNodes.find((oN) => oN.id === 'Sync_to_Custom_AutoReview_ERP');
  assert.ok(oReErp);
  assert.equal(oReErp.inputs.costCenter, 'CC-4012');
  assert.equal(oReErp.connectorLookup.operationId, 'SubmitExpenseEntry');

  const oExportedDef = modelToDefinition(oReimported);
  assert.ok(oExportedDef.triggers.When_an_item_is_created);
  assert.ok(oExportedDef.actions.Try_Process_Expense.actions.Apply_to_each_Line_Item);
});

await runTest('Plain Mermaid import gracefully infers trigger, branches, and connectors without metadata', () => {
  const oRegistry = createConnectorRegistry({ aStandardImages, aConnectionTier });
  const oModel = parseMermaid(sPlainMermaidSample, oRegistry);
  assert.equal(oModel.sourceFormat, 'mermaid-plain');
  assert.equal(oModel.trigger.connector.displayName, 'SharePoint');

  const aAll = flattenNodes(oModel);
  const oIf = aAll.find((oN) => oN.type === 'If');
  assert.ok(oIf, 'Diamond should be inferred as If condition');
  assert.equal(oIf.branches[0].actions.length, 1);
  assert.equal(oIf.branches[1].actions.length, 1);
  assert.equal(oIf.branches[0].actions[0].connector.displayName, 'Microsoft Teams');
  assert.equal(oIf.branches[1].actions[0].connector.displayName, 'Office 365 Outlook');
});

await runTest('Solution ZIP reader extracts multiple flows and resolves display names from customizations.xml', async () => {
  const sSolutionXml = '<ImportExportXml><SolutionManifest><LocalizedNames><LocalizedName description="Test Solution" /></LocalizedNames><Version>2.0.0.0</Version></SolutionManifest></ImportExportXml>';
  const sCustomXml = `<ImportExportXml><Workflows>
    <Workflow Name="Approval Flow Custom Name"><JsonFileName>/Workflows/Approval-11111111-1111-1111-1111-111111111111.json</JsonFileName></Workflow>
  </Workflows></ImportExportXml>`;

  const oBuf = createStoredZip([
    { name: 'solution.xml', content: sSolutionXml },
    { name: 'customizations.xml', content: sCustomXml },
    { name: 'Workflows/Approval-11111111-1111-1111-1111-111111111111.json', content: JSON.stringify(oSharePointApprovalFlow) },
    { name: 'Workflows/ScheduledSync.json', content: JSON.stringify(oScheduledHttpSyncFlow) },
    { name: 'Other/nonflow.json', content: JSON.stringify({ hello: 'world' }) }
  ]);

  const oRes = await extractFlowsFromSolutionZip(oBuf);
  assert.equal(oRes.solutionName, 'Test Solution');
  assert.equal(oRes.solutionVersion, '2.0.0.0');
  assert.equal(oRes.flows.length, 2);
  assert.equal(oRes.flows[0].displayName, 'Approval Flow Custom Name');
  assert.equal(oRes.flows[1].displayName, 'Nightly API Sync & Dataverse Upsert');
});

await runTest('Solution ZIP reader also handles Deflate (method 8) compressed entries', async () => {
  // Build a minimal single-file Deflate ZIP manually to test method 8 decompression
  const sFileName = 'Workflows/DeflatedFlow.json';
  const aName = Buffer.from(sFileName, 'utf8');
  const aPlain = Buffer.from(JSON.stringify(oScheduledHttpSyncFlow), 'utf8');
  const aComp = zlib.deflateRawSync(aPlain);

  const aLocal = Buffer.alloc(30 + aName.length);
  aLocal.writeUInt32LE(0x04034b50, 0);
  aLocal.writeUInt16LE(20, 4);
  aLocal.writeUInt16LE(8, 8); // deflate
  aLocal.writeUInt32LE(aComp.length, 18);
  aLocal.writeUInt32LE(aPlain.length, 22);
  aLocal.writeUInt16LE(aName.length, 26);
  aName.copy(aLocal, 30);

  const aCentral = Buffer.alloc(46 + aName.length);
  aCentral.writeUInt32LE(0x02014b50, 0);
  aCentral.writeUInt16LE(20, 4);
  aCentral.writeUInt16LE(20, 6);
  aCentral.writeUInt16LE(8, 10); // deflate
  aCentral.writeUInt32LE(aComp.length, 20);
  aCentral.writeUInt32LE(aPlain.length, 24);
  aCentral.writeUInt16LE(aName.length, 28);
  aCentral.writeUInt32LE(0, 42);
  aName.copy(aCentral, 46);

  const iCentralOffset = aLocal.length + aComp.length;
  const aEocd = Buffer.alloc(22);
  aEocd.writeUInt32LE(0x06054b50, 0);
  aEocd.writeUInt16LE(1, 8);
  aEocd.writeUInt16LE(1, 10);
  aEocd.writeUInt32LE(aCentral.length, 12);
  aEocd.writeUInt32LE(iCentralOffset, 16);

  const aZip = Buffer.concat([aLocal, aComp, aCentral, aEocd]);
  const oRes = await extractFlowsFromSolutionZip(aZip.buffer.slice(aZip.byteOffset, aZip.byteOffset + aZip.byteLength));
  assert.equal(oRes.flows.length, 1);
  assert.equal(oRes.flows[0].displayName, 'Nightly API Sync & Dataverse Upsert');
});

console.log(`\nAll ${iPassed} unit tests passed!`);
