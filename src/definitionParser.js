// Parses Power Automate definition.json / solution workflow JSON into a normalized FlowModel

const CONTAINER_TYPES = new Set(['If', 'Switch', 'Foreach', 'Until', 'Scope']);

const humanizeName = (sRawName) => {
  if (!sRawName || typeof sRawName !== 'string') {
    return 'Untitled';
  }
  return sRawName.replace(/_/g, ' ').trim();
};

const extractConnectionReferences = (oRawRoot) => {
  const oMap = {};
  const oProps = oRawRoot && oRawRoot.properties ? oRawRoot.properties : oRawRoot;
  const oRefs = (oProps && oProps.connectionReferences) || (oRawRoot && oRawRoot.connectionReferences) || {};

  if (Array.isArray(oRefs)) {
    oRefs.forEach((oRef) => {
      if (oRef && oRef.connectionreferencelogicalname) {
        oMap[oRef.connectionreferencelogicalname] = {
          apiName: oRef.type || oRef.connectorid || '',
          displayName: oRef.connectionreferencedisplayname || oRef.connectionreferencelogicalname
        };
      }
    });
  } else if (oRefs && typeof oRefs === 'object') {
    Object.keys(oRefs).forEach((sKey) => {
      const oRef = oRefs[sKey];
      if (oRef && typeof oRef === 'object') {
        const sApiName = (oRef.api && oRef.api.name) || oRef.apiId || oRef.id || sKey;
        oMap[sKey] = {
          apiName: sApiName,
          displayName: oRef.displayName || oRef.connectionName || sKey
        };
      }
    });
  }
  return oMap;
};

const extractDefinitionBlock = (oRawInput) => {
  if (!oRawInput || typeof oRawInput !== 'object') {
    throw new Error('Flow definition must be a valid JSON object.');
  }
  // Format 1: Solution workflow JSON { properties: { definition: { triggers, actions }, connectionReferences } }
  if (oRawInput.properties && oRawInput.properties.definition) {
    return {
      oDefinition: oRawInput.properties.definition,
      sFlowName: oRawInput.properties.displayName || oRawInput.name || 'Power Automate Flow',
      sDescription: oRawInput.properties.description || '',
      oConnectionReferences: extractConnectionReferences(oRawInput)
    };
  }
  // Format 2: { definition: { triggers, actions }, connectionReferences }
  if (oRawInput.definition && (oRawInput.definition.triggers || oRawInput.definition.actions)) {
    return {
      oDefinition: oRawInput.definition,
      sFlowName: oRawInput.displayName || oRawInput.name || 'Power Automate Flow',
      sDescription: oRawInput.description || '',
      oConnectionReferences: extractConnectionReferences(oRawInput)
    };
  }
  // Format 3: Direct definition.json { triggers, actions, parameters, ... }
  if (oRawInput.triggers || oRawInput.actions) {
    return {
      oDefinition: oRawInput,
      sFlowName: oRawInput.displayName || oRawInput.name || 'Power Automate Flow',
      sDescription: oRawInput.description || '',
      oConnectionReferences: extractConnectionReferences(oRawInput)
    };
  }
  throw new Error('Unrecognized definition.json structure: expected "triggers" or "actions".');
};

