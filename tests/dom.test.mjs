// Lightweight DOM integration test verifying v3 left side-panel, Agent Builder inline UI,
// balanced expression tokenization (no overflow/truncation), run-after colour dots,
// container styling, and bottom-left canvas command dock (expand/collapse, zoom, fit, minimap).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

class MiniElement {
  constructor(sTag) {
    this.tagName = sTag.toUpperCase();
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.style = {
      props: {},
      setProperty: (sK, sV) => { this.style.props[sK] = sV; }
    };
    this.listeners = {};
    this.className = '';
    this._textContent = '';
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.scrollWidth = 1000;
    this.scrollHeight = 1400;
    this.clientWidth = 800;
    this.clientHeight = 700;
    this.offsetWidth = 900;
    this.offsetHeight = 1200;
  }
  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this._textContent + this.children.map((oC) => oC.textContent).join('');
  }
  set textContent(sVal) {
    this._textContent = String(sVal);
    this.children = [];
  }
  set innerHTML(sVal) {
    if (sVal === '') {
      this.children = [];
      this._textContent = '';
    } else {
      this._innerHTML = sVal;
    }
  }
  setAttribute(sK, sV) {
    this.attributes[sK] = String(sV);
  }
  getAttribute(sK) {
    return this.attributes[sK];
  }
  appendChild(oChild) {
    this.children.push(oChild);
    return oChild;
  }
  addEventListener(sEvt, fnHandler) {
    if (!this.listeners[sEvt]) this.listeners[sEvt] = [];
    this.listeners[sEvt].push(fnHandler);
  }
  dispatchEvent(oEvt) {
    (this.listeners[oEvt.type] || []).forEach((fnH) => fnH(oEvt));
    return true;
  }
  click() {
    (this.listeners.click || []).forEach((fnH) => fnH({ stopPropagation: () => {} }));
  }
  findAll(fnPred, aAcc = []) {
    if (fnPred(this)) aAcc.push(this);
    this.children.forEach((oC) => {
      if (oC instanceof MiniElement) oC.findAll(fnPred, aAcc);
    });
    return aAcc;
  }
}

const oElementRegistry = new Map();
const eFakeHead = new MiniElement("head");
globalThis.document = {
  head: eFakeHead,
  createElement: (sTag) => new MiniElement(sTag),
  createTextNode: (sText) => ({ textContent: String(sText) }),
  getElementById: (sId) => oElementRegistry.get("#" + sId) || null,
  querySelector: (sSel) => oElementRegistry.get(sSel) || null
};
if (typeof globalThis.CustomEvent === "undefined") {
  globalThis.CustomEvent = class CustomEvent {
    constructor(sType, oInit = {}) {
      this.type = sType;
      this.bubbles = Boolean(oInit.bubbles);
      this.detail = oInit.detail;
    }
  };
}

const sConnectorsSource = fs.readFileSync('connectors.js', 'utf8');
const oVmCtx = {};
vm.runInNewContext(sConnectorsSource + '\nthis.__exports = { aStandardImages, aConnectionTier };', oVmCtx);

const { createFlowDiagram } = await import('../src/flowDiagram.js');
const { tokenizeExpressions } = await import('../src/renderer.js');
const { oSharePointApprovalFlow, oAgentTriageSwitchFlow } = await import('../demo/sampleFlows.js');

// 1. Verify balanced expression tokenizer handles nested parentheses like @parameters('Fusion-Site (so_FusionSite)')
const aTokens1 = tokenizeExpressions("@parameters('Fusion-Site (so_FusionSite)')");
assert.equal(aTokens1.length, 1, 'Nested parens inside quoted parameter name must produce a single expression token');
assert.equal(aTokens1[0].isExpr, true);
assert.equal(aTokens1[0].text, "@parameters('Fusion-Site (so_FusionSite)')");

const aTokens2 = tokenizeExpressions("/Store Plans/@{triggerBody()['text']}");
assert.equal(aTokens2.length, 2);
assert.equal(aTokens2[0].isExpr, false);
assert.equal(aTokens2[0].text, '/Store Plans/');
assert.equal(aTokens2[1].isExpr, true);
assert.equal(aTokens2[1].text, "@{triggerBody()['text']}");

