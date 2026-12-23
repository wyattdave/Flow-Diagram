// @wyattdave/flow-diagram - Power Automate Diagram Generator Library
// Public entry point combining connectorRegistry, connectorsData, definitionParser, mermaidBridge, zipReader, and renderer.

import { createConnectorRegistry, FALLBACK_ICON_SVG, CUSTOM_CONNECTOR_SVG } from './connectorRegistry.js';
import { aStandardImages as DEFAULT_STANDARD_IMAGES, aConnectionTier as DEFAULT_CONNECTION_TIERS } from './connectorsData.js';
import { parseDefinition, modelToDefinition, flattenNodes } from './definitionParser.js';
import { flowToMermaid, parseMermaid } from './mermaidBridge.js';
import { extractFlowsFromSolutionZip, unzipSolutionFlows, createStoredZip } from './zipReader.js';
import { createDiagramRenderer } from './renderer.js';

const normalizeModeOption = (vMode) => {
  if (!vMode) {
    return 'v3';
  }
  const sLower = String(vMode).trim().toLowerCase();
  if (sLower === 'agent' || sLower === 'agent-builder' || sLower === 'agentbuilder' || sLower === 'copilot') {
    return 'agent';
  }
  return 'v3';
};

const resolveShowSidePanel = (oOptions = {}) => {
  if (oOptions.disablePopup === true || oOptions.popup === false || oOptions.showSidePanel === false || oOptions.sidePanel === false) {
    return false;
  }
  return true;
};

const resolveShowFrame = (oOptions = {}) => {
  if (oOptions.showFrame === false || oOptions.frame === false) {
    return false;
  }
  return true;
};

const isJsonInput = (vInput) => {
  if (vInput && typeof vInput === 'object') {
    return true;
  }
  if (typeof vInput === 'string') {
    const sTrimmed = vInput.trim();
    return sTrimmed.startsWith('{') || sTrimmed.startsWith('[');
  }
  return false;
};