const extractConnectorLookup = (oRawNode, oConnectionReferences) => {
  const oInputs = oRawNode && oRawNode.inputs ? oRawNode.inputs : {};
  const oHost = oInputs.host || {};
  let sApiId = oHost.apiId || '';
  let sConnectionName = oHost.connectionName || '';
  const sOperationId = oHost.operationId || '';

  // Legacy ApiConnection format: inputs.host.connection.name
  if (!sConnectionName && oHost.connection && oHost.connection.name) {
    const sRawConn = String(oHost.connection.name);
    const aMatch = sRawConn.match(/'([^']+)'/);
    sConnectionName = aMatch ? aMatch[1] : sRawConn;
  }

  // Resolve connection reference logical name to actual apiId if available
  let sConnectorDisplayName = '';
  if (sConnectionName && oConnectionReferences[sConnectionName]) {
    const oRef = oConnectionReferences[sConnectionName];
    if (!sApiId && oRef.apiName) {
      sApiId = oRef.apiName;
    }
    sConnectorDisplayName = oRef.displayName || '';
  }

  // Fallback for OpenApiConnection where connectionName starts with shared_
  if (!sApiId && sConnectionName && sConnectionName.toLowerCase().includes('shared_')) {
    sApiId = sConnectionName;
  }

  return {
    apiId: sApiId,
    connectionName: sConnectionName,
    operationId: sOperationId,
    type: oRawNode.type || 'Action',
    kind: oRawNode.kind || '',
    connectorName: sConnectorDisplayName
  };
};

const buildRunAfterList = (oRunAfter) => {
  if (!oRunAfter || typeof oRunAfter !== 'object') {
    return [];
  }
  return Object.keys(oRunAfter).map((sParentId) => ({
    actionId: sParentId,
    statuses: Array.isArray(oRunAfter[sParentId]) ? oRunAfter[sParentId] : ['Succeeded']
  }));
};

const buildInputsSummary = (oRawNode) => {
  const oInputs = oRawNode && oRawNode.inputs ? oRawNode.inputs : null;
  if (!oInputs) {
    if (oRawNode.expression) {
      return { expression: oRawNode.expression };
    }
    if (oRawNode.foreach) {
      return { foreach: oRawNode.foreach };
    }
    return {};
  }
  if (typeof oInputs !== 'object') {
    return { value: oInputs };
  }
  if (oInputs.parameters && typeof oInputs.parameters === 'object') {
    return oInputs.parameters;
  }
  const oFiltered = {};
  Object.keys(oInputs).forEach((sKey) => {
    if (sKey !== 'host') {
      oFiltered[sKey] = oInputs[sKey];
    }
  });
  return oFiltered;
};

const buildSettingsSummary = (oRawNode) => {
  const oSettings = {};
  if (oRawNode.runtimeConfiguration) {
    oSettings.runtimeConfiguration = oRawNode.runtimeConfiguration;
  }
  if (oRawNode.limit) {
    oSettings.limit = oRawNode.limit;
  }
  if (oRawNode.recurrence) {
    oSettings.recurrence = oRawNode.recurrence;
  }
  if (oRawNode.splitOn) {
    oSettings.splitOn = oRawNode.splitOn;
  }
  if (oRawNode.operationOptions) {
    oSettings.operationOptions = oRawNode.operationOptions;
  }
  if (oRawNode.trackedProperties) {
    oSettings.trackedProperties = oRawNode.trackedProperties;
  }
  if (oRawNode.inputs && oRawNode.inputs.retryPolicy) {
    oSettings.retryPolicy = oRawNode.inputs.retryPolicy;
  }
  return oSettings;
};

const sortActionsTopologically = (oActionsMap) => {
  const aNames = Object.keys(oActionsMap || {});
  if (aNames.length === 0) {
    return [];
  }
  const oInDegree = new Map();
  const oChildren = new Map();
  aNames.forEach((sName) => {
    oInDegree.set(sName, 0);
    oChildren.set(sName, []);
  });

  aNames.forEach((sName) => {
    const oRaw = oActionsMap[sName];
    const oRunAfter = (oRaw && oRaw.runAfter) || {};
    Object.keys(oRunAfter).forEach((sDep) => {
      if (oInDegree.has(sDep)) {
        oInDegree.set(sName, oInDegree.get(sName) + 1);
        oChildren.get(sDep).push(sName);
      }
    });
  });

  const aQueue = aNames.filter((sName) => oInDegree.get(sName) === 0);
  const aOrdered = [];
  const oVisited = new Set();

  while (aQueue.length > 0) {
    const sCurrent = aQueue.shift();
    if (oVisited.has(sCurrent)) {
      continue;
    }
    oVisited.add(sCurrent);
    aOrdered.push(sCurrent);
    const aNext = oChildren.get(sCurrent) || [];
    aNext.forEach((sChild) => {
      const iNextDegree = oInDegree.get(sChild) - 1;
      oInDegree.set(sChild, iNextDegree);
      if (iNextDegree <= 0) {
        aQueue.push(sChild);
      }
    });
  }

  // Append any remaining nodes (e.g., broken cycles)
  aNames.forEach((sName) => {
    if (!oVisited.has(sName)) {
      aOrdered.push(sName);
    }
  });

  return aOrdered;
};

