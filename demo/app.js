// Product page controller wiring FlowDiagram library, solution.zip upload, Mermaid bridge,
// custom connector registration, and persisted light/dark theme.

import {
  createFlowDiagram,
  createStoredZip
} from '../src/flowDiagram.js';

import {
  oSharePointApprovalFlow,
  oAgentTriageSwitchFlow,
  oScheduledHttpSyncFlow,
  sPlainMermaidSample
} from './sampleFlows.js';

const STORAGE_THEME_KEY = 'flowDiagram.theme';
const STORAGE_CUSTOM_CONNECTORS_KEY = 'flowDiagram.customConnectors';

const SAMPLE_CUSTOM_ICON_URI = 'data:image/svg+xml;base64,' + btoa(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
  + '<rect width="32" height="32" rx="6" fill="#0066FF"/>'
  + '<path d="M8 21l5-10h3l5 10h-2.8l-1-2.2h-5.4L10.8 21H8zm4.8-4.4h3.4L14.5 13l-1.7 3.6z" fill="#FFFFFF"/>'
  + '</svg>'
);

const eHtml = document.documentElement;
const eDiagramMount = document.getElementById('diagramMount');
const eStatusToast = document.getElementById('statusToast');
const eStatusToastMessage = document.getElementById('statusToastMessage');
const eBtnDismissToast = document.getElementById('btnDismissToast');

const eBtnToggleTheme = document.getElementById('btnToggleTheme');
const eThemeLabel = document.getElementById('themeLabel');
const eStatConnectorCount = document.getElementById('statConnectorCount');

const eSolutionDropzone = document.getElementById('solutionDropzone');
const eFileSolutionInput = document.getElementById('fileSolutionInput');
const eSolutionFlowList = document.getElementById('solutionFlowList');
const eSolutionFlowListLabel = document.getElementById('solutionFlowListLabel');

const eTxtDefinitionJson = document.getElementById('txtDefinitionJson');
const eTxtMermaidCode = document.getElementById('txtMermaidCode');
const eChkIncludeMeta = document.getElementById('chkIncludeMeta');

const eTxtCustomId = document.getElementById('txtCustomId');
const eTxtCustomName = document.getElementById('txtCustomName');
const eTxtCustomIconUrl = document.getElementById('txtCustomIconUrl');
const eFileCustomIcon = document.getElementById('fileCustomIcon');
const eCustomConnectorList = document.getElementById('customConnectorList');

let aLoadedSolutionFlows = [];
let sActiveSolutionFlowId = null;

const showToast = (sMessage, sKind = 'info') => {
  eStatusToastMessage.textContent = sMessage;
  eStatusToast.dataset.kind = sKind;
  eStatusToast.classList.add('visible');
};

const hideToast = () => {
  eStatusToast.classList.remove('visible');
};

const readStoredTheme = () => {
  try {
    const sSaved = localStorage.getItem(STORAGE_THEME_KEY);
    if (sSaved === 'dark' || sSaved === 'light') {
      return sSaved;
    }
  } catch (oErr) {
    // Fallback to light
  }
  return 'light';
};

const readStoredCustomConnectors = () => {
  try {
    const sRaw = localStorage.getItem(STORAGE_CUSTOM_CONNECTORS_KEY);
    if (sRaw) {
      const aParsed = JSON.parse(sRaw);
      if (Array.isArray(aParsed)) {
        return aParsed;
      }
    }
  } catch (oErr) {
    // Ignore corrupt localStorage
  }
  return [];
};

const persistCustomConnectors = (aConnectors) => {
  try {
    localStorage.setItem(STORAGE_CUSTOM_CONNECTORS_KEY, JSON.stringify(aConnectors));
  } catch (oErr) {
    // Ignore quota errors
  }
};

const sInitialTheme = readStoredTheme();

// connectors.js declares top-level const aStandardImages and const aConnectionTier in global lexical scope
const aGlobalStandard = typeof aStandardImages !== 'undefined' ? aStandardImages : [];
const aGlobalTiers = typeof aConnectionTier !== 'undefined' ? aConnectionTier : [];

const oDiagram = createFlowDiagram({
  container: eDiagramMount,
  mode: 'v3',
  theme: sInitialTheme,
  standardImages: aGlobalStandard,
  connectors: aGlobalTiers
});

// Restore any custom connectors from localStorage
readStoredCustomConnectors().forEach((oSaved) => {
  if (oSaved && oSaved.name) {
    oDiagram.registerCustomConnector(oSaved.name, oSaved);
  }
});

