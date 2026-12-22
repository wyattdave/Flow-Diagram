// Bidirectional bridge between Power Automate FlowModel and Mermaid flowchart TD syntax.
// Stores rich Power Automate metadata inside `%% pa-meta:` comments that Mermaid ignores,
// while gracefully parsing plain hand-written Mermaid flowcharts with zero metadata.

import { parseDefinition, CONTAINER_TYPES } from './definitionParser.js';

const META_PREFIX = '%% pa-meta:';
const FLOW_META_PREFIX = '%% pa-flow:';

const encodeMeta = (oPayload) => {
  const sJson = JSON.stringify(oPayload);
  if (typeof btoa === 'function') {
    const aBytes = new TextEncoder().encode(sJson);
    let sBinary = '';
    aBytes.forEach((iByte) => {
      sBinary += String.fromCharCode(iByte);
    });
    return btoa(sBinary);
  }
  return Buffer.from(sJson, 'utf8').toString('base64');
};

const decodeMeta = (sEncoded) => {
  if (!sEncoded || typeof sEncoded !== 'string') {
    return null;
  }
  const sTrimmed = sEncoded.trim();
  if (sTrimmed.startsWith('{')) {
    return JSON.parse(sTrimmed);
  }
  if (typeof atob === 'function') {
    const sBinary = atob(sTrimmed);
    const aBytes = new Uint8Array(sBinary.length);
    for (let iIndex = 0; iIndex < sBinary.length; iIndex += 1) {
      aBytes[iIndex] = sBinary.charCodeAt(iIndex);
    }
    return JSON.parse(new TextDecoder().decode(aBytes));
  }
  return JSON.parse(Buffer.from(sTrimmed, 'base64').toString('utf8'));
};

const toMermaidId = (sRaw, oUsedIds) => {
  let sClean = String(sRaw || 'node').replace(/[^A-Za-z0-9_]/g, '_');
  if (!/^[A-Za-z_]/.test(sClean)) {
    sClean = `n_${sClean}`;
  }
  if (sClean === 'end' || sClean === 'subgraph' || sClean === 'graph' || sClean === 'flowchart') {
    sClean = `${sClean}_node`;
  }
  let sCandidate = sClean;
  let iSuffix = 1;
  while (oUsedIds.has(sCandidate)) {
    sCandidate = `${sClean}_${iSuffix}`;
    iSuffix += 1;
  }
  oUsedIds.add(sCandidate);
  return sCandidate;
};