const parseActionMap = (oActionsMap, oConnectionReferences, oRegistry, sParentId = null, sBranchName = null) => {
  if (!oActionsMap || typeof oActionsMap !== 'object') {
    return [];
  }
  const aSortedNames = sortActionsTopologically(oActionsMap);
  return aSortedNames.map((sName) => parseSingleNode(sName, oActionsMap[sName], oConnectionReferences, oRegistry, false, sParentId, sBranchName));
};

const parseSingleNode = (sId, oRawNode, oConnectionReferences, oRegistry, bIsTrigger, sParentId = null, sBranchName = null) => {
  const oSafeRaw = oRawNode || {};
  const oLookup = extractConnectorLookup(oSafeRaw, oConnectionReferences);
  const oConnector = oRegistry ? oRegistry.resolveConnector(oLookup) : {
    displayName: oSafeRaw.type || 'Action',
    iconUri: '',
    tier: 'Standard',
    accentColor: '#0066B4',
    isCustom: false
  };

  const sType = oSafeRaw.type || (bIsTrigger ? 'Request' : 'Action');
  const aBranches = [];

  if (sType === 'If') {
    aBranches.push({
      id: `${sId}__true`,
      label: 'True',
      kind: 'yes',
      actions: parseActionMap(oSafeRaw.actions || {}, oConnectionReferences, oRegistry, sId, 'True')
    });
    aBranches.push({
      id: `${sId}__false`,
      label: 'False',
      kind: 'no',
      actions: parseActionMap((oSafeRaw.else && oSafeRaw.else.actions) || {}, oConnectionReferences, oRegistry, sId, 'False')
    });
  } else if (sType === 'Switch') {
    const oCases = oSafeRaw.cases || {};
    Object.keys(oCases).forEach((sCaseKey) => {
      const oCase = oCases[sCaseKey] || {};
      const sCaseVal = oCase.case !== undefined ? `= ${String(oCase.case)}` : '';
      aBranches.push({
        id: `${sId}__case_${sCaseKey}`,
        label: sCaseVal ? `${humanizeName(sCaseKey)} (${sCaseVal})` : humanizeName(sCaseKey),
        caseKey: sCaseKey,
        caseValue: oCase.case,
        kind: 'case',
        actions: parseActionMap(oCase.actions || {}, oConnectionReferences, oRegistry, sId, sCaseKey)
      });
    });
    aBranches.push({
      id: `${sId}__default`,
      label: 'Default',
      kind: 'default',
      actions: parseActionMap((oSafeRaw.default && oSafeRaw.default.actions) || {}, oConnectionReferences, oRegistry, sId, 'Default')
    });
  } else if (sType === 'Foreach' || sType === 'Until' || sType === 'Scope') {
    aBranches.push({
      id: `${sId}__body`,
      label: sType === 'Scope' ? 'Scope Actions' : (sType === 'Foreach' ? 'Loop Body' : 'Until Body'),
      kind: 'body',
      actions: parseActionMap(oSafeRaw.actions || {}, oConnectionReferences, oRegistry, sId, 'Body')
    });
  }

  return {
    id: sId,
    title: humanizeName(sId),
    type: sType,
    kind: oSafeRaw.kind || '',
    isTrigger: Boolean(bIsTrigger),
    isContainer: CONTAINER_TYPES.has(sType),
    parentId: sParentId,
    branchName: sBranchName,
    description: oSafeRaw.description || '',
    runAfter: bIsTrigger ? [] : buildRunAfterList(oSafeRaw.runAfter),
    connector: oConnector,
    connectorLookup: oLookup,
    operationId: oLookup.operationId || '',
    inputs: buildInputsSummary(oSafeRaw),
    expression: oSafeRaw.expression || null,
    foreach: oSafeRaw.foreach || null,
    settings: buildSettingsSummary(oSafeRaw),
    metadata: oSafeRaw.metadata || {},
    branches: aBranches,
    raw: oSafeRaw
  };
};

