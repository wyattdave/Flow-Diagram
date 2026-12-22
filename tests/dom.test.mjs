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

globalThis.document = {
  createElement: (sTag) => new MiniElement(sTag),
  createTextNode: (sText) => ({ textContent: String(sText) }),
  querySelector: () => null
};

const sConnectorsSource = fs.readFileSync('connectors.js', 'utf8');
const oVmCtx = {};
vm.runInNewContext(sConnectorsSource + '\nthis.__exports = { aStandardImages, aConnectionTier };', oVmCtx);

const { createFlowDiagram } = await import('../src/flowDiagram.js');
const { tokenizeExpressions } = await import('../src/renderer.js');
const { oSharePointApprovalFlow } = await import('../demo/sampleFlows.js');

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

// 5. Custom connector registration updates rendered DOM icon
const sCustomIcon = 'data:image/svg+xml;base64,CUSTOM_TEST_ICON';
oDiagram.registerCustomConnector('shared_autoreview', {
  displayName: 'AutoReview ERP Custom',
  iconUri: sCustomIcon
});
const aCustomImgs = eMount.findAll((eN) => eN.tagName === 'IMG' && eN.attributes.src === sCustomIcon);
assert.equal(aCustomImgs.length, 1);

console.log('PASS: All DOM integration tests (expression tokenizer, v3 containers, Agent Builder inline UI, run-after dots, dock commands & mini map)');