// 2. Mount FlowDiagram in v3 mode
const eMount = new MiniElement('div');
const oDiagram = createFlowDiagram({
  container: eMount,
  mode: 'v3',
  theme: 'light',
  standardImages: oVmCtx.__exports.aStandardImages,
  connectors: oVmCtx.__exports.aConnectionTier
});
oDiagram.loadDefinition(oSharePointApprovalFlow);

// Verify v3 containers have authentic coloured header bars
const aV3Bars = eMount.findAll((eN) => eN.className.includes('fd-v3-container-bar'));
assert.ok(aV3Bars.length >= 3, 'Scope, Foreach, and If should render as v3 coloured container bars');

// Verify run-after colour dots appear on non-success Catch_Send_Failure_Notification
const aRunAfterDots = eMount.findAll((eN) => eN.className === 'fd-runafter-dots');
assert.ok(aRunAfterDots.length >= 1, 'Non-default runAfter should render 4-dot status indicator');
const aFailedActiveDot = aRunAfterDots[0].findAll((eN) => eN.dataset.status === 'Failed' && eN.dataset.active === 'true');
const aTimedOutActiveDot = aRunAfterDots[0].findAll((eN) => eN.dataset.status === 'TimedOut' && eN.dataset.active === 'true');
assert.equal(aFailedActiveDot.length, 1);
assert.equal(aTimedOutActiveDot.length, 1);

// Verify no side panel open initially
assert.equal(eMount.findAll((eN) => eN.className === 'fd-side-panel').length, 0);

// Click node in v3 mode -> LEFT side panel opens
const aErpBtn = eMount.findAll((eN) => eN.dataset.nodeTrigger === 'Sync_to_Custom_AutoReview_ERP');
assert.equal(aErpBtn.length, 1);
aErpBtn[0].click();

const aPanels = eMount.findAll((eN) => eN.className === 'fd-side-panel');
assert.equal(aPanels.length, 1, 'Clicking node in v3 mode should open side panel');
assert.equal(aPanels[0].dataset.panelNodeId, 'Sync_to_Custom_AutoReview_ERP');
assert.ok(aPanels[0].textContent.includes('CC-4012'));

// Side panel must be on the LEFT (index 0 of .fd-workspace)
const aWorkspaces = eMount.findAll((eN) => eN.className === 'fd-workspace');
assert.equal(aWorkspaces[0].children[0].className, 'fd-side-panel');
assert.equal(aWorkspaces[0].children[1].className, 'fd-canvas-area');

// Switch side panel tab to Code view
const aCodeTab = eMount.findAll((eN) => eN.dataset.panelTab === 'code');
aCodeTab[0].click();
assert.ok(eMount.findAll((eN) => eN.className === 'fd-side-panel')[0].textContent.includes('SubmitExpenseEntry'));

// 3. Test floating bottom-left Canvas Dock commands (Image 6)
const aDockBtns = eMount.findAll((eN) => eN.className === 'fd-dock-btn');
assert.equal(aDockBtns.length, 5, 'Canvas dock should have 5 commands: expand/collapse, zoom in, zoom out, fit, minimap');

// Collapse all containers via dock button
const eExpandCollapseBtn = eMount.findAll((eN) => eN.dataset.dockAction === 'toggle-expand-all')[0];
eExpandCollapseBtn.click();
assert.ok(oDiagram.getState().collapsedContainers.length >= 3, 'Clicking dock collapse should collapse all containers');

// Expand all containers again
eMount.findAll((eN) => eN.dataset.dockAction === 'toggle-expand-all')[0].click();
assert.equal(oDiagram.getState().collapsedContainers.length, 0, 'Clicking dock expand should expand all containers');

// Zoom in & out
eMount.findAll((eN) => eN.dataset.dockAction === 'zoom-in')[0].click();
assert.equal(oDiagram.getState().zoom, 1.1);
eMount.findAll((eN) => eN.dataset.dockAction === 'zoom-out')[0].click();
assert.equal(oDiagram.getState().zoom, 1);