const flattenNodes = (oModel) => {
  const aAll = [];
  if (oModel.trigger) {
    aAll.push(oModel.trigger);
  }
  const visitList = (aList) => {
    aList.forEach((oNode) => {
      aAll.push(oNode);
      if (oNode.branches && oNode.branches.length > 0) {
        oNode.branches.forEach((oBranch) => visitList(oBranch.actions));
      }
    });
  };
  visitList(oModel.actions || []);
  return aAll;
};

const parseDefinition = (vInput, oRegistry, oOptions = {}) => {
  const oRaw = typeof vInput === 'string' ? JSON.parse(vInput) : vInput;
  const { oDefinition, sFlowName, sDescription, oConnectionReferences } = extractDefinitionBlock(oRaw);

  const oTriggers = oDefinition.triggers || {};
  const aTriggerKeys = Object.keys(oTriggers);
  const oTrigger = aTriggerKeys.length > 0
    ? parseSingleNode(aTriggerKeys[0], oTriggers[aTriggerKeys[0]], oConnectionReferences, oRegistry, true)
    : null;

  const aActions = parseActionMap(oDefinition.actions || {}, oConnectionReferences, oRegistry, null, null);

  const oModel = {
    name: oOptions.name || sFlowName,
    description: oOptions.description || sDescription,
    schema: oDefinition.$schema || '',
    contentVersion: oDefinition.contentVersion || '1.0.0.0',
    parameters: oDefinition.parameters || {},
    connectionReferences: oConnectionReferences,
    trigger: oTrigger,
    actions: aActions,
    rawDefinition: oDefinition,
    sourceFormat: 'definition'
  };

  const aAllNodes = flattenNodes(oModel);
  const oCustomConnectors = new Map();
  aAllNodes.forEach((oNode) => {
    if (oNode.connector && oNode.connector.isCustom) {
      const sKey = oNode.connectorLookup.apiId || oNode.connectorLookup.connectionName || oNode.connector.name;
      if (sKey && !oCustomConnectors.has(sKey)) {
        oCustomConnectors.set(sKey, {
          key: sKey,
          displayName: oNode.connector.displayName,
          isUnregistered: Boolean(oNode.connector.isUnregisteredCustom)
        });
      }
    }
  });

  oModel.stats = {
    totalSteps: aAllNodes.length,
    actionCount: aAllNodes.length - (oTrigger ? 1 : 0),
    containerCount: aAllNodes.filter((oN) => oN.isContainer).length,
    customConnectors: Array.from(oCustomConnectors.values())
  };

  return oModel;
};

