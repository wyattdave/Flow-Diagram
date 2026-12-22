// Connector icon & metadata registry backed by connectors.js plus custom connectors
// Uses authentic Microsoft Power Automate designer brand & connector colours.

const FALLBACK_ICON_SVG = 'data:image/svg+xml;base64,' + (
  typeof btoa === 'function'
    ? btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#0066FF"/><path d="M10 11h12v2H10zm0 4h12v2H10zm0 4h8v2h-8z" fill="#FFFFFF"/></svg>')
    : Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#0066FF"/><path d="M10 11h12v2H10zm0 4h12v2H10zm0 4h8v2h-8z" fill="#FFFFFF"/></svg>').toString('base64')
);

const CUSTOM_CONNECTOR_RAW_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="4" fill="#00C853"/><g fill="none" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M16.4 23.2A8.5 8.5 0 1 1 23.2 15.2"/><path d="M15.4 23.3C12.8 21.4 11.4 18.4 11.4 15.1c0-3.5 1.5-6.6 3.9-8.4"/><path d="M15.3 6.7c2.1 1.5 3.5 4.2 3.8 7.3"/><path d="M7.4 12.4h15.2"/><path d="M7.4 17.8h8.9"/><circle cx="21.5" cy="18.6" r="2.8"/><path d="M16.8 26.2c.5-2.6 2.3-4.2 4.7-4.2s4.2 1.6 4.7 4.2"/></g></svg>';

const CUSTOM_CONNECTOR_SVG = 'data:image/svg+xml;base64,' + (
  typeof btoa === 'function'
    ? btoa(CUSTOM_CONNECTOR_RAW_SVG)
    : Buffer.from(CUSTOM_CONNECTOR_RAW_SVG).toString('base64')
);

// Official Microsoft Power Automate v3 / Logic Apps action header & accent colours
const STANDARD_ACTION_ACCENTS = {
  Request: '#0077FF',
  Button: '#0077FF',
  Recurrence: '#1F85FF',
  Wait: '#1F85FF',
  If: '#484F58',
  Switch: '#484F58',
  Foreach: '#486991',
  Until: '#486991',
  Do_until: '#486991',
  Scope: '#8C3900',
  Terminate: '#F41700',
  InitializeVariable: '#770BD6',
  SetVariable: '#770BD6',
  AppendToStringVariable: '#770BD6',
  AppendToArrayVariable: '#770BD6',
  IncrementVariable: '#770BD6',
  DecrementVariable: '#770BD6',
  Compose: '#8C6CFF',
  ParseJson: '#8C6CFF',
  Query: '#8C6CFF',
  Filter: '#8C6CFF',
  Select: '#8C6CFF',
  Table: '#8C6CFF',
  Union: '#8C6CFF',
  Join: '#8C6CFF',
  Response: '#009DA5',
  Http: '#117865',
  HTTP: '#117865',
  Workflow: '#0077FF',
  OpenApiConnection: '#0066FF',
  OpenApiConnectionWebhook: '#0066FF',
  OpenApiConnectionNotification: '#0066FF',
  ApiConnection: '#0066FF',
  ApiConnectionWebhook: '#0066FF'
};

// Official Power Platform connector brand colours used on card top accent strips
const CONNECTOR_BRAND_COLORS = {
  shared_sharepointonline: '#036C70',
  shared_office365: '#0078D4',
  shared_office365users: '#0078D4',
  shared_office365groups: '#0078D4',
  shared_teams: '#464EB8',
  shared_commondataserviceforapps: '#0A7B3E',
  shared_commondataservice: '#0A7B3E',
  shared_excelonlinebusiness: '#217346',
  shared_onedriveforbusiness: '#0078D4',
  shared_approvals: '#0066FF',
  shared_planner: '#31752F',
  shared_sql: '#0078D4',
  shared_azureblob: '#0078D4',
  shared_visualstudioteamservices: '#0078D7',
  shared_powerappsnotification: '#742774',
  shared_powerbi: '#F2C811',
  shared_wordonlinebusiness: '#2B579A',
  shared_forms: '#038387',
  shared_aibuilder: '#0066FF',
  shared_keyvault: '#0078D4'
};

const ACTION_TYPE_TO_STANDARD_KEY = {
  Request: 'Button',
  Manual: 'Button',
  Recurrence: 'Recurrence',
  Until: 'Do_until',
  Do_until: 'Do_until',
  Scope: 'Scope',
  Foreach: 'Foreach',
  Switch: 'Switch',
  If: 'If',
  Terminate: 'Terminate',
  InitializeVariable: 'InitializeVariable',
  SetVariable: 'SetVariable',
  AppendToStringVariable: 'AppendToStringVariable',
  AppendToArrayVariable: 'AppendToArrayVariable',
  IncrementVariable: 'IncrementVariable',
  DecrementVariable: 'DecrementVariable',
  Compose: 'Compose',
  ParseJson: 'ParseJson',
  Query: 'Query',
  Filter: 'Filter',
  Select: 'Select',
  Union: 'Union',
  Table: 'Table',
  Join: 'Filter',
  Wait: 'Wait',
  Response: 'Response',
  Http: 'Http',
  HTTP: 'Http',
  Workflow: 'childflow',
  PowerApp: 'PowerApp',
  PowerAppV2: 'PowerAppV2'
};