// Fit to screen
eMount.findAll((eN) => eN.dataset.dockAction === 'fit-screen')[0].click();
assert.ok(oDiagram.getState().zoom < 1, 'Fit to screen should scale down tall diagrams to fit viewport');

// Toggle mini map
assert.equal(eMount.findAll((eN) => eN.className === 'fd-minimap').length, 0);
eMount.findAll((eN) => eN.dataset.dockAction === 'toggle-minimap')[0].click();
assert.equal(eMount.findAll((eN) => eN.className === 'fd-minimap').length, 1, 'Mini map should appear when toggled on');

// 4. Switch to Agent Builder mode -> side panel closes, inline parameters open without connection reference clutter
oDiagram.setMode('agent');
assert.equal(eMount.findAll((eN) => eN.className === 'fd-side-panel').length, 0);
const aInline = eMount.findAll((eN) => eN.dataset.nodeInlineId === 'Sync_to_Custom_AutoReview_ERP');
assert.equal(aInline.length, 1);
assert.ok(aInline[0].textContent.includes('CC-4012'));
assert.ok(!aInline[0].textContent.includes('Connection Reference'), 'Agent Builder inline card should NOT show Connection Reference');

// Second click collapses inline card
eMount.findAll((eN) => eN.dataset.nodeTrigger === 'Sync_to_Custom_AutoReview_ERP')[0].click();
assert.equal(eMount.findAll((eN) => eN.dataset.nodeInlineId === 'Sync_to_Custom_AutoReview_ERP').length, 0);

// 4b. Agent Builder container collapse hides nested actions inside Scope, Foreach, and Condition (If)
const aScopeBefore = eMount.findAll((eN) => eN.dataset.containerId === 'Try_Process_Expense');
assert.equal(aScopeBefore.length, 1);
assert.equal(aScopeBefore[0].dataset.collapsed, 'false');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Check_Amount_Threshold').length, 1);
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Sync_to_Custom_AutoReview_ERP').length, 1);

// Click Condition (If) header in Agent Builder mode -> collapses Condition and hides its branch actions
eMount.findAll((eN) => eN.dataset.nodeTrigger === 'Check_Amount_Threshold')[0].click();
assert.equal(eMount.findAll((eN) => eN.dataset.containerId === 'Check_Amount_Threshold')[0].dataset.collapsed, 'true');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Post_Executive_Teams_Alert').length, 0, 'Collapsing Condition in agent mode must hide Yes branch actions');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Sync_to_Custom_AutoReview_ERP').length, 0, 'Collapsing Condition in agent mode must hide No branch actions');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeInlineId === 'Check_Amount_Threshold').length, 0, 'Collapsed Condition should hide its inline parameters too');

// Click Condition header again -> expands Condition, shows branch actions & inline condition expression
eMount.findAll((eN) => eN.dataset.nodeTrigger === 'Check_Amount_Threshold')[0].click();
assert.equal(eMount.findAll((eN) => eN.dataset.containerId === 'Check_Amount_Threshold')[0].dataset.collapsed, 'false');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Sync_to_Custom_AutoReview_ERP').length, 1, 'Re-expanding Condition in agent mode must show nested actions again');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeInlineId === 'Check_Amount_Threshold').length, 1, 'Re-expanding Condition in agent mode should show its inline expression');

// Click Scope header in Agent Builder mode -> collapses Scope and hides all nested Foreach/If/action steps
eMount.findAll((eN) => eN.dataset.nodeTrigger === 'Try_Process_Expense')[0].click();
assert.equal(eMount.findAll((eN) => eN.dataset.containerId === 'Try_Process_Expense')[0].dataset.collapsed, 'true');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Apply_to_each_Line_Item').length, 0, 'Collapsing Scope in agent mode must hide nested Foreach');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Run_Excel_Summary_Script').length, 0, 'Collapsing Scope in agent mode must hide nested actions');