const createFlowDiagram = (oOptions = {}) => {
  const aStandard = oOptions.standardImages
    || (typeof globalThis !== 'undefined' && Array.isArray(globalThis.aStandardImages) && globalThis.aStandardImages.length > 0
      ? globalThis.aStandardImages
      : DEFAULT_STANDARD_IMAGES);

  const aTiers = oOptions.connectors
    || (typeof globalThis !== 'undefined' && Array.isArray(globalThis.aConnectionTier) && globalThis.aConnectionTier.length > 0
      ? globalThis.aConnectionTier
      : DEFAULT_CONNECTION_TIERS);

  const oRegistry = createConnectorRegistry({
    aStandardImages: aStandard,
    aConnectionTier: aTiers
  });

  if (Array.isArray(oOptions.customConnectors)) {
    oOptions.customConnectors.forEach((oCustom) => {
      if (oCustom && oCustom.id) {
        oRegistry.registerCustomConnector(oCustom.id, oCustom);
      }
    });
  }

  let oCurrentModel = null;
  let oLastSource = null;
  let oRenderer = null;

  const bDefaultFrame = resolveShowFrame(oOptions);
  const bDefaultSidePanel = resolveShowSidePanel(oOptions);

  const mount = (vTarget, oRenderOptions = {}) => {
    const eContainer = typeof vTarget === 'string' ? document.querySelector(vTarget) : vTarget;
    if (!eContainer) {
      throw new Error(`FlowDiagram container not found: ${String(vTarget)}`);
    }
    const bFrame = oRenderOptions.frame !== undefined || oRenderOptions.showFrame !== undefined
      ? resolveShowFrame(oRenderOptions)
      : bDefaultFrame;
    const bSidePanel = oRenderOptions.disablePopup !== undefined
      || oRenderOptions.popup !== undefined
      || oRenderOptions.showSidePanel !== undefined
      || oRenderOptions.sidePanel !== undefined
      ? resolveShowSidePanel(oRenderOptions)
      : bDefaultSidePanel;

    oRenderer = createDiagramRenderer(eContainer, {
      mode: normalizeModeOption(oRenderOptions.mode || oOptions.mode),
      theme: oRenderOptions.theme || oOptions.theme || 'light',
      palette: oRenderOptions.palette || oOptions.palette || 'powerautomate',
      showFrame: bFrame,
      showToolbar: bFrame ? (oRenderOptions.showToolbar !== undefined ? oRenderOptions.showToolbar !== false : oOptions.showToolbar !== false) : false,
      showSidePanel: bSidePanel,
      onNodeSelect: oRenderOptions.onNodeSelect || oOptions.onNodeSelect,
      onNodeClick: oRenderOptions.onNodeClick || oOptions.onNodeClick,
      onModeChange: oRenderOptions.onModeChange || oOptions.onModeChange
    });
    if (oCurrentModel) {
      oRenderer.setModel(oCurrentModel);
    }
    return oRenderer;
  };

  if (oOptions.container) {
    mount(oOptions.container);
  }

  const refreshFromLastSource = () => {
    if (!oLastSource) {
      return oCurrentModel;
    }
    if (oLastSource.kind === 'definition') {
      return loadDefinition(oLastSource.payload, oLastSource.options);
    }
    if (oLastSource.kind === 'mermaid') {
      return loadMermaid(oLastSource.payload, oLastSource.options);
    }
    return oCurrentModel;
  };

  const loadDefinition = (vDefinition, oLoadOptions = {}) => {
    oLastSource = { kind: 'definition', payload: vDefinition, options: oLoadOptions };
    oCurrentModel = parseDefinition(vDefinition, oRegistry, oLoadOptions);
    if (oRenderer) {
      oRenderer.setModel(oCurrentModel);
    }
    return oCurrentModel;
  };

  const loadMermaid = (sMermaidCode, oLoadOptions = {}) => {
    oLastSource = { kind: 'mermaid', payload: sMermaidCode, options: oLoadOptions };
    oCurrentModel = parseMermaid(sMermaidCode, oRegistry, oLoadOptions);
    if (oRenderer) {
      oRenderer.setModel(oCurrentModel);
    }
    return oCurrentModel;
  };

  const load = (vInput, oLoadOptions = {}) => {
    if (isJsonInput(vInput)) {
      return loadDefinition(vInput, oLoadOptions);
    }
    if (typeof vInput === 'string') {
      return loadMermaid(vInput, oLoadOptions);
    }
    throw new Error('FlowDiagram input must be a Power Automate JSON object/string or a Mermaid flowchart string.');
  };

  const exportMermaid = (oExportOptions = {}) => {
    if (!oCurrentModel) {
      throw new Error('No flow is currently loaded to export.');
    }
    return flowToMermaid(oCurrentModel, oExportOptions);
  };

  const exportDefinition = () => {
    if (!oCurrentModel) {
      throw new Error('No flow is currently loaded to export.');
    }
    return modelToDefinition(oCurrentModel);
  };

  const registerCustomConnector = (sIdOrApiId, oConfig = {}) => {
    const oSaved = oRegistry.registerCustomConnector(sIdOrApiId, oConfig);
    if (oLastSource) {
      refreshFromLastSource();
    }
    return oSaved;
  };

  const removeCustomConnector = (sIdOrApiId) => {
    oRegistry.removeCustomConnector(sIdOrApiId);
    if (oLastSource) {
      refreshFromLastSource();
    }
  };

  const setMode = (sMode) => {
    if (oRenderer) {
      oRenderer.setMode(normalizeModeOption(sMode));
    }
  };

  const setTheme = (sTheme) => {
    if (oRenderer) {
      oRenderer.setTheme(sTheme);
    }
  };

  const setPalette = (sPalette) => {
    if (oRenderer) {
      oRenderer.setPalette(sPalette);
    }
  };

  const setShowSidePanel = (bShow) => {
    if (oRenderer) {
      oRenderer.setShowSidePanel(bShow);
    }
  };

  const setShowFrame = (bShow) => {
    if (oRenderer) {
      oRenderer.setShowFrame(bShow);
    }
  };

  return {
    mount,
    load,
    loadDefinition,
    loadMermaid,
    exportMermaid,
    exportDefinition,
    registerCustomConnector,
    removeCustomConnector,
    getCustomConnectors: () => oRegistry.getCustomConnectors(),
    getModel: () => oCurrentModel,
    getRegistry: () => oRegistry,
    setMode,
    setTheme,
    setPalette,
    setShowSidePanel,
    setShowFrame,
    selectNode: (sNodeId) => oRenderer && oRenderer.selectNode(sNodeId),
    getState: () => (oRenderer ? oRenderer.getState() : null),
    extractFlowsFromSolutionZip,
    unzipSolutionFlows
  };
};

// Super-simple one-call helper:
// Drop `<div id="flow-diagram"></div>` into HTML and call:
//   renderFlowDiagram(vJsonOrMermaid, { mode: 'power-automate' | 'agent', disablePopup: false, frame: true, container: '#flow-diagram', onNodeSelect })
const renderFlowDiagram = (vInput, oOptions = {}) => {
  const vContainer = oOptions.container || '#flow-diagram';
  const oDiagram = createFlowDiagram({
    ...oOptions,
    container: vContainer,
    mode: normalizeModeOption(oOptions.mode),
    showFrame: resolveShowFrame(oOptions),
    showSidePanel: resolveShowSidePanel(oOptions)
  });

  if (vInput !== undefined && vInput !== null) {
    oDiagram.load(vInput, {
      name: oOptions.name,
      description: oOptions.description
    });
  }

  return oDiagram;
};

// Expose global for non-module consumers / <script src="..."> bundle
if (typeof globalThis !== 'undefined') {
  globalThis.FlowDiagram = {
    render: renderFlowDiagram,
    renderFlowDiagram,
    unzipSolutionFlows,
    createFlowDiagram,
    createConnectorRegistry,
    parseDefinition,
    modelToDefinition,
    flattenNodes,
    flowToMermaid,
    parseMermaid,
    extractFlowsFromSolutionZip,
    createStoredZip
  };
}

export {
  renderFlowDiagram,
  unzipSolutionFlows,
  createFlowDiagram,
  createConnectorRegistry,
  parseDefinition,
  modelToDefinition,
  flattenNodes,
  flowToMermaid,
  parseMermaid,
  extractFlowsFromSolutionZip,
  createStoredZip,
  DEFAULT_STANDARD_IMAGES as aStandardImages,
  DEFAULT_CONNECTION_TIERS as aConnectionTier,
  FALLBACK_ICON_SVG,
  CUSTOM_CONNECTOR_SVG
};