const createConnectorRegistry = (oInitialSources = {}) => {
  const oStandardByKey = new Map();
  const oConnectorByKey = new Map();
  const oCustomByKey = new Map();
  const oIconCache = new Map();

  const normalizeKey = (sKey) => {
    if (!sKey || typeof sKey !== 'string') {
      return '';
    }
    let sClean = sKey.trim().toLowerCase();
    if (sClean.includes('/apis/')) {
      sClean = sClean.split('/apis/').pop();
    }
    if (sClean.startsWith('shared_')) {
      sClean = sClean.replace(/-\d+$/, '');
    }
    return sClean;
  };

  const loadStandardImages = (aImages) => {
    if (!Array.isArray(aImages)) {
      return;
    }
    aImages.forEach((oEntry) => {
      if (!oEntry || !oEntry.name) {
        return;
      }
      const aAliases = String(oEntry.name).split('|');
      aAliases.forEach((sAlias) => {
        const sNorm = normalizeKey(sAlias);
        if (sNorm) {
          oStandardByKey.set(sNorm, {
            name: sAlias,
            iconUri: oEntry.iconUri || FALLBACK_ICON_SVG,
            displayName: sAlias.replace(/_/g, ' '),
            tier: 'Built-in',
            isCustom: false
          });
        }
      });
    });
    oIconCache.clear();
  };

  const loadConnectionTiers = (aConnectors) => {
    if (!Array.isArray(aConnectors)) {
      return;
    }
    aConnectors.forEach((oEntry) => {
      if (!oEntry || !oEntry.name) {
        return;
      }
      const oProps = oEntry.properties || {};
      const sNorm = normalizeKey(oEntry.name);
      const oRecord = {
        name: oEntry.name,
        displayName: oProps.displayName || oEntry.name,
        iconUri: oProps.iconUri || FALLBACK_ICON_SVG,
        tier: oProps.tier || 'Standard',
        description: oProps.description || '',
        accentColor: CONNECTOR_BRAND_COLORS[sNorm] || '#0078D4',
        isCustom: Boolean(oProps.isCustomApi)
      };
      oConnectorByKey.set(sNorm, oRecord);
      if (sNorm.startsWith('shared_')) {
        oConnectorByKey.set(sNorm.slice(7), oRecord);
      }
    });
    oIconCache.clear();
  };

  const registerCustomConnector = (sIdOrApiId, oConfig = {}) => {
    const sNorm = normalizeKey(sIdOrApiId);
    if (!sNorm) {
      throw new Error('Custom connector requires a non-empty identifier.');
    }
    const oRecord = {
      name: sIdOrApiId,
      normalizedKey: sNorm,
      displayName: oConfig.displayName || sIdOrApiId,
      iconUri: oConfig.iconUri || CUSTOM_CONNECTOR_SVG,
      tier: oConfig.tier || 'Custom',
      accentColor: oConfig.accentColor || '#00C853',
      description: oConfig.description || 'Custom Connector',
      isCustom: true
    };
    oCustomByKey.set(sNorm, oRecord);
    if (sNorm.startsWith('shared_')) {
      oCustomByKey.set(sNorm.slice(7), oRecord);
    }
    oIconCache.clear();
    return oRecord;
  };

  const removeCustomConnector = (sIdOrApiId) => {
    const sNorm = normalizeKey(sIdOrApiId);
    oCustomByKey.delete(sNorm);
    if (sNorm.startsWith('shared_')) {
      oCustomByKey.delete(sNorm.slice(7));
    }
    oIconCache.clear();
  };

  const getCustomConnectors = () => {
    const aUnique = [];
    const oSeen = new Set();
    oCustomByKey.forEach((oRecord) => {
      if (!oSeen.has(oRecord.normalizedKey)) {
        oSeen.add(oRecord.normalizedKey);
        aUnique.push({ ...oRecord });
      }
    });
    return aUnique;
  };

  const resolveConnector = (oLookup = {}) => {
    const sCacheKey = JSON.stringify([
      oLookup.apiId || '',
      oLookup.connectionName || '',
      oLookup.type || '',
      oLookup.kind || '',
      oLookup.operationId || '',
      oLookup.connectorName || ''
    ]);
    if (oIconCache.has(sCacheKey)) {
      return oIconCache.get(sCacheKey);
    }

    const aCandidates = [];
    if (oLookup.apiId) {
      aCandidates.push(normalizeKey(oLookup.apiId));
    }
    if (oLookup.connectionName) {
      aCandidates.push(normalizeKey(oLookup.connectionName));
    }
    if (oLookup.connectorName) {
      aCandidates.push(normalizeKey(oLookup.connectorName));
    }

    let oFound = null;

    // 1. Custom connectors take highest priority so users can override any connector
    for (let iIndex = 0; iIndex < aCandidates.length; iIndex += 1) {
      const sCandidate = aCandidates[iIndex];
      if (sCandidate && oCustomByKey.has(sCandidate)) {
        oFound = oCustomByKey.get(sCandidate);
        break;
      }
    }

    // 2. Match known connector catalog (aConnectionTier from connectors.js)
    if (!oFound) {
      for (let iIndex = 0; iIndex < aCandidates.length; iIndex += 1) {
        const sCandidate = aCandidates[iIndex];
        if (!sCandidate) {
          continue;
        }
        if (oConnectorByKey.has(sCandidate)) {
          oFound = oConnectorByKey.get(sCandidate);
          break;
        }
        const sWithoutSuffix = sCandidate.replace(/[_-]\d+$/, '');
        if (oConnectorByKey.has(sWithoutSuffix)) {
          oFound = oConnectorByKey.get(sWithoutSuffix);
          break;
        }
      }
    }

    // 3. Match built-in action/trigger standard icons (aStandardImages from connectors.js)
    if (!oFound) {
      const aBuiltInCandidates = [];
      if (oLookup.kind) {
        aBuiltInCandidates.push(oLookup.kind);
      }
      if (oLookup.type && ACTION_TYPE_TO_STANDARD_KEY[oLookup.type]) {
        aBuiltInCandidates.push(ACTION_TYPE_TO_STANDARD_KEY[oLookup.type]);
      }
      if (oLookup.type) {
        aBuiltInCandidates.push(oLookup.type);
      }
      if (oLookup.operationId) {
        aBuiltInCandidates.push(oLookup.operationId);
      }
      for (let iIndex = 0; iIndex < aBuiltInCandidates.length; iIndex += 1) {
        const sNorm = normalizeKey(aBuiltInCandidates[iIndex]);
        if (sNorm && oStandardByKey.has(sNorm)) {
          oFound = oStandardByKey.get(sNorm);
          break;
        }
      }
    }

    // 4. Custom connector heuristic: if apiId looks like shared_<custom> but isn't in catalog
    if (!oFound && (oLookup.apiId || oLookup.connectionName)) {
      const sRaw = oLookup.apiId || oLookup.connectionName;
      const sCleanName = normalizeKey(sRaw).replace(/^shared_/, '');
      oFound = {
        name: sRaw,
        displayName: oLookup.connectorName || sCleanName.replace(/[_-]+/g, ' ').replace(/\b\w/g, (sCh) => sCh.toUpperCase()) || 'Custom Connector',
        iconUri: CUSTOM_CONNECTOR_SVG,
        tier: 'Custom',
        accentColor: '#00C853',
        isCustom: true,
        isUnregisteredCustom: true
      };
    }

    // 5. Fallback
    if (!oFound) {
      const sType = oLookup.type || 'Action';
      oFound = {
        name: sType,
        displayName: sType.replace(/([A-Z])/g, ' $1').trim(),
        iconUri: FALLBACK_ICON_SVG,
        tier: 'Built-in',
        accentColor: STANDARD_ACTION_ACCENTS[sType] || '#0066FF',
        isCustom: false
      };
    }

    const sResolvedAccent = oFound.accentColor
      || STANDARD_ACTION_ACCENTS[oLookup.type]
      || (oFound.isCustom ? '#00C853' : '#0066FF');

    const oResult = {
      ...oFound,
      accentColor: sResolvedAccent
    };

    oIconCache.set(sCacheKey, oResult);
    return oResult;
  };

  // Auto-load globals if running in browser with connectors.js loaded
  const aInitialStandard = oInitialSources.aStandardImages
    || (typeof globalThis !== 'undefined' && Array.isArray(globalThis.aStandardImages) ? globalThis.aStandardImages : []);
  const aInitialTiers = oInitialSources.aConnectionTier
    || (typeof globalThis !== 'undefined' && Array.isArray(globalThis.aConnectionTier) ? globalThis.aConnectionTier : []);

  loadStandardImages(aInitialStandard);
  loadConnectionTiers(aInitialTiers);

  return {
    loadStandardImages,
    loadConnectionTiers,
    registerCustomConnector,
    removeCustomConnector,
    getCustomConnectors,
    resolveConnector,
    normalizeKey,
    getStats: () => ({
      standardCount: oStandardByKey.size,
      connectorCount: oConnectorByKey.size,
      customCount: getCustomConnectors().length
    }),
    FALLBACK_ICON_SVG,
    CUSTOM_CONNECTOR_SVG
  };
};

export {
  createConnectorRegistry,
  FALLBACK_ICON_SVG,
  CUSTOM_CONNECTOR_SVG,
  STANDARD_ACTION_ACCENTS,
  CONNECTOR_BRAND_COLORS
};