// Click toolbar Collapse Cards / Expand Cards button in Agent Builder mode
const eToolbarToggle = eMount.findAll((eN) => eN.dataset.toolbarAction === 'toggle-agent-cards')[0];
assert.equal(eToolbarToggle.textContent, 'Collapse Cards');
eToolbarToggle.click();
assert.ok(oDiagram.getState().collapsedContainers.length >= 3, 'Collapse Cards in agent mode should collapse all containers');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Sync_to_Custom_AutoReview_ERP').length, 0);

const eToolbarExpand = eMount.findAll((eN) => eN.dataset.toolbarAction === 'toggle-agent-cards')[0];
assert.equal(eToolbarExpand.textContent, 'Expand Cards');
eToolbarExpand.click();
assert.equal(oDiagram.getState().collapsedContainers.length, 0, 'Expand Cards in agent mode should expand all containers');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Sync_to_Custom_AutoReview_ERP').length, 1);

// 5. Custom connector registration updates rendered DOM icon
const sCustomIcon = 'data:image/svg+xml;base64,CUSTOM_TEST_ICON';
oDiagram.registerCustomConnector('shared_autoreview', {
  displayName: 'AutoReview ERP Custom',
  iconUri: sCustomIcon
});
const aCustomImgs = eMount.findAll((eN) => eN.tagName === 'IMG' && eN.attributes.src === sCustomIcon);
assert.equal(aCustomImgs.length, 1);

// 6. Verify Switch container collapse in Agent Builder mode hides case columns & actions
oDiagram.loadDefinition(oAgentTriageSwitchFlow);
oDiagram.setMode('agent');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Create_Urgent_Dataverse_Row').length, 1);
eMount.findAll((eN) => eN.dataset.nodeTrigger === 'Route_by_Priority')[0].click();
assert.equal(eMount.findAll((eN) => eN.dataset.containerId === 'Route_by_Priority')[0].dataset.collapsed, 'true');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Create_Urgent_Dataverse_Row').length, 0, 'Collapsing Switch in agent mode must hide case actions');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Compose_Default_Summary').length, 0, 'Collapsing Switch in agent mode must hide default actions');
// Re-expand Switch via header click
eMount.findAll((eN) => eN.dataset.nodeTrigger === 'Route_by_Priority')[0].click();
assert.equal(eMount.findAll((eN) => eN.dataset.containerId === 'Route_by_Priority')[0].dataset.collapsed, 'false');
assert.equal(eMount.findAll((eN) => eN.dataset.nodeId === 'Create_Urgent_Dataverse_Row').length, 1);


// 7. Verify disablePopup: true (showSidePanel: false) disables v3 side panel while exposing callback + CustomEvent
const { renderFlowDiagram, unzipSolutionFlows, createStoredZip } = await import("../src/flowDiagram.js");
const eSimpleDiv = new MiniElement("div");
oElementRegistry.set("#flow-diagram", eSimpleDiv);

const aCallbackEvents = [];
const aCustomEvents = [];
eSimpleDiv.addEventListener("flowdiagram:nodeselect", (oEvt) => {
  aCustomEvents.push(oEvt.detail);
});

const oSimpleDiagram = renderFlowDiagram(oSharePointApprovalFlow, {
  mode: "power-automate",
  disablePopup: true,
  frame: false,
  onNodeSelect: (oNode) => aCallbackEvents.push(oNode)
});

// Verify frameless mode removes toolbar, dock, zoom badge, minimap and adds fd-frameless class
assert.equal(eSimpleDiv.findAll((eN) => eN.className.includes("fd-frameless")).length, 1, "frame: false should add fd-frameless class");
assert.equal(eSimpleDiv.findAll((eN) => eN.className === "fd-toolbar").length, 0, "frame: false should omit toolbar");
assert.equal(eSimpleDiv.findAll((eN) => eN.className === "fd-canvas-dock").length, 0, "frame: false should omit canvas dock");
assert.equal(eSimpleDiv.findAll((eN) => eN.className === "fd-zoom-badge").length, 0, "frame: false should omit zoom badge");