if (eStatConnectorCount) {
  const iTotalIcons = aGlobalStandard.length + aGlobalTiers.length;
  eStatConnectorCount.textContent = String(iTotalIcons || 839);
}

const applyTheme = (sTheme) => {
  const sValid = sTheme === 'dark' ? 'dark' : 'light';
  eHtml.setAttribute('data-theme', sValid);
  eThemeLabel.textContent = sValid === 'dark' ? 'Light Mode' : 'Dark Mode';
  oDiagram.setTheme(sValid);
  try {
    localStorage.setItem(STORAGE_THEME_KEY, sValid);
  } catch (oErr) {
    // Ignore storage errors
  }
};

applyTheme(sInitialTheme);

const syncEditorsFromDiagram = () => {
  try {
    const oDef = oDiagram.exportDefinition();
    eTxtDefinitionJson.value = JSON.stringify(oDef, null, 2);
    eTxtMermaidCode.value = oDiagram.exportMermaid({ includeMetadata: eChkIncludeMeta.checked });
  } catch (oErr) {
    // No model loaded yet
  }
};

const loadFlowIntoWorkbench = (oDefinition, sToastMsg, sPreferredMode = null) => {
  try {
    oDiagram.loadDefinition(oDefinition);
    if (sPreferredMode) {
      oDiagram.setMode(sPreferredMode);
    }
    syncEditorsFromDiagram();
    if (sToastMsg) {
      showToast(sToastMsg, 'info');
    }
  } catch (oErr) {
    showToast(`Could not load flow: ${oErr.message}`, 'error');
  }
};

const switchControlTab = (sTabName) => {
  document.querySelectorAll('.panel-tab-btn').forEach((eBtn) => {
    eBtn.setAttribute('aria-selected', String(eBtn.dataset.tab === sTabName));
  });
  document.querySelectorAll('.panel-pane').forEach((ePane) => {
    ePane.classList.toggle('active', ePane.dataset.pane === sTabName);
  });
};

const renderSolutionFlowList = (sSolutionName, aFlows) => {
  eSolutionFlowListLabel.textContent = `${sSolutionName} (${aFlows.length} flow${aFlows.length === 1 ? '' : 's'})`;
  eSolutionFlowList.innerHTML = '';

  if (aFlows.length === 0) {
    const eEmpty = document.createElement('div');
    eEmpty.className = 'dropzone-hint';
    eEmpty.textContent = 'No Power Automate flow definitions were found inside this ZIP.';
    eSolutionFlowList.appendChild(eEmpty);
    return;
  }

  aFlows.forEach((oFlow) => {
    const eBtn = document.createElement('button');
    eBtn.type = 'button';
    eBtn.className = `flow-item${oFlow.id === sActiveSolutionFlowId ? ' active' : ''}`;
    eBtn.dataset.flowId = oFlow.id;

    const eTitle = document.createElement('div');
    eTitle.className = 'flow-item-title';
    eTitle.textContent = oFlow.displayName;

    const eMeta = document.createElement('div');
    eMeta.className = 'flow-item-meta';
    eMeta.textContent = `Trigger: ${oFlow.triggerName} · ${oFlow.topLevelActions} top-level action${oFlow.topLevelActions === 1 ? '' : 's'}`;

    eBtn.appendChild(eTitle);
    eBtn.appendChild(eMeta);

    eBtn.addEventListener('click', () => {
      sActiveSolutionFlowId = oFlow.id;
      loadFlowIntoWorkbench(oFlow.definition, `Loaded "${oFlow.displayName}" from ${sSolutionName}.`);
      renderSolutionFlowList(sSolutionName, aFlows);
    });

    eSolutionFlowList.appendChild(eBtn);
  });
};

