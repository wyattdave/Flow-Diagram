// @wyattdave/flow-diagram - Power Automate Diagram Generator Library
// Public entry point combining connectorRegistry, connectorsData, definitionParser, mermaidBridge, zipReader, and renderer.

import { createConnectorRegistry, FALLBACK_ICON_SVG, CUSTOM_CONNECTOR_SVG } from './connectorRegistry.js';
import { aStandardImages as DEFAULT_STANDARD_IMAGES, aConnectionTier as DEFAULT_CONNECTION_TIERS } from './connectorsData.js';
import { parseDefinition, modelToDefinition, flattenNodes } from './definitionParser.js';
import { flowToMermaid, parseMermaid } from './mermaidBridge.js';
import { extractFlowsFromSolutionZip, createStoredZip } from './zipReader.js';
import { createDiagramRenderer } from './renderer.js';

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

  const mount = (vTarget, oRenderOptions = {}) => {
    const eContainer = typeof vTarget === 'string' ? document.querySelector(vTarget) : vTarget;
    if (!eContainer) {
      throw new Error(`FlowDiagram container not found: ${String(vTarget)}`);
    }
    oRenderer = createDiagramRenderer(eContainer, {
      mode: oOptions.mode || 'v3',
      theme: oOptions.theme || 'light',
      palette: oOptions.palette || 'powerautomate',
      showToolbar: oOptions.showToolbar !== false,
      onNodeSelect: oOptions.onNodeSelect,
      onModeChange: oOptions.onModeChange,
      ...oRenderOptions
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
      oRenderer.setMode(sMode);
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

  return {
    mount,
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
    selectNode: (sNodeId) => oRenderer && oRenderer.selectNode(sNodeId),
    getState: () => (oRenderer ? oRenderer.getState() : null),
    extractFlowsFromSolutionZip
  };
};

// Expose global for non-module consumers when desired
if (typeof globalThis !== 'undefined') {
  globalThis.FlowDiagram = {
    createFlowDiagram,
    createConnectorRegistry,
    parseDefinition,
    modelToDefinition,
    flowToMermaid,
    parseMermaid,
    extractFlowsFromSolutionZip,
    createStoredZip
  };
}

export {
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