// Click a step -> NO side panel opens, but onNodeSelect and flowdiagram:nodeselect BOTH fire!
const aSimpleErp = eSimpleDiv.findAll((eN) => eN.dataset.nodeTrigger === "Sync_to_Custom_AutoReview_ERP");
assert.equal(aSimpleErp.length, 1);
aSimpleErp[0].click();

assert.equal(eSimpleDiv.findAll((eN) => eN.className === "fd-side-panel").length, 0, "disablePopup: true must prevent v3 side panel from opening");
assert.equal(aCallbackEvents.length, 1, "onNodeSelect must still fire when side panel is disabled");
assert.equal(aCallbackEvents[0].id, "Sync_to_Custom_AutoReview_ERP");
assert.equal(aCustomEvents.length, 1, "flowdiagram:nodeselect CustomEvent must fire on container");
assert.equal(aCustomEvents[0].node.id, "Sync_to_Custom_AutoReview_ERP");
assert.equal(aCustomEvents[0].showSidePanel, false);

// 8. Verify renderFlowDiagram auto-detects Mermaid string input
const eMermaidDiv = new MiniElement("div");
const oMermaidDiagram = renderFlowDiagram("flowchart TD\n  A[When SharePoint item created] --> B[Send Outlook email]", {
  container: eMermaidDiv,
  mode: "agent",
  disablePopup: true,
  frame: false
});
assert.equal(oMermaidDiagram.getModel().sourceFormat, "mermaid-plain");
assert.equal(oMermaidDiagram.getState().mode, "agent");
assert.equal(oMermaidDiagram.getState().showSidePanel, false);
assert.equal(oMermaidDiagram.getState().showFrame, false);

// 9. Verify unzipSolutionFlows returns a flat array of flows ready for renderFlowDiagram
const oSampleZipBuf = createStoredZip([
  { name: "solution.xml", content: "<ImportExportXml><SolutionManifest><LocalizedNames><LocalizedName description=\"Corp Solution\" /></LocalizedNames><Version>1.2.0.0</Version></SolutionManifest></ImportExportXml>" },
  { name: "Workflows/FlowA.json", content: JSON.stringify(oSharePointApprovalFlow) },
  { name: "Workflows/FlowB.json", content: JSON.stringify(oAgentTriageSwitchFlow) }
]);
const aUnzipped = await unzipSolutionFlows(oSampleZipBuf);
assert.ok(Array.isArray(aUnzipped), "unzipSolutionFlows must return an Array");
assert.equal(aUnzipped.length, 2);
assert.equal(aUnzipped[0].solutionName, "Corp Solution");
assert.ok(aUnzipped[0].definition);

// 10. Verify standalone dist/flow-diagram.js bundle executes cleanly in browser-like global scope
const sBundleSrc = fs.readFileSync("dist/flow-diagram.js", "utf8");
const eBundleTarget = new MiniElement("div");
const eBundleHead = new MiniElement("head");
const oBundleRegistry = new Map([["#flow-diagram", eBundleTarget]]);
const oBundleCtx = {
  console,
  btoa,
  atob,
  Uint8Array,
  DataView,
  ArrayBuffer,
  TextDecoder,
  TextEncoder,
  Map,
  Set,
  Promise,
  JSON,
  Math,
  Date,
  RegExp,
  Error,
  CustomEvent: globalThis.CustomEvent,
  document: {
    head: eBundleHead,
    createElement: (sT) => new MiniElement(sT),
    createTextNode: (sT) => ({ textContent: String(sT) }),
    getElementById: (sId) => (sId === "wyattdave-flow-diagram-styles" ? eBundleHead.children[0] || null : oBundleRegistry.get("#" + sId) || null),
    querySelector: (sSel) => oBundleRegistry.get(sSel) || null
  }
};
oBundleCtx.globalThis = oBundleCtx;
oBundleCtx.window = oBundleCtx;
vm.runInNewContext(sBundleSrc, oBundleCtx);