const escapeMermaidLabel = (sText) => String(sText || '')
  .replace(/"/g, "'")
  .replace(/[\r\n]+/g, ' ')
  .trim();

const formatNodeShape = (sMermaidId, oNode) => {
  const sLabel = escapeMermaidLabel(oNode.title || oNode.id);
  if (oNode.isTrigger) {
    return `${sMermaidId}(["${sLabel}"])`;
  }
  if (oNode.type === 'If' || oNode.type === 'Switch') {
    return `${sMermaidId}{"${sLabel}"}`;
  }
  if (oNode.type === 'Terminate' || oNode.type === 'Response') {
    return `${sMermaidId}(("${sLabel}"))`;
  }
  return `${sMermaidId}["${sLabel}"]`;
};

const buildNodeMetaPayload = (oNode) => {
  const oMeta = {
    id: oNode.id,
    type: oNode.type,
    isTrigger: Boolean(oNode.isTrigger)
  };
  if (oNode.kind) {
    oMeta.kind = oNode.kind;
  }
  if (oNode.description) {
    oMeta.description = oNode.description;
  }
  if (oNode.connectorLookup) {
    const oCleanLookup = {};
    if (oNode.connectorLookup.apiId) oCleanLookup.apiId = oNode.connectorLookup.apiId;
    if (oNode.connectorLookup.connectionName) oCleanLookup.connectionName = oNode.connectorLookup.connectionName;
    if (oNode.connectorLookup.operationId) oCleanLookup.operationId = oNode.connectorLookup.operationId;
    if (oNode.connectorLookup.connectorName) oCleanLookup.connectorName = oNode.connectorLookup.connectorName;
    if (Object.keys(oCleanLookup).length > 0) {
      oMeta.connectorLookup = oCleanLookup;
    }
  }
  if (oNode.inputs && Object.keys(oNode.inputs).length > 0) {
    oMeta.inputs = oNode.inputs;
  }
  if (oNode.expression) {
    oMeta.expression = oNode.expression;
  }
  if (oNode.foreach) {
    oMeta.foreach = oNode.foreach;
  }
  if (oNode.settings && Object.keys(oNode.settings).length > 0) {
    oMeta.settings = oNode.settings;
  }
  if (oNode.runAfter && oNode.runAfter.length > 0) {
    oMeta.runAfter = oNode.runAfter;
  }
  if (oNode.branchName) {
    oMeta.branchName = oNode.branchName;
  }
  if (oNode.parentId) {
    oMeta.parentId = oNode.parentId;
  }
  return oMeta;
};

const flowToMermaid = (oModel, oOptions = {}) => {
  const bIncludeMetadata = oOptions.includeMetadata !== false;
  const aLines = ['flowchart TD'];
  const oUsedIds = new Set();
  const oNodeIdToMermaidId = new Map();
  const aMetaLines = [];

  if (bIncludeMetadata) {
    const oFlowMeta = {
      name: oModel.name || 'Power Automate Flow',
      description: oModel.description || '',
      contentVersion: oModel.contentVersion || '1.0.0.0',
      connectionReferences: oModel.connectionReferences || {}
    };
    aLines.push(`    ${FLOW_META_PREFIX} ${encodeMeta(oFlowMeta)}`);
  }

  const registerId = (oNode) => {
    const sMid = toMermaidId(oNode.id, oUsedIds);
    oNodeIdToMermaidId.set(oNode.id, sMid);
    return sMid;
  };

  // Pre-register all node IDs so edges can reference them cleanly
  const preRegister = (aList) => {
    (aList || []).forEach((oNode) => {
      registerId(oNode);
      (oNode.branches || []).forEach((oBranch) => preRegister(oBranch.actions));
    });
  };
  if (oModel.trigger) {
    registerId(oModel.trigger);
  }
  preRegister(oModel.actions || []);

  const emitActionList = (aList, sIndent, sEntryParentMid) => {
    const aEntryNodes = (aList || []).filter((oN) => !oN.runAfter || oN.runAfter.length === 0);

    (aList || []).forEach((oNode) => {
      const sMid = oNodeIdToMermaidId.get(oNode.id);
      if (bIncludeMetadata) {
        aMetaLines.push(`    ${META_PREFIX} ${sMid} ${encodeMeta(buildNodeMetaPayload(oNode))}`);
      }

      if (oNode.isContainer && oNode.branches && oNode.branches.length > 0) {
        aLines.push(`${sIndent}${formatNodeShape(sMid, oNode)}`);
        if (oNode.type === 'If' || oNode.type === 'Switch') {
          oNode.branches.forEach((oBranch) => {
            const sSubId = toMermaidId(`${oNode.id}_${oBranch.label}`, oUsedIds);
            const sBranchLabel = escapeMermaidLabel(oBranch.label);
            if (bIncludeMetadata) {
              aMetaLines.push(`    ${META_PREFIX} ${sSubId} ${encodeMeta({
                isBranchSubgraph: true,
                parentId: oNode.id,
                branchLabel: oBranch.label,
                branchKind: oBranch.kind,
                caseKey: oBranch.caseKey,
                caseValue: oBranch.caseValue
              })}`);
            }
            aLines.push(`${sIndent}subgraph ${sSubId}["${sBranchLabel}"]`);
            if (oBranch.actions.length > 0) {
              emitActionList(oBranch.actions, `${sIndent}    `, null);
            } else {
              const sEmptyId = toMermaidId(`${sSubId}_empty`, oUsedIds);
              aLines.push(`${sIndent}    ${sEmptyId}["(No actions)"]`);
              aLines.push(`${sIndent}    style ${sEmptyId} stroke-dasharray: 4 4`);
            }
            aLines.push(`${sIndent}end`);
            const sFirstChild = oBranch.actions.length > 0
              ? oNodeIdToMermaidId.get(oBranch.actions[0].id)
              : sSubId;
            aLines.push(`${sIndent}${sMid} -->|"${sBranchLabel}"| ${sFirstChild}`);
          });
        } else {
          // Scope, Foreach, Until
          const oBody = oNode.branches[0];
          const sSubId = toMermaidId(`${oNode.id}_body`, oUsedIds);
          const sBodyLabel = escapeMermaidLabel(`${oNode.title} (${oNode.type})`);
          if (bIncludeMetadata) {
            aMetaLines.push(`    ${META_PREFIX} ${sSubId} ${encodeMeta({
              isBranchSubgraph: true,
              parentId: oNode.id,
              branchLabel: oBody.label,
              branchKind: oBody.kind
            })}`);
          }
          aLines.push(`${sIndent}subgraph ${sSubId}["${sBodyLabel}"]`);
          if (oBody.actions.length > 0) {
            emitActionList(oBody.actions, `${sIndent}    `, null);
          } else {
            const sEmptyId = toMermaidId(`${sSubId}_empty`, oUsedIds);
            aLines.push(`${sIndent}    ${sEmptyId}["(No actions)"]`);
          }
          aLines.push(`${sIndent}end`);
          if (oBody.actions.length > 0) {
            const sFirstChild = oNodeIdToMermaidId.get(oBody.actions[0].id);
            aLines.push(`${sIndent}${sMid} --> ${sFirstChild}`);
          }
        }
      } else {
        aLines.push(`${sIndent}${formatNodeShape(sMid, oNode)}`);
      }
    });

    // Emit edges within this list
    (aList || []).forEach((oNode) => {
      const sMid = oNodeIdToMermaidId.get(oNode.id);
      if (oNode.runAfter && oNode.runAfter.length > 0) {
        oNode.runAfter.forEach((oDep) => {
          const sFromMid = oNodeIdToMermaidId.get(oDep.actionId);
          if (!sFromMid) {
            return;
          }
          const aStatuses = oDep.statuses || ['Succeeded'];
          const bIsDefaultSuccess = aStatuses.length === 1 && aStatuses[0] === 'Succeeded';
          if (bIsDefaultSuccess) {
            aLines.push(`${sIndent}${sFromMid} --> ${sMid}`);
          } else {
            const sStatusLabel = escapeMermaidLabel(aStatuses.join(', '));
            aLines.push(`${sIndent}${sFromMid} -.->|"${sStatusLabel}"| ${sMid}`);
          }
        });
      }
    });

    if (sEntryParentMid && aEntryNodes.length > 0) {
      aEntryNodes.forEach((oEntry) => {
        const sEntryMid = oNodeIdToMermaidId.get(oEntry.id);
        aLines.push(`${sIndent}${sEntryParentMid} --> ${sEntryMid}`);
      });
    }
  };

  let sTriggerMid = null;
  if (oModel.trigger) {
    sTriggerMid = oNodeIdToMermaidId.get(oModel.trigger.id);
    if (bIncludeMetadata) {
      aMetaLines.push(`    ${META_PREFIX} ${sTriggerMid} ${encodeMeta(buildNodeMetaPayload(oModel.trigger))}`);
    }
    aLines.push(`    ${formatNodeShape(sTriggerMid, oModel.trigger)}`);
  }

  emitActionList(oModel.actions || [], '    ', sTriggerMid);

  if (bIncludeMetadata && aMetaLines.length > 0) {
    aLines.push('');
    aLines.push('    %% Power Automate Metadata (ignored by Mermaid)');
    aMetaLines.forEach((sLine) => aLines.push(sLine));
  }

  return aLines.join('\n');
};

// Infer Power Automate node type & connector when importing plain Mermaid (no pa-meta comments)
const inferNodeFromMermaid = (oParsedNode, bIsFirstNode, bHasMultipleOutEdges) => {
  const sLabel = oParsedNode.label || oParsedNode.id;
  const sLower = sLabel.toLowerCase();

  if (bIsFirstNode || oParsedNode.shape === 'stadium') {
    if (sLower.includes('recurrence') || sLower.includes('schedule') || sLower.includes('every ')) {
      return { type: 'Recurrence', isTrigger: true, lookup: { type: 'Recurrence' } };
    }
    if (sLower.includes('sharepoint') || sLower.includes('item is created') || sLower.includes('file is created')) {
      return { type: 'OpenApiConnection', isTrigger: true, lookup: { apiId: 'shared_sharepointonline', type: 'OpenApiConnection' } };
    }
    if (sLower.includes('email') || sLower.includes('outlook')) {
      return { type: 'OpenApiConnection', isTrigger: true, lookup: { apiId: 'shared_office365', type: 'OpenApiConnection' } };
    }
    if (sLower.includes('teams')) {
      return { type: 'OpenApiConnection', isTrigger: true, lookup: { apiId: 'shared_teams', type: 'OpenApiConnection' } };
    }
    return { type: 'Request', kind: 'Button', isTrigger: true, lookup: { type: 'Request', kind: 'Button' } };
  }

  if (oParsedNode.shape === 'diamond' || sLower.startsWith('condition') || sLower.startsWith('if ')) {
    return {
      type: bHasMultipleOutEdges && oParsedNode.outEdges.length > 2 ? 'Switch' : 'If',
      isTrigger: false,
      lookup: { type: bHasMultipleOutEdges && oParsedNode.outEdges.length > 2 ? 'Switch' : 'If' }
    };
  }
  if (oParsedNode.shape === 'circle' || sLower.includes('terminate') || sLower.includes('stop')) {
    return { type: 'Terminate', isTrigger: false, lookup: { type: 'Terminate' } };
  }
  if (sLower.includes('response') || sLower.includes('respond')) {
    return { type: 'Response', isTrigger: false, lookup: { type: 'Response' } };
  }
  if (sLower.includes('apply to each') || sLower.includes('for each') || sLower.includes('loop')) {
    return { type: 'Foreach', isTrigger: false, lookup: { type: 'Foreach' } };
  }
  if (sLower.includes('do until') || sLower.includes('until')) {
    return { type: 'Until', isTrigger: false, lookup: { type: 'Until' } };
  }
  if (sLower.includes('scope') || sLower.includes('try') || sLower.includes('catch')) {
    return { type: 'Scope', isTrigger: false, lookup: { type: 'Scope' } };
  }
  if (sLower.includes('initialize variable') || sLower.includes('init var')) {
    return { type: 'InitializeVariable', isTrigger: false, lookup: { type: 'InitializeVariable' } };
  }
  if (sLower.includes('set variable') || sLower.includes('set ')) {
    return { type: 'SetVariable', isTrigger: false, lookup: { type: 'SetVariable' } };
  }
  if (sLower.includes('parse json')) {
    return { type: 'ParseJson', isTrigger: false, lookup: { type: 'ParseJson' } };
  }
  if (sLower.includes('delay') || sLower.includes('wait')) {
    return { type: 'Wait', isTrigger: false, lookup: { type: 'Wait' } };
  }
  if (sLower.includes('http') || sLower.includes('webhook') || sLower.includes('api')) {
    return { type: 'Http', isTrigger: false, lookup: { type: 'Http' } };
  }
  if (sLower.includes('sharepoint') || sLower.includes('get items') || sLower.includes('create item')) {
    return { type: 'OpenApiConnection', isTrigger: false, lookup: { apiId: 'shared_sharepointonline', type: 'OpenApiConnection' } };
  }
  if (sLower.includes('email') || sLower.includes('outlook') || sLower.includes('mail')) {
    return { type: 'OpenApiConnection', isTrigger: false, lookup: { apiId: 'shared_office365', type: 'OpenApiConnection' } };
  }
  if (sLower.includes('teams') || sLower.includes('post message') || sLower.includes('chat')) {
    return { type: 'OpenApiConnection', isTrigger: false, lookup: { apiId: 'shared_teams', type: 'OpenApiConnection' } };
  }
  if (sLower.includes('dataverse') || sLower.includes('list rows') || sLower.includes('add a new row')) {
    return { type: 'OpenApiConnection', isTrigger: false, lookup: { apiId: 'shared_commondataserviceforapps', type: 'OpenApiConnection' } };
  }
  if (sLower.includes('excel') || sLower.includes('script')) {
    return { type: 'OpenApiConnection', isTrigger: false, lookup: { apiId: 'shared_excelonlinebusiness', type: 'OpenApiConnection' } };
  }
  if (sLower.includes('approval') || sLower.includes('approve')) {
    return { type: 'OpenApiConnection', isTrigger: false, lookup: { apiId: 'shared_approvals', type: 'OpenApiConnection' } };
  }
  return { type: 'Compose', isTrigger: false, lookup: { type: 'Compose' } };
};

const parseNodeToken = (sToken) => {
  const sTrimmed = String(sToken || '').trim();
  const aPatterns = [
    { shape: 'stadium', regex: /^([A-Za-z_][A-Za-z0-9_]*)\s*\(\["?([^"\]]*)"?\]\)$/ },
    { shape: 'circle', regex: /^([A-Za-z_][A-Za-z0-9_]*)\s*\(\("?([^")]+)"?\)\)$/ },
    { shape: 'diamond', regex: /^([A-Za-z_][A-Za-z0-9_]*)\s*\{"?([^"}]*)"?\}$/ },
    { shape: 'round', regex: /^([A-Za-z_][A-Za-z0-9_]*)\s*\("?([^")]*)"?\)$/ },
    { shape: 'rect', regex: /^([A-Za-z_][A-Za-z0-9_]*)\s*\["?([^"\]]*)"?\]$/ },
    { shape: 'bare', regex: /^([A-Za-z_][A-Za-z0-9_]*)$/ }
  ];
  for (let iIndex = 0; iIndex < aPatterns.length; iIndex += 1) {
    const oPattern = aPatterns[iIndex];
    const aMatch = sTrimmed.match(oPattern.regex);
    if (aMatch) {
      return {
        id: aMatch[1],
        label: aMatch[2] !== undefined ? aMatch[2].trim() : null,
        shape: oPattern.shape
      };
    }
  }
  return null;
};