const renderCustomConnectorList = () => {
  const aCustoms = oDiagram.getCustomConnectors();
  eCustomConnectorList.innerHTML = '';

  if (aCustoms.length === 0) {
    const eEmpty = document.createElement('div');
    eEmpty.className = 'dropzone-hint';
    eEmpty.textContent = 'No custom connectors registered yet.';
    eCustomConnectorList.appendChild(eEmpty);
    return;
  }

  aCustoms.forEach((oCustom) => {
    const eRow = document.createElement('div');
    eRow.className = 'custom-list-item';

    const eImg = document.createElement('img');
    eImg.src = oCustom.iconUri;
    eImg.alt = oCustom.displayName;

    const eMeta = document.createElement('div');
    eMeta.className = 'custom-list-meta';

    const eName = document.createElement('div');
    eName.className = 'custom-list-name';
    eName.textContent = oCustom.displayName;

    const eKey = document.createElement('div');
    eKey.className = 'custom-list-key';
    eKey.textContent = oCustom.normalizedKey;

    eMeta.appendChild(eName);
    eMeta.appendChild(eKey);

    const eRemoveBtn = document.createElement('button');
    eRemoveBtn.type = 'button';
    eRemoveBtn.className = 'btn btn-sm';
    eRemoveBtn.textContent = 'Remove';
    eRemoveBtn.addEventListener('click', () => {
      oDiagram.removeCustomConnector(oCustom.normalizedKey);
      persistCustomConnectors(oDiagram.getCustomConnectors());
      renderCustomConnectorList();
      showToast(`Removed custom connector "${oCustom.displayName}".`);
    });

    eRow.appendChild(eImg);
    eRow.appendChild(eMeta);
    eRow.appendChild(eRemoveBtn);
    eCustomConnectorList.appendChild(eRow);
  });
};

const buildDemoSolutionZipBuffer = () => {
  const sSolutionXml = `<?xml version="1.0" encoding="utf-8"?>
<ImportExportXml version="9.2.0.0">
  <SolutionManifest>
    <UniqueName>FlowDiagramDemoSolution</UniqueName>
    <LocalizedNames>
      <LocalizedName description="FlowDiagram Demo Solution" languagecode="1033" />
    </LocalizedNames>
    <Version>1.0.0.1</Version>
  </SolutionManifest>
</ImportExportXml>`;

  const sCustomizationsXml = `<?xml version="1.0" encoding="utf-8"?>
<ImportExportXml>
  <Workflows>
    <Workflow Name="SharePoint Expense Approval &amp; Custom ERP Sync">
      <JsonFileName>/Workflows/SharePointExpenseApproval-11111111-1111-1111-1111-111111111111.json</JsonFileName>
    </Workflow>
    <Workflow Name="Copilot Agent Ticket Triage">
      <JsonFileName>/Workflows/CopilotAgentTicketTriage-22222222-2222-2222-2222-222222222222.json</JsonFileName>
    </Workflow>
    <Workflow Name="Nightly API Sync &amp; Dataverse Upsert">
      <JsonFileName>/Workflows/NightlyApiSync-33333333-3333-3333-3333-333333333333.json</JsonFileName>
    </Workflow>
  </Workflows>
</ImportExportXml>`;

  return createStoredZip([
    { name: 'solution.xml', content: sSolutionXml },
    { name: 'customizations.xml', content: sCustomizationsXml },
    {
      name: 'Workflows/SharePointExpenseApproval-11111111-1111-1111-1111-111111111111.json',
      content: JSON.stringify(oSharePointApprovalFlow, null, 2)
    },
    {
      name: 'Workflows/CopilotAgentTicketTriage-22222222-2222-2222-2222-222222222222.json',
      content: JSON.stringify(oAgentTriageSwitchFlow, null, 2)
    },
    {
      name: 'Workflows/NightlyApiSync-33333333-3333-3333-3333-333333333333.json',
      content: JSON.stringify(oScheduledHttpSyncFlow, null, 2)
    }
  ]);
};

const handleUploadedFile = async (oFile) => {
  if (!oFile) {
    return;
  }
  const sLower = oFile.name.toLowerCase();
  try {
    if (sLower.endsWith('.json')) {
      const sText = await oFile.text();
      const oParsed = JSON.parse(sText);
      loadFlowIntoWorkbench(oParsed, `Loaded definition file "${oFile.name}".`);
      return;
    }
    if (sLower.endsWith('.zip')) {
      const oBuffer = await oFile.arrayBuffer();
      const oExtracted = await oDiagram.extractFlowsFromSolutionZip(oBuffer);
      aLoadedSolutionFlows = oExtracted.flows;
      sActiveSolutionFlowId = aLoadedSolutionFlows.length > 0 ? aLoadedSolutionFlows[0].id : null;
      renderSolutionFlowList(oExtracted.solutionName || oFile.name, aLoadedSolutionFlows);
      if (aLoadedSolutionFlows.length > 0) {
        loadFlowIntoWorkbench(
          aLoadedSolutionFlows[0].definition,
          `Extracted ${aLoadedSolutionFlows.length} flow${aLoadedSolutionFlows.length === 1 ? '' : 's'} from "${oFile.name}". Select any flow from the list.`
        );
      } else {
        showToast(`No Power Automate flows found in "${oFile.name}".`, 'error');
      }
      return;
    }
    showToast('Please upload a .zip (Power Platform solution) or .json (definition.json) file.', 'error');
  } catch (oErr) {
    showToast(`Failed to read "${oFile.name}": ${oErr.message}`, 'error');
  }
};