assert.equal(typeof oBundleCtx.renderFlowDiagram, "function", "Bundle must expose global renderFlowDiagram");
assert.equal(typeof oBundleCtx.unzipSolutionFlows, "function", "Bundle must expose global unzipSolutionFlows");
assert.equal(typeof oBundleCtx.FlowDiagram.render, "function", "Bundle must expose FlowDiagram.render");
assert.equal(eBundleHead.children.length, 1, "Bundle must auto-inject FlowDiagram CSS <style> into document.head");
assert.ok(eBundleHead.children[0].textContent.includes(".fd-root"), "Injected CSS must contain .fd-root rules");

const oBundledInstance = oBundleCtx.renderFlowDiagram(oSharePointApprovalFlow, {
  mode: "power-automate",
  disablePopup: true,
  frame: false
});
assert.equal(eBundleTarget.findAll((eN) => eN.dataset.nodeId === "Sync_to_Custom_AutoReview_ERP").length, 1, "Bundled renderFlowDiagram should render into #flow-diagram automatically");
assert.equal(oBundledInstance.getState().showFrame, false);
assert.equal(oBundledInstance.getState().showSidePanel, false);

// 11. Verify minified standalone dist/flow-diagram.min.js bundle executes cleanly & exports JSON -> Mermaid
const sMinBundleSrc = fs.readFileSync("dist/flow-diagram.min.js", "utf8");
assert.ok(sMinBundleSrc.length < sBundleSrc.length, "Minified bundle must be smaller than unminified bundle");
const eMinTarget = new MiniElement("div");
const eMinHead = new MiniElement("head");
const oMinRegistry = new Map([["#flow-diagram", eMinTarget]]);
const oMinCtx = {
  console,
  btoa,
  atob,
  Uint8Array,
  DataView,
  ArrayBuffer,
  TextDecoder,
  TextEncoder,
  Map,
  Set,
  Promise,
  JSON,
  Math,
  Date,
  RegExp,
  Error,
  CustomEvent: globalThis.CustomEvent,
  document: {
    head: eMinHead,
    createElement: (sT) => new MiniElement(sT),
    createTextNode: (sT) => ({ textContent: String(sT) }),
    getElementById: (sId) => (sId === "wyattdave-flow-diagram-styles" ? eMinHead.children[0] || null : oMinRegistry.get("#" + sId) || null),
    querySelector: (sSel) => oMinRegistry.get(sSel) || null
  }
};
oMinCtx.globalThis = oMinCtx;
oMinCtx.window = oMinCtx;
vm.runInNewContext(sMinBundleSrc, oMinCtx);

assert.equal(oMinCtx.FlowDiagram.version, "1.1.0", "Minified bundle version should match package.json 1.1.0");
assert.equal(eMinHead.children.length, 1, "Minified bundle must auto-inject FlowDiagram CSS <style>");
assert.ok(eMinHead.children[0].textContent.includes(".fd-root"), "Minified injected CSS must contain .fd-root");

const oMinAgentInstance = oMinCtx.renderFlowDiagram(oSharePointApprovalFlow, {
  mode: "agent",
  disablePopup: false,
  frame: false
});
assert.equal(oMinAgentInstance.getState().mode, "agent");
assert.equal(oMinAgentInstance.getState().showSidePanel, true);
assert.equal(oMinAgentInstance.getState().showFrame, false);

const oMinConverter = oMinCtx.FlowDiagram.createFlowDiagram();
oMinConverter.loadDefinition(oSharePointApprovalFlow);
const sExportedMermaid = oMinConverter.exportMermaid({ includeMetadata: false });
assert.ok(sExportedMermaid.startsWith("flowchart TD"), "Headless JSON -> Mermaid export must start with flowchart TD");
assert.ok(sExportedMermaid.includes("Sync to Custom AutoReview ERP"), "Exported Mermaid should include action titles");

console.log("PASS: All new API, disablePopup, frameless, unzipSolutionFlows, and standalone dist/flow-diagram.js + dist/flow-diagram.min.js bundle tests");

console.log('PASS: All DOM integration tests (expression tokenizer, v3 containers, Agent Builder inline UI, run-after dots, dock commands & mini map)');