const parseMermaid = (sMermaidText, oRegistry, oOptions = {}) => {
  if (!sMermaidText || typeof sMermaidText !== 'string') {
    throw new Error('Mermaid source must be a non-empty string.');
  }

  const aRawLines = sMermaidText.split(/\r?\n/);
  let oFlowMeta = {};
  const oNodeMetaByMid = new Map();
  const oNodesByMid = new Map();
  const aNodeOrder = [];
  const aEdges = [];
  const oSubgraphs = new Map();
  const aSubgraphStack = [];

  const ensureNode = (oToken) => {
    if (!oToken || !oToken.id) {
      return null;
    }
    if (oToken.label === '(No actions)') {
      return null;
    }
    let oExisting = oNodesByMid.get(oToken.id);
    if (!oExisting) {
      oExisting = {
        mid: oToken.id,
        id: oToken.id,
        label: oToken.label || oToken.id.replace(/_/g, ' '),
        shape: oToken.shape === 'bare' ? 'rect' : oToken.shape,
        subgraphId: aSubgraphStack.length > 0 ? aSubgraphStack[aSubgraphStack.length - 1] : null,
        inEdges: [],
        outEdges: []
      };
      oNodesByMid.set(oToken.id, oExisting);
      aNodeOrder.push(oToken.id);
      if (oExisting.subgraphId && oSubgraphs.has(oExisting.subgraphId)) {
        oSubgraphs.get(oExisting.subgraphId).nodeMids.push(oToken.id);
      }
    } else {
      if (oToken.label && oToken.shape !== 'bare') {
        oExisting.label = oToken.label;
        oExisting.shape = oToken.shape;
      }
    }
    return oExisting;
  };

  aRawLines.forEach((sRawLine) => {
    const sLine = sRawLine.trim();
    if (!sLine) {
      return;
    }
    if (sLine.startsWith(FLOW_META_PREFIX)) {
      try {
        oFlowMeta = decodeMeta(sLine.slice(FLOW_META_PREFIX.length)) || {};
      } catch (oErr) {
        // Ignore malformed metadata gracefully
      }
      return;
    }
    if (sLine.startsWith(META_PREFIX)) {
      const sRest = sLine.slice(META_PREFIX.length).trim();
      const iSpace = sRest.indexOf(' ');
      if (iSpace > 0) {
        const sMid = sRest.slice(0, iSpace).trim();
        const sEncoded = sRest.slice(iSpace + 1).trim();
        try {
          const oDecoded = decodeMeta(sEncoded);
          if (oDecoded) {
            oNodeMetaByMid.set(sMid, oDecoded);
          }
        } catch (oErr) {
          // Ignore malformed node metadata gracefully
        }
      }
      return;
    }
    if (sLine.startsWith('%%') || sLine.startsWith('style ') || sLine.startsWith('classDef ') || sLine.startsWith('class ')) {
      return;
    }
    if (/^(flowchart|graph)\s+/i.test(sLine)) {
      return;
    }

    const aSubMatch = sLine.match(/^subgraph\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\["?([^"\]]*)"?\]|\s+(.+))?$/);
    if (aSubMatch) {
      const sSubId = aSubMatch[1];
      const sSubLabel = (aSubMatch[2] || aSubMatch[3] || sSubId).trim();
      oSubgraphs.set(sSubId, {
        id: sSubId,
        label: sSubLabel,
        parentSubgraphId: aSubgraphStack.length > 0 ? aSubgraphStack[aSubgraphStack.length - 1] : null,
        nodeMids: []
      });
      aSubgraphStack.push(sSubId);
      return;
    }

    if (sLine === 'end') {
      aSubgraphStack.pop();
      return;
    }

    // Parse edge lines: A -->|label| B, A -.->|label| B, A -- label --> B, A --> B
    const aEdgeMatch = sLine.match(/^(.+?)\s*(-->|-\.->|==>|--\s+([^->]+?)\s+-->)\s*(?:\|"?([^"|]*)"?\|\s*)?(.+)$/);
    if (aEdgeMatch) {
      const sLeft = aEdgeMatch[1].trim();
      const sArrow = aEdgeMatch[2].trim();
      const sInlineLabel = (aEdgeMatch[3] || aEdgeMatch[4] || '').trim();
      const sRight = aEdgeMatch[5].trim();
      const oFromToken = parseNodeToken(sLeft);
      const oToToken = parseNodeToken(sRight);
      if (oFromToken && oToToken) {
        const oFromNode = oSubgraphs.has(oFromToken.id) ? null : ensureNode(oFromToken);
        const oToNode = oSubgraphs.has(oToToken.id) ? null : ensureNode(oToToken);
        const oEdge = {
          from: oFromToken.id,
          to: oToToken.id,
          label: sInlineLabel,
          isDotted: sArrow.includes('-.->')
        };
        aEdges.push(oEdge);
        if (oFromNode) {
          oFromNode.outEdges.push(oEdge);
        }
        if (oToNode) {
          oToNode.inEdges.push(oEdge);
        }
      }
      return;
    }

    // Standalone node declaration
    const oSingleToken = parseNodeToken(sLine);
    if (oSingleToken && !oSubgraphs.has(oSingleToken.id)) {
      ensureNode(oSingleToken);
    }
  });

  if (aNodeOrder.length === 0) {
    throw new Error('No flowchart nodes found in Mermaid code.');
  }

  // Filter out empty placeholder nodes if any snuck in
  const aValidMids = aNodeOrder.filter((sMid) => {
    const oNode = oNodesByMid.get(sMid);
    return oNode && oNode.label !== '(No actions)';
  });

  // Determine trigger: prefer pa-meta isTrigger, otherwise first node with 0 incoming edges
  let sTriggerMid = aValidMids.find((sMid) => {
    const oMeta = oNodeMetaByMid.get(sMid);
    return oMeta && oMeta.isTrigger;
  });
  if (!sTriggerMid) {
    sTriggerMid = aValidMids.find((sMid) => oNodesByMid.get(sMid).inEdges.length === 0) || aValidMids[0];
  }

  const bHasRichMetadata = oNodeMetaByMid.size > 0;

  // Build definition.json structure from parsed graph so parseDefinition produces a 100% consistent FlowModel
  const buildRawNode = (sMid, bIsTrigger) => {
    const oGraphNode = oNodesByMid.get(sMid);
    const oMeta = oNodeMetaByMid.get(sMid);

    if (oMeta && !oMeta.isBranchSubgraph) {
      const oRaw = {
        type: oMeta.type || (bIsTrigger ? 'Request' : 'Compose')
      };
      if (oMeta.kind) oRaw.kind = oMeta.kind;
      if (oMeta.description) oRaw.description = oMeta.description;
      if (oMeta.expression) oRaw.expression = oMeta.expression;
      if (oMeta.foreach) oRaw.foreach = oMeta.foreach;
      if (oMeta.settings) {
        Object.keys(oMeta.settings).forEach((sKey) => {
          if (sKey !== 'retryPolicy') {
            oRaw[sKey] = oMeta.settings[sKey];
          }
        });
      }
      if (oMeta.connectorLookup) {
        oRaw.inputs = {
          host: { ...oMeta.connectorLookup },
          ...(oMeta.inputs ? { parameters: oMeta.inputs } : {})
        };
      } else if (oMeta.inputs) {
        oRaw.inputs = oMeta.inputs;
      }
      if (!bIsTrigger) {
        const oRunAfter = {};
        (oMeta.runAfter || []).forEach((oDep) => {
          oRunAfter[oDep.actionId] = oDep.statuses || ['Succeeded'];
        });
        oRaw.runAfter = oRunAfter;
      }
      return {
        sActionId: oMeta.id || oGraphNode.id,
        oRaw,
        oMeta
      };
    }

    // Plain Mermaid fallback (no metadata)
    const oInferred = inferNodeFromMermaid(oGraphNode, bIsTrigger, oGraphNode.outEdges.length > 1);
    const sSafeId = (oGraphNode.label || oGraphNode.id).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || oGraphNode.id;
    const oRaw = {
      type: oInferred.type
    };
    if (oInferred.kind) {
      oRaw.kind = oInferred.kind;
    }
    if (oInferred.lookup && oInferred.lookup.apiId) {
      oRaw.inputs = {
        host: {
          apiId: `/providers/Microsoft.PowerApps/apis/${oInferred.lookup.apiId}`,
          connectionName: oInferred.lookup.apiId,
          operationId: sSafeId
        }
      };
    }
    if (!bIsTrigger) {
      oRaw.runAfter = {};
    }
    return {
      sActionId: sSafeId,
      oRaw,
      oMeta: null
    };
  };

  // Assemble hierarchical definition
  const oTriggerBuilt = buildRawNode(sTriggerMid, true);
  const oDefinition = {
    $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
    contentVersion: oFlowMeta.contentVersion || '1.0.0.0',
    parameters: {},
    triggers: {
      [oTriggerBuilt.sActionId]: oTriggerBuilt.oRaw
    },
    actions: {}
  };

  const oMidToActionId = new Map();
  oMidToActionId.set(sTriggerMid, oTriggerBuilt.sActionId);

  const oBuiltByMid = new Map();
  aValidMids.forEach((sMid) => {
    if (sMid === sTriggerMid) {
      return;
    }
    const oBuilt = buildRawNode(sMid, false);
    oBuiltByMid.set(sMid, oBuilt);
    oMidToActionId.set(sMid, oBuilt.sActionId);
  });

  if (bHasRichMetadata) {
    // Reconstruct exact container nesting using metadata parentId & branchName
    const oActionIdToBuilt = new Map();
    oBuiltByMid.forEach((oBuilt) => {
      oActionIdToBuilt.set(oBuilt.sActionId, oBuilt);
    });

    // Ensure container structures exist
    oBuiltByMid.forEach((oBuilt) => {
      const sType = oBuilt.oRaw.type;
      if (sType === 'If') {
        oBuilt.oRaw.actions = {};
        oBuilt.oRaw.else = { actions: {} };
      } else if (sType === 'Switch') {
        oBuilt.oRaw.cases = {};
        oBuilt.oRaw.default = { actions: {} };
      } else if (sType === 'Foreach' || sType === 'Until' || sType === 'Scope') {
        oBuilt.oRaw.actions = {};
      }
    });

    // Register Switch case metadata from branch subgraphs
    oNodeMetaByMid.forEach((oSubMeta) => {
      if (oSubMeta && oSubMeta.isBranchSubgraph && oSubMeta.parentId) {
        const oParentBuilt = oActionIdToBuilt.get(oSubMeta.parentId);
        if (oParentBuilt && oParentBuilt.oRaw.type === 'Switch' && oSubMeta.branchKind === 'case') {
          const sKey = oSubMeta.caseKey || oSubMeta.branchLabel;
          if (!oParentBuilt.oRaw.cases[sKey]) {
            oParentBuilt.oRaw.cases[sKey] = {
              case: oSubMeta.caseValue !== undefined ? oSubMeta.caseValue : sKey,
              actions: {}
            };
          }
        }
      }
    });

    // Place each action inside its parent container or root
    oBuiltByMid.forEach((oBuilt) => {
      const oMeta = oBuilt.oMeta;
      const sParentId = oMeta && oMeta.parentId ? oMeta.parentId : null;
      const sBranchName = oMeta && oMeta.branchName ? oMeta.branchName : null;

      if (sParentId && oActionIdToBuilt.has(sParentId)) {
        const oParent = oActionIdToBuilt.get(sParentId);
        const sPType = oParent.oRaw.type;
        if (sPType === 'If') {
          if (sBranchName === 'False' || sBranchName === 'No') {
            oParent.oRaw.else.actions[oBuilt.sActionId] = oBuilt.oRaw;
          } else {
            oParent.oRaw.actions[oBuilt.sActionId] = oBuilt.oRaw;
          }
        } else if (sPType === 'Switch') {
          if (sBranchName === 'Default') {
            oParent.oRaw.default.actions[oBuilt.sActionId] = oBuilt.oRaw;
          } else {
            const sCaseKey = sBranchName || 'Case';
            if (!oParent.oRaw.cases[sCaseKey]) {
              oParent.oRaw.cases[sCaseKey] = { case: sCaseKey, actions: {} };
            }
            oParent.oRaw.cases[sCaseKey].actions[oBuilt.sActionId] = oBuilt.oRaw;
          }
        } else if (CONTAINER_TYPES.has(sPType)) {
          oParent.oRaw.actions[oBuilt.sActionId] = oBuilt.oRaw;
        } else {
          oDefinition.actions[oBuilt.sActionId] = oBuilt.oRaw;
        }
      } else {
        oDefinition.actions[oBuilt.sActionId] = oBuilt.oRaw;
      }
    });
  } else {
    // Plain Mermaid mode: infer If/Switch branches from diamond outgoing edges & subgraphs
    const oPlacedInBranch = new Set();

    // Handle diamond conditions first
    aValidMids.forEach((sMid) => {
      if (sMid === sTriggerMid) return;
      const oBuilt = oBuiltByMid.get(sMid);
      const oGraphNode = oNodesByMid.get(sMid);
      if (oBuilt.oRaw.type === 'If') {
        oBuilt.oRaw.actions = {};
        oBuilt.oRaw.else = { actions: {} };
        oGraphNode.outEdges.forEach((oEdge, iEdgeIdx) => {
          if (!oBuiltByMid.has(oEdge.to)) return;
          const sEdgeLabel = (oEdge.label || '').toLowerCase();
          const bIsFalse = sEdgeLabel === 'no' || sEdgeLabel === 'false' || sEdgeLabel === 'else' || (!sEdgeLabel && iEdgeIdx === 1);
          const oChild = oBuiltByMid.get(oEdge.to);
          oChild.oRaw.runAfter = {};
          if (bIsFalse) {
            oBuilt.oRaw.else.actions[oChild.sActionId] = oChild.oRaw;
          } else {
            oBuilt.oRaw.actions[oChild.sActionId] = oChild.oRaw;
          }
          oPlacedInBranch.add(oEdge.to);
        });
      } else if (oBuilt.oRaw.type === 'Switch') {
        oBuilt.oRaw.cases = {};
        oBuilt.oRaw.default = { actions: {} };
        oGraphNode.outEdges.forEach((oEdge, iEdgeIdx) => {
          if (!oBuiltByMid.has(oEdge.to)) return;
          const sLabel = oEdge.label || `Case_${iEdgeIdx + 1}`;
          const oChild = oBuiltByMid.get(oEdge.to);
          oChild.oRaw.runAfter = {};
          if (sLabel.toLowerCase() === 'default') {
            oBuilt.oRaw.default.actions[oChild.sActionId] = oChild.oRaw;
          } else {
            const sCaseKey = sLabel.replace(/[^A-Za-z0-9]+/g, '_');
            oBuilt.oRaw.cases[sCaseKey] = {
              case: sLabel,
              actions: { [oChild.sActionId]: oChild.oRaw }
            };
          }
          oPlacedInBranch.add(oEdge.to);
        });
      } else if (oBuilt.oRaw.type === 'Foreach' || oBuilt.oRaw.type === 'Until' || oBuilt.oRaw.type === 'Scope') {
        oBuilt.oRaw.actions = {};
      }
    });

    // Wire runAfter for remaining root actions
    aValidMids.forEach((sMid) => {
      if (sMid === sTriggerMid || oPlacedInBranch.has(sMid)) {
        return;
      }
      const oBuilt = oBuiltByMid.get(sMid);
      const oGraphNode = oNodesByMid.get(sMid);
      oGraphNode.inEdges.forEach((oEdge) => {
        if (oEdge.from === sTriggerMid) {
          return;
        }
        if (oPlacedInBranch.has(oEdge.from)) {
          // Connect after the parent condition if a branch merges back
          const oParentCond = aValidMids.find((sCandidate) => {
            const oCandNode = oNodesByMid.get(sCandidate);
            return oCandNode && oCandNode.outEdges.some((oE) => oE.to === oEdge.from) && (oBuiltByMid.get(sCandidate)?.oRaw.type === 'If' || oBuiltByMid.get(sCandidate)?.oRaw.type === 'Switch');
          });
          if (oParentCond && oMidToActionId.has(oParentCond)) {
            oBuilt.oRaw.runAfter[oMidToActionId.get(oParentCond)] = ['Succeeded'];
          }
          return;
        }
        const sParentActionId = oMidToActionId.get(oEdge.from);
        if (sParentActionId) {
          const aStatuses = oEdge.isDotted && oEdge.label
            ? oEdge.label.split(',').map((sPart) => sPart.trim()).filter(Boolean)
            : ['Succeeded'];
          oBuilt.oRaw.runAfter[sParentActionId] = aStatuses.length > 0 ? aStatuses : ['Succeeded'];
        }
      });
      oDefinition.actions[oBuilt.sActionId] = oBuilt.oRaw;
    });
  }

  const oWrapped = {
    properties: {
      displayName: oOptions.name || oFlowMeta.name || 'Imported Mermaid Flow',
      description: oFlowMeta.description || (bHasRichMetadata ? 'Imported from Mermaid with Power Automate metadata' : 'Imported from plain Mermaid diagram (metadata inferred)'),
      connectionReferences: oFlowMeta.connectionReferences || {},
      definition: oDefinition
    }
  };

  const oModel = parseDefinition(oWrapped, oRegistry, oOptions);
  oModel.sourceFormat = bHasRichMetadata ? 'mermaid-with-meta' : 'mermaid-plain';
  return oModel;
};

export {
  flowToMermaid,
  parseMermaid,
  encodeMeta,
  decodeMeta
};