// Reconstruct a clean Power Automate definition.json from a FlowModel
const modelToDefinition = (oModel) => {
  const serializeNode = (oNode) => {
    if (oNode.raw && typeof oNode.raw === 'object' && Object.keys(oNode.raw).length > 0 && oModel.sourceFormat === 'definition') {
      return oNode.raw;
    }
    const oRaw = {
      type: oNode.type || 'Compose'
    };
    if (oNode.kind) {
      oRaw.kind = oNode.kind;
    }
    if (oNode.description) {
      oRaw.description = oNode.description;
    }
    if (!oNode.isTrigger) {
      const oRunAfter = {};
      (oNode.runAfter || []).forEach((oDep) => {
        oRunAfter[oDep.actionId] = oDep.statuses || ['Succeeded'];
      });
      oRaw.runAfter = oRunAfter;
    }
    if (oNode.connectorLookup && (oNode.connectorLookup.apiId || oNode.connectorLookup.connectionName || oNode.connectorLookup.operationId)) {
      oRaw.inputs = {
        host: {
          ...(oNode.connectorLookup.apiId ? { apiId: oNode.connectorLookup.apiId } : {}),
          ...(oNode.connectorLookup.connectionName ? { connectionName: oNode.connectorLookup.connectionName } : {}),
          ...(oNode.connectorLookup.operationId ? { operationId: oNode.connectorLookup.operationId } : {})
        },
        ...(oNode.inputs && Object.keys(oNode.inputs).length > 0 ? { parameters: oNode.inputs } : {})
      };
    } else if (oNode.inputs && Object.keys(oNode.inputs).length > 0) {
      oRaw.inputs = oNode.inputs.value !== undefined && Object.keys(oNode.inputs).length === 1
        ? oNode.inputs.value
        : oNode.inputs;
    }
    if (oNode.expression) {
      oRaw.expression = oNode.expression;
    }
    if (oNode.foreach) {
      oRaw.foreach = oNode.foreach;
    }
    if (oNode.settings && typeof oNode.settings === 'object') {
      Object.keys(oNode.settings).forEach((sKey) => {
        if (sKey !== 'retryPolicy') {
          oRaw[sKey] = oNode.settings[sKey];
        }
      });
    }
    if (oNode.type === 'If') {
      const oTrueBranch = (oNode.branches || []).find((oB) => oB.kind === 'yes' || oB.label === 'True');
      const oFalseBranch = (oNode.branches || []).find((oB) => oB.kind === 'no' || oB.label === 'False');
      oRaw.actions = serializeActionList(oTrueBranch ? oTrueBranch.actions : []);
      oRaw.else = {
        actions: serializeActionList(oFalseBranch ? oFalseBranch.actions : [])
      };
    } else if (oNode.type === 'Switch') {
      const oCases = {};
      let oDefaultActions = {};
      (oNode.branches || []).forEach((oBranch) => {
        if (oBranch.kind === 'default') {
          oDefaultActions = serializeActionList(oBranch.actions);
        } else {
          const sCaseKey = oBranch.caseKey || oBranch.label.replace(/\s+/g, '_');
          oCases[sCaseKey] = {
            case: oBranch.caseValue !== undefined ? oBranch.caseValue : oBranch.label,
            actions: serializeActionList(oBranch.actions)
          };
        }
      });
      oRaw.cases = oCases;
      oRaw.default = { actions: oDefaultActions };
    } else if (oNode.type === 'Foreach' || oNode.type === 'Until' || oNode.type === 'Scope') {
      const oBody = (oNode.branches || [])[0];
      oRaw.actions = serializeActionList(oBody ? oBody.actions : []);
    }
    return oRaw;
  };

  const serializeActionList = (aList) => {
    const oMap = {};
    (aList || []).forEach((oNode) => {
      oMap[oNode.id] = serializeNode(oNode);
    });
    return oMap;
  };

  const oTriggers = {};
  if (oModel.trigger) {
    oTriggers[oModel.trigger.id] = serializeNode(oModel.trigger);
  }

  return {
    $schema: oModel.schema || 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
    contentVersion: oModel.contentVersion || '1.0.0.0',
    parameters: oModel.parameters || {},
    triggers: oTriggers,
    actions: serializeActionList(oModel.actions || [])
  };
};

export {
  parseDefinition,
  modelToDefinition,
  flattenNodes,
  humanizeName,
  CONTAINER_TYPES
};