const loadDemoSolutionZip = async () => {
  try {
    const oBuffer = buildDemoSolutionZipBuffer();
    const oExtracted = await oDiagram.extractFlowsFromSolutionZip(oBuffer);
    aLoadedSolutionFlows = oExtracted.flows;
    sActiveSolutionFlowId = aLoadedSolutionFlows[0] ? aLoadedSolutionFlows[0].id : null;
    switchControlTab('solution');
    renderSolutionFlowList(oExtracted.solutionName, aLoadedSolutionFlows);
    if (aLoadedSolutionFlows[0]) {
      loadFlowIntoWorkbench(
        aLoadedSolutionFlows[0].definition,
        `Loaded demo solution "${oExtracted.solutionName}" with ${aLoadedSolutionFlows.length} flows.`
      );
    }
  } catch (oErr) {
    showToast(`Demo solution failed: ${oErr.message}`, 'error');
  }
};

// Event Bindings
eBtnDismissToast.addEventListener('click', hideToast);

eBtnToggleTheme.addEventListener('click', () => {
  const sCurrent = eHtml.getAttribute('data-theme');
  applyTheme(sCurrent === 'dark' ? 'light' : 'dark');
});

document.querySelectorAll('.panel-tab-btn').forEach((eBtn) => {
  eBtn.addEventListener('click', () => switchControlTab(eBtn.dataset.tab));
});

// Sample buttons
document.getElementById('btnLoadSampleApproval').addEventListener('click', () => {
  loadFlowIntoWorkbench(oSharePointApprovalFlow, 'Loaded SharePoint Expense Approval flow (Power Automate v3 mode).', 'v3');
});

document.getElementById('btnLoadSampleAgent').addEventListener('click', () => {
  loadFlowIntoWorkbench(oAgentTriageSwitchFlow, 'Loaded Copilot Agent Ticket Triage flow (Agent Builder inline mode).', 'agent');
});

document.getElementById('btnLoadSamplePlainMermaid').addEventListener('click', () => {
  switchControlTab('mermaid');
  eTxtMermaidCode.value = sPlainMermaidSample;
  try {
    oDiagram.loadMermaid(sPlainMermaidSample, { name: 'Plain Mermaid Expense Flow' });
    eTxtDefinitionJson.value = JSON.stringify(oDiagram.exportDefinition(), null, 2);
    showToast('Imported plain Mermaid diagram with zero metadata — connector icons were automatically inferred!');
  } catch (oErr) {
    showToast(`Mermaid import failed: ${oErr.message}`, 'error');
  }
});

// Solution ZIP dropzone & buttons
eSolutionDropzone.addEventListener('click', () => eFileSolutionInput.click());
eSolutionDropzone.addEventListener('keydown', (oEvent) => {
  if (oEvent.key === 'Enter' || oEvent.key === ' ') {
    oEvent.preventDefault();
    eFileSolutionInput.click();
  }
});

eSolutionDropzone.addEventListener('dragover', (oEvent) => {
  oEvent.preventDefault();
  eSolutionDropzone.classList.add('dragover');
});

eSolutionDropzone.addEventListener('dragleave', () => {
  eSolutionDropzone.classList.remove('dragover');
});

eSolutionDropzone.addEventListener('drop', (oEvent) => {
  oEvent.preventDefault();
  eSolutionDropzone.classList.remove('dragover');
  const oFile = oEvent.dataTransfer && oEvent.dataTransfer.files && oEvent.dataTransfer.files[0];
  handleUploadedFile(oFile);
});

eFileSolutionInput.addEventListener('change', (oEvent) => {
  const oFile = oEvent.target.files && oEvent.target.files[0];
  handleUploadedFile(oFile);
  eFileSolutionInput.value = '';
});

document.getElementById('btnGenerateSampleZip').addEventListener('click', loadDemoSolutionZip);

document.getElementById('btnDownloadSampleZip').addEventListener('click', () => {
  const oBuffer = buildDemoSolutionZipBuffer();
  const oBlob = new Blob([oBuffer], { type: 'application/zip' });
  const sUrl = URL.createObjectURL(oBlob);
  const eLink = document.createElement('a');
  eLink.href = sUrl;
  eLink.download = 'FlowDiagramDemoSolution.zip';
  document.body.appendChild(eLink);
  eLink.click();
  document.body.removeChild(eLink);
  URL.revokeObjectURL(sUrl);
  showToast('Downloaded FlowDiagramDemoSolution.zip — you can re-upload it anytime!');
});

// JSON editor buttons
document.getElementById('btnRenderJson').addEventListener('click', () => {
  try {
    const oParsed = JSON.parse(eTxtDefinitionJson.value);
    loadFlowIntoWorkbench(oParsed, 'Rendered custom definition.json.');
  } catch (oErr) {
    showToast(`Invalid JSON: ${oErr.message}`, 'error');
  }
});

document.getElementById('btnSyncJsonFromModel').addEventListener('click', () => {
  syncEditorsFromDiagram();
  showToast('Synced editor with current flow model.');
});

document.getElementById('btnCopyJson').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(eTxtDefinitionJson.value);
    showToast('Copied definition.json to clipboard.');
  } catch (oErr) {
    showToast('Copy failed — select and copy from the editor manually.', 'error');
  }
});

// Mermaid editor buttons
document.getElementById('btnExportMermaid').addEventListener('click', () => {
  try {
    eTxtMermaidCode.value = oDiagram.exportMermaid({ includeMetadata: eChkIncludeMeta.checked });
    showToast(eChkIncludeMeta.checked
      ? 'Exported Mermaid diagram with %% pa-meta: comments.'
      : 'Exported clean Mermaid diagram without metadata comments.');
  } catch (oErr) {
    showToast(`Export failed: ${oErr.message}`, 'error');
  }
});

document.getElementById('btnImportMermaid').addEventListener('click', () => {
  try {
    const oModel = oDiagram.loadMermaid(eTxtMermaidCode.value);
    eTxtDefinitionJson.value = JSON.stringify(oDiagram.exportDefinition(), null, 2);
    showToast(oModel.sourceFormat === 'mermaid-with-meta'
      ? 'Imported Mermaid diagram with full Power Automate metadata restored!'
      : 'Imported plain Mermaid diagram (types & connector icons inferred).');
  } catch (oErr) {
    showToast(`Mermaid import failed: ${oErr.message}`, 'error');
  }
});

document.getElementById('btnCopyMermaid').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(eTxtMermaidCode.value);
    showToast('Copied Mermaid code to clipboard.');
  } catch (oErr) {
    showToast('Copy failed — select and copy from the editor manually.', 'error');
  }
});

eChkIncludeMeta.addEventListener('change', () => {
  try {
    eTxtMermaidCode.value = oDiagram.exportMermaid({ includeMetadata: eChkIncludeMeta.checked });
  } catch (oErr) {
    // Ignore when no model
  }
});

// Custom connectors tab
eFileCustomIcon.addEventListener('change', (oEvent) => {
  const oFile = oEvent.target.files && oEvent.target.files[0];
  if (!oFile) {
    return;
  }
  const oReader = new FileReader();
  oReader.onload = () => {
    eTxtCustomIconUrl.value = String(oReader.result || '');
    showToast(`Loaded icon image "${oFile.name}". Click Register & Apply.`);
  };
  oReader.readAsDataURL(oFile);
});

document.getElementById('btnPresetCustomIcon').addEventListener('click', () => {
  eTxtCustomIconUrl.value = SAMPLE_CUSTOM_ICON_URI;
  showToast('Populated sample custom SVG badge URI. Click Register & Apply.');
});

document.getElementById('btnSaveCustomConnector').addEventListener('click', () => {
  const sId = eTxtCustomId.value.trim();
  const sDisplayName = eTxtCustomName.value.trim() || sId;
  const sIconUri = eTxtCustomIconUrl.value.trim();
  if (!sId) {
    showToast('Please enter a Connector API ID (e.g. shared_autoreview).', 'error');
    return;
  }
  try {
    oDiagram.registerCustomConnector(sId, {
      displayName: sDisplayName,
      iconUri: sIconUri || SAMPLE_CUSTOM_ICON_URI,
      accentColor: '#0078D4'
    });
    persistCustomConnectors(oDiagram.getCustomConnectors());
    renderCustomConnectorList();
    showToast(`Registered custom connector "${sDisplayName}" (${sId}) and refreshed diagram.`);
  } catch (oErr) {
    showToast(`Failed to register custom connector: ${oErr.message}`, 'error');
  }
});

// Initialize with the rich SharePoint + Custom Connector sample flow
renderCustomConnectorList();
loadFlowIntoWorkbench(oSharePointApprovalFlow);
