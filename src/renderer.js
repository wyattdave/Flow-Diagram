// Interactive DOM renderer for Power Automate FlowModel
// Supports:
//  - mode: 'v3' (Power Automate v3 Modern Designer with LEFT read-only side panel,
//                left-accent white cards, coloured container headers, run-after status dots)
//  - mode: 'agent' (Agent Flows / Copilot Studio inline expandable white cards,
//                   clean parameter forms, coloured branch pills, run-after dots)
//  - Floating bottom-left Canvas Dock: Expand/Collapse all containers, Zoom In,
//    Zoom Out, Fit to Screen, Toggle Interactive Mini Map.

import { flattenNodes } from './definitionParser.js';
import { FALLBACK_ICON_SVG, CUSTOM_CONNECTOR_SVG } from './connectorRegistry.js';

const RUN_AFTER_STATUS_ORDER = ['Succeeded', 'TimedOut', 'Skipped', 'Failed'];

const OPERATOR_LABELS = {
  equals: 'is equal to',
  not: 'is not',
  greater: 'is greater than',
  greaterOrEquals: 'is greater than or equal to',
  less: 'is less than',
  lessOrEquals: 'is less than or equal to',
  contains: 'contains',
  startsWith: 'starts with',
  endsWith: 'ends with'
};

const createElement = (sTag, oProps = {}, aChildren = []) => {
  const eNode = document.createElement(sTag);
  Object.keys(oProps).forEach((sKey) => {
    const vVal = oProps[sKey];
    if (vVal === undefined || vVal === null) {
      return;
    }
    if (sKey === 'className') {
      eNode.className = vVal;
    } else if (sKey === 'textContent') {
      eNode.textContent = vVal;
    } else if (sKey === 'innerHTML') {
      eNode.innerHTML = vVal;
    } else if (sKey === 'dataset') {
      Object.keys(vVal).forEach((sDataKey) => {
        if (vVal[sDataKey] !== undefined && vVal[sDataKey] !== null) {
          eNode.dataset[sDataKey] = String(vVal[sDataKey]);
        }
      });
    } else if (sKey === 'style' && typeof vVal === 'object') {
      Object.keys(vVal).forEach((sProp) => {
        eNode.style.setProperty(sProp, vVal[sProp]);
      });
    } else if (sKey.startsWith('on') && typeof vVal === 'function') {
      eNode.addEventListener(sKey.slice(2).toLowerCase(), vVal);
    } else {
      eNode.setAttribute(sKey, String(vVal));
    }
  });
  aChildren.forEach((vChild) => {
    if (vChild === null || vChild === undefined || vChild === false) {
      return;
    }
    if (typeof vChild === 'string' || typeof vChild === 'number') {
      eNode.appendChild(document.createTextNode(String(vChild)));
    } else {
      eNode.appendChild(vChild);
    }
  });
  return eNode;
};

// Balanced-parenthesis & quote-aware tokenizer for Power Automate expressions so
// expressions with nested parens like @parameters('Fusion-Site (so_FusionSite)') stay intact.
const tokenizeExpressions = (sText) => {
  const aTokens = [];
  let iIndex = 0;
  let sBuffer = '';

  const flushBuffer = () => {
    if (sBuffer) {
      aTokens.push({ isExpr: false, text: sBuffer });
      sBuffer = '';
    }
  };

  while (iIndex < sText.length) {
    if (sText[iIndex] === '@' && iIndex + 1 < sText.length) {
      // Case 1: @{...}
      if (sText[iIndex + 1] === '{') {
        let iCursor = iIndex + 2;
        let iBraces = 1;
        let bInQuote = false;
        while (iCursor < sText.length && iBraces > 0) {
          const sCh = sText[iCursor];
          if (sCh === '\'' && sText[iCursor - 1] !== '\\') {
            bInQuote = !bInQuote;
          } else if (!bInQuote) {
            if (sCh === '{') iBraces += 1;
            else if (sCh === '}') iBraces -= 1;
          }
          iCursor += 1;
        }
        if (iBraces === 0) {
          flushBuffer();
          aTokens.push({ isExpr: true, text: sText.slice(iIndex, iCursor) });
          iIndex = iCursor;
          continue;
        }
      }

      // Case 2: @functionName(...) with optional ?['prop'] chains
      const aFuncStart = sText.slice(iIndex).match(/^@[A-Za-z_][A-Za-z0-9_]*\(/);
      if (aFuncStart) {
        let iCursor = iIndex + aFuncStart[0].length;
        let iDepth = 1;
        let bInQuote = false;
        while (iCursor < sText.length && iDepth > 0) {
          const sCh = sText[iCursor];
          if (sCh === '\'') {
            // Power Automate escapes single quotes inside strings by doubling ''
            if (bInQuote && sText[iCursor + 1] === '\'') {
              iCursor += 2;
              continue;
            }
            bInQuote = !bInQuote;
          } else if (!bInQuote) {
            if (sCh === '(') iDepth += 1;
            else if (sCh === ')') iDepth -= 1;
          }
          iCursor += 1;
        }
        if (iDepth === 0) {
          // Consume trailing property accessors like ?['body/value'] or ['ID']
          while (iCursor < sText.length) {
            const aChain = sText.slice(iCursor).match(/^\??\[(?:'[^']*'|"[^"]*"|\d+)\]/);
            if (!aChain) {
              break;
            }
            iCursor += aChain[0].length;
          }
          flushBuffer();
          aTokens.push({ isExpr: true, text: sText.slice(iIndex, iCursor) });
          iIndex = iCursor;
          continue;
        }
      }
    }

    sBuffer += sText[iIndex];
    iIndex += 1;
  }

  flushBuffer();
  return aTokens;
};

const renderValueWithExpressions = (vValue) => {
  const eWrap = createElement('div', { className: 'fd-field-value' });
  if (vValue === null || vValue === undefined || vValue === '') {
    eWrap.textContent = '—';
    return eWrap;
  }
  if (typeof vValue === 'object') {
    return createElement('pre', {
      className: 'fd-code-block',
      textContent: JSON.stringify(vValue, null, 2)
    });
  }
  const sText = String(vValue);
  const aTokens = tokenizeExpressions(sText);
  if (aTokens.length === 1 && !aTokens[0].isExpr) {
    eWrap.textContent = sText;
    return eWrap;
  }
  aTokens.forEach((oToken) => {
    if (oToken.isExpr) {
      const sInner = oToken.text.startsWith('@{') && oToken.text.endsWith('}')
        ? oToken.text.slice(2, -1)
        : oToken.text.replace(/^@/, '');
      eWrap.appendChild(createElement('span', { className: 'fd-expr-chip', title: oToken.text }, [
        createElement('span', { className: 'fd-expr-fx', textContent: 'fx' }),
        sInner
      ]));
    } else {
      eWrap.appendChild(document.createTextNode(oToken.text));
    }
  });
  return eWrap;
};

const renderField = (sLabel, vValue) => createElement('div', { className: 'fd-field' }, [
  createElement('div', { className: 'fd-field-label', textContent: sLabel }),
  renderValueWithExpressions(vValue)
]);

const renderConditionRow = (oExpr) => {
  const aKeys = Object.keys(oExpr || {});
  if (aKeys.length !== 1) {
    return renderField('Condition expression', oExpr);
  }
  const sKey = aKeys[0];
  const vBody = oExpr[sKey];

  // Compound And / Or group
  if ((sKey === 'and' || sKey === 'or') && Array.isArray(vBody)) {
    const aRows = vBody.map((oChild) => renderConditionRow(oChild));
    return createElement('div', { className: 'fd-cond-group' }, [
      createElement('div', { className: 'fd-cond-combinator', textContent: sKey === 'and' ? 'And' : 'Or' }),
      ...aRows
    ]);
  }

  // Binary comparison row (Choose a value | is equal to | Choose a value)
  if (Array.isArray(vBody) && vBody.length === 2 && typeof vBody[0] !== 'object' && typeof vBody[1] !== 'object') {
    const sOpLabel = OPERATOR_LABELS[sKey] || sKey;
    return createElement('div', { className: 'fd-cond-row' }, [
      renderValueWithExpressions(vBody[0]),
      createElement('div', { className: 'fd-cond-op', textContent: sOpLabel }),
      renderValueWithExpressions(vBody[1])
    ]);
  }

  return renderField('Condition expression', oExpr);
};

const renderExpressionBlock = (oNode) => {
  const oExpr = oNode.expression;
  if (!oExpr) {
    return null;
  }
  if (oNode.type === 'Switch') {
    return renderField('On', oExpr);
  }
  if (oNode.type === 'Until') {
    return createElement('div', { className: 'fd-field' }, [
      createElement('div', { className: 'fd-field-label', textContent: 'Loop until' }),
      typeof oExpr === 'object' ? renderConditionRow(oExpr) : renderValueWithExpressions(oExpr)
    ]);
  }
  return createElement('div', { className: 'fd-field' }, [
    createElement('div', { className: 'fd-field-label', textContent: 'Condition expression' }),
    typeof oExpr === 'object' ? renderConditionRow(oExpr) : renderValueWithExpressions(oExpr)
  ]);
};

const buildNodeParameterElements = (oNode) => {
  const aEls = [];

  if (oNode.type === 'Scope') {
    aEls.push(createElement('div', {
      className: 'fd-info-callout',
      textContent: 'No additional information is needed for this step. You will be able to use the outputs in subsequent steps.'
    }));
    if (oNode.description) {
      aEls.push(renderField('Notes', oNode.description));
    }
    return aEls;
  }

  if (oNode.description) {
    aEls.push(renderField('Notes', oNode.description));
  }
  if (oNode.expression) {
    aEls.push(renderExpressionBlock(oNode));
  }
  if (oNode.foreach) {
    aEls.push(renderField('Select an output from previous steps', oNode.foreach));
  }
  if (oNode.type === 'Until' && oNode.settings && oNode.settings.limit) {
    if (oNode.settings.limit.count !== undefined) {
      aEls.push(renderField('Count', oNode.settings.limit.count));
    }
    if (oNode.settings.limit.timeout !== undefined) {
      aEls.push(renderField('Timeout', oNode.settings.limit.timeout));
    }
  }

  const oInputs = oNode.inputs || {};
  const aInputKeys = Object.keys(oInputs);
  if (aInputKeys.length > 0) {
    aInputKeys.forEach((sKey) => {
      const sNiceLabel = sKey.replace(/([A-Z])/g, ' $1').replace(/[_-]+/g, ' ').trim();
      const sCapLabel = sNiceLabel.charAt(0).toUpperCase() + sNiceLabel.slice(1);
      aEls.push(renderField(sCapLabel, oInputs[sKey]));
    });
  } else if (oNode.settings && oNode.settings.recurrence) {
    const oRec = oNode.settings.recurrence;
    if (oRec.interval !== undefined) aEls.push(renderField('Interval', oRec.interval));
    if (oRec.frequency !== undefined) aEls.push(renderField('Frequency', oRec.frequency));
    if (oRec.timeZone !== undefined) aEls.push(renderField('Time zone', oRec.timeZone));
  } else if (!oNode.expression && !oNode.foreach) {
    aEls.push(createElement('div', {
      className: 'fd-info-callout',
      textContent: 'No input parameters configured for this step.'
    }));
  }

  return aEls;
};

const buildNodeSettingsElements = (oNode) => {
  const aEls = [];

  if (!oNode.isTrigger) {
    const sRunAfterText = (oNode.runAfter && oNode.runAfter.length > 0)
      ? oNode.runAfter.map((oDep) => `${oDep.actionId.replace(/_/g, ' ')}: ${oDep.statuses.join(', ')}`).join('\n')
      : 'Runs immediately after parent / trigger';
    aEls.push(renderField('Run after', sRunAfterText));
  }

  const oSettings = oNode.settings || {};
  const aSettingKeys = Object.keys(oSettings);
  if (aSettingKeys.length > 0) {
    aSettingKeys.forEach((sKey) => {
      const sNice = sKey.replace(/([A-Z])/g, ' $1').trim();
      aEls.push(renderField(sNice.charAt(0).toUpperCase() + sNice.slice(1), oSettings[sKey]));
    });
  } else {
    aEls.push(createElement('div', {
      className: 'fd-info-callout',
      textContent: 'Using default runtime settings.'
    }));
  }

  return aEls;
};

const buildNodeAboutElements = (oNode) => {
  const aEls = [
    renderField('Connector', oNode.connector.displayName || oNode.type),
    renderField('Tier', oNode.connector.tier || 'Standard'),
    renderField('Action type', oNode.kind ? `${oNode.type} (${oNode.kind})` : oNode.type)
  ];
  if (oNode.operationId) {
    aEls.push(renderField('Operation ID', oNode.operationId));
  }
  if (oNode.connector && oNode.connector.description) {
    aEls.push(renderField('Description', oNode.connector.description));
  }
  return aEls;
};

// Group sibling actions into sequential layers & parallel forks based on runAfter
const groupActionsIntoLayers = (aActions) => {
  if (!aActions || aActions.length === 0) {
    return [];
  }
  const oIdSet = new Set(aActions.map((oN) => oN.id));
  const oDepthById = new Map();

  const computeDepth = (oNode, oVisiting = new Set()) => {
    if (oDepthById.has(oNode.id)) {
      return oDepthById.get(oNode.id);
    }
    if (oVisiting.has(oNode.id)) {
      return 0;
    }
    oVisiting.add(oNode.id);
    const aLocalDeps = (oNode.runAfter || []).filter((oDep) => oIdSet.has(oDep.actionId));
    let iDepth = 0;
    aLocalDeps.forEach((oDep) => {
      const oParent = aActions.find((oCandidate) => oCandidate.id === oDep.actionId);
      if (oParent) {
        iDepth = Math.max(iDepth, computeDepth(oParent, oVisiting) + 1);
      }
    });
    oDepthById.set(oNode.id, iDepth);
    return iDepth;
  };

  aActions.forEach((oNode) => computeDepth(oNode));

  const oLayersMap = new Map();
  aActions.forEach((oNode) => {
    const iDepth = oDepthById.get(oNode.id) || 0;
    if (!oLayersMap.has(iDepth)) {
      oLayersMap.set(iDepth, []);
    }
    oLayersMap.get(iDepth).push(oNode);
  });

  return Array.from(oLayersMap.keys())
    .sort((iA, iB) => iA - iB)
    .map((iDepth) => oLayersMap.get(iDepth));
};

const getRunAfterStatusSet = (oNode) => {
  const oStatuses = new Set();
  if (!oNode || !oNode.runAfter) {
    return oStatuses;
  }
  oNode.runAfter.forEach((oDep) => {
    (oDep.statuses || []).forEach((sSt) => oStatuses.add(sSt));
  });
  return oStatuses;
};

const hasNonSuccessRunAfter = (oNode) => {
  const oSet = getRunAfterStatusSet(oNode);
  if (oSet.size === 0) {
    return false;
  }
  let bNonDefault = false;
  oSet.forEach((sSt) => {
    if (sSt.toLowerCase() !== 'succeeded') {
      bNonDefault = true;
    }
  });
  return bNonDefault;
};

// Render authentic 4-dot run-after indicator (Green=Succeeded, Orange=TimedOut, Grey=Skipped, Red=Failed)
const renderRunAfterDots = (oNode) => {
  if (!hasNonSuccessRunAfter(oNode)) {
    return null;
  }
  const oActive = getRunAfterStatusSet(oNode);
  const aLower = new Set(Array.from(oActive).map((sS) => sS.toLowerCase()));
  const sTooltip = `Run after: ${Array.from(oActive).join(', ')}`;

  return createElement('div', {
    className: 'fd-runafter-dots',
    title: sTooltip,
    'aria-label': sTooltip
  }, RUN_AFTER_STATUS_ORDER.map((sStatus) => (
    createElement('span', {
      className: 'fd-runafter-dot',
      dataset: {
        status: sStatus,
        active: String(aLower.has(sStatus.toLowerCase()))
      }
    })
  )));
};

// Crisp SVG icons for the floating bottom-left command dock (matching Image 6)
const DOCK_ICONS = {
  expandAll: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h12"/><path d="M10 3v4.5M7.5 5.5L10 3l2.5 2.5"/><path d="M10 17v-4.5M7.5 14.5L10 17l2.5-2.5"/></svg>',
  collapseAll: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h12"/><path d="M10 7.5V3M7.5 5l2.5 2.5L12.5 5"/><path d="M10 12.5V17M7.5 15l2.5-2.5 2.5 2.5"/></svg>',
  zoomIn: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M10 4.5v11M4.5 10h11"/></svg>',
  zoomOut: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4.5 10h11"/></svg>',
  fitScreen: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="7" width="6" height="6" rx="1.2"/><path d="M10 2.5L8 4.5M10 2.5l2 2M10 17.5l-2-2M10 17.5l2-2M2.5 10l2-2M2.5 10l2 2M17.5 10l-2-2M17.5 10l-2 2"/></svg>',
  minimap: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5l5-1.8 5 1.8 5-1.8v12.8l-5 1.8-5-1.8-5 1.8V4.5z"/><path d="M7.5 2.7v12.8M12.5 4.5v12.8"/></svg>'
};

const createDiagramRenderer = (eContainer, oInitialOptions = {}) => {
  if (!eContainer) {
    throw new Error('FlowDiagram requires a valid DOM container element.');
  }

  const oState = {
    model: null,
    mode: oInitialOptions.mode === 'agent' ? 'agent' : 'v3',
    theme: oInitialOptions.theme === 'dark' ? 'dark' : 'light',
    palette: oInitialOptions.palette || 'powerautomate',
    selectedNodeId: null,
    activePanelTab: 'parameters',
    expandedInlineIds: new Set(),
    collapsedContainers: new Set(),
    zoom: 1,
    showMinimap: false,
    showFrame: oInitialOptions.showFrame !== false,
    showToolbar: oInitialOptions.showFrame === false ? false : oInitialOptions.showToolbar !== false,
    showSidePanel: oInitialOptions.showSidePanel !== false && oInitialOptions.disablePopup !== true,
    onNodeSelect: typeof oInitialOptions.onNodeSelect === 'function' ? oInitialOptions.onNodeSelect : null,
    onNodeClick: typeof oInitialOptions.onNodeClick === 'function' ? oInitialOptions.onNodeClick : null,
    onModeChange: typeof oInitialOptions.onModeChange === 'function' ? oInitialOptions.onModeChange : null
  };

  let oNodeIndex = new Map();
  let aContainerIds = [];
  let eCanvasScrollRef = null;
  let eCanvasInnerRef = null;
  let eMinimapStageRef = null;
  let eMinimapViewportRef = null;

  const indexNodes = (oModel) => {
    oNodeIndex = new Map();
    aContainerIds = [];
    if (!oModel) {
      return;
    }
    flattenNodes(oModel).forEach((oNode) => {
      oNodeIndex.set(oNode.id, oNode);
      if (oNode.isContainer) {
        aContainerIds.push(oNode.id);
      }
    });
  };

  const expandAncestorContainers = (sNodeId) => {
    let oCurrent = oNodeIndex.get(sNodeId);
    while (oCurrent && oCurrent.parentId) {
      oState.collapsedContainers.delete(oCurrent.parentId);
      oCurrent = oNodeIndex.get(oCurrent.parentId);
    }
  };

  const emitNodeSelectEvent = (oSelectedNode, oClickedNode) => {
    if (oState.onNodeSelect) {
      oState.onNodeSelect(oSelectedNode);
    }
    if (oState.onNodeClick && oClickedNode) {
      oState.onNodeClick(oClickedNode, {
        selected: Boolean(oSelectedNode),
        mode: oState.mode,
        showSidePanel: oState.showSidePanel
      });
    }
    if (eContainer && typeof eContainer.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      eContainer.dispatchEvent(new CustomEvent('flowdiagram:nodeselect', {
        bubbles: true,
        detail: {
          node: oSelectedNode,
          clickedNode: oClickedNode || oSelectedNode,
          selected: Boolean(oSelectedNode),
          mode: oState.mode,
          showSidePanel: oState.showSidePanel
        }
      }));
    }
  };

  const handleNodeClick = (oNode) => {
    if (oState.mode === 'agent') {
      if (oNode.isContainer) {
        if (oState.collapsedContainers.has(oNode.id)) {
          oState.collapsedContainers.delete(oNode.id);
          if (oState.showSidePanel) {
            oState.expandedInlineIds.add(oNode.id);
          }
        } else {
          oState.collapsedContainers.add(oNode.id);
          oState.expandedInlineIds.delete(oNode.id);
        }
      } else if (oState.showSidePanel) {
        if (oState.expandedInlineIds.has(oNode.id)) {
          oState.expandedInlineIds.delete(oNode.id);
        } else {
          oState.expandedInlineIds.add(oNode.id);
        }
      }
      oState.selectedNodeId = oNode.id;
    } else {
      if (oState.selectedNodeId === oNode.id) {
        oState.selectedNodeId = null;
      } else {
        oState.selectedNodeId = oNode.id;
        oState.activePanelTab = 'parameters';
      }
    }
    emitNodeSelectEvent(oState.selectedNodeId ? oNode : null, oNode);
    render();
  };

  const toggleContainerCollapse = (sNodeId) => {
    if (oState.collapsedContainers.has(sNodeId)) {
      oState.collapsedContainers.delete(sNodeId);
    } else {
      oState.collapsedContainers.add(sNodeId);
      if (oState.mode === 'agent') {
        oState.expandedInlineIds.delete(sNodeId);
      }
    }
    render();
  };

  const toggleExpandAllContainers = () => {
    const bAnyCollapsed = oState.collapsedContainers.size > 0;
    if (bAnyCollapsed) {
      oState.collapsedContainers.clear();
    } else if (aContainerIds.length > 0) {
      aContainerIds.forEach((sId) => {
        oState.collapsedContainers.add(sId);
        if (oState.mode === 'agent') {
          oState.expandedInlineIds.delete(sId);
        }
      });
    }
    render();
  };

  const fitDiagramToScreen = () => {
    if (!eCanvasScrollRef || !eCanvasInnerRef) {
      setZoom(1);
      return;
    }
    const iAvailW = Math.max(200, eCanvasScrollRef.clientWidth - 96);
    const iAvailH = Math.max(200, eCanvasScrollRef.clientHeight - 80);
    const iContentW = eCanvasInnerRef.scrollWidth || eCanvasInnerRef.offsetWidth || 1;
    const iContentH = eCanvasInnerRef.scrollHeight || eCanvasInnerRef.offsetHeight || 1;
    const iScale = Math.min(1, iAvailW / iContentW, iAvailH / iContentH);
    oState.zoom = Math.max(0.35, Math.min(1.5, Math.round(iScale * 20) / 20));
    render();
    if (eCanvasScrollRef) {
      eCanvasScrollRef.scrollTop = 0;
      eCanvasScrollRef.scrollLeft = Math.max(0, (eCanvasScrollRef.scrollWidth - eCanvasScrollRef.clientWidth) / 2);
    }
  };

  const createIconElement = (oConnector) => {
    const sFallbackSrc = (oConnector && oConnector.isCustom) ? CUSTOM_CONNECTOR_SVG : FALLBACK_ICON_SVG;
    const eImg = createElement('img', {
      className: 'fd-node-icon',
      src: (oConnector && oConnector.iconUri) || sFallbackSrc,
      alt: (oConnector && oConnector.displayName) || 'Connector icon',
      loading: 'lazy'
    });
    eImg.addEventListener('error', () => {
      if (eImg.src !== sFallbackSrc) {
        eImg.src = sFallbackSrc;
      }
    });
    return createElement('div', { className: 'fd-node-icon-wrap' }, [eImg]);
  };

  const renderConnectorLine = (oNextNode, bShowPlus = true) => {
    const bDashed = oNextNode ? hasNonSuccessRunAfter(oNextNode) : false;
    const sDashClass = bDashed ? ' fd-connector-dashed' : '';
    const eDots = oNextNode ? renderRunAfterDots(oNextNode) : null;

    const aChildren = [
      createElement('div', { className: `fd-connector-stem-top${sDashClass}` }),
      bShowPlus ? createElement('div', { className: 'fd-connector-plus', textContent: '+' }) : null,
      createElement('div', { className: `fd-connector-stem-bottom${sDashClass}` }),
      eDots,
      createElement('div', { className: 'fd-connector-arrow' })
    ];
    return createElement('div', { className: 'fd-connector-line', 'aria-hidden': 'true' }, aChildren);
  };

  const renderTrailingPlus = () => createElement('div', { className: 'fd-connector-line', 'aria-hidden': 'true' }, [
    createElement('div', { className: 'fd-connector-stem-top' }),
    createElement('div', { className: 'fd-connector-plus', textContent: '+' })
  ]);

  const renderInlineBody = (oNode) => createElement('div', {
    className: 'fd-inline-body',
    dataset: { nodeInlineId: oNode.id }
  }, buildNodeParameterElements(oNode));

  // Standard action / trigger card (adapts between v3 compact left-accent and Agent Builder white inline)
  const renderNodeCard = (oNode, oCardOpts = {}) => {
    const bIsSelected = oState.selectedNodeId === oNode.id;
    const bIsInlineExpanded = oState.mode === 'agent' && (oState.expandedInlineIds.has(oNode.id) || Boolean(oCardOpts.forceInline));
    const bCardExpanded = oCardOpts.isExpanded !== undefined ? Boolean(oCardOpts.isExpanded) : bIsInlineExpanded;

    const aHeaderChildren = [
      createIconElement(oNode.connector),
      createElement('div', { className: 'fd-node-titles' }, [
        createElement('div', { className: 'fd-node-title', textContent: oNode.title, title: oNode.title }),
        oCardOpts.subtitle
          ? createElement('div', { className: 'fd-node-meta-sub', textContent: oCardOpts.subtitle })
          : null
      ])
    ];

    if (oState.mode === 'agent' && (oState.showSidePanel || oNode.isContainer)) {
      aHeaderChildren.push(createElement('div', {
        className: 'fd-node-chevron',
        textContent: '▾'
      }));
    }

    const eHeaderBtn = createElement('button', {
      type: 'button',
      className: 'fd-node-header',
      'aria-expanded': oState.mode === 'agent' ? String(bCardExpanded) : String(bIsSelected),
      dataset: { nodeTrigger: oNode.id },
      onClick: () => handleNodeClick(oNode)
    }, aHeaderChildren);

    const aCardChildren = [eHeaderBtn];
    if (bIsInlineExpanded && bCardExpanded) {
      aCardChildren.push(renderInlineBody(oNode));
    }

    return createElement('div', {
      className: `fd-node${bIsSelected ? ' fd-node-selected' : ''}`,
      style: { '--fd-node-color': oNode.connector.accentColor || '#0f6cbd' },
      dataset: {
        nodeId: oNode.id,
        nodeType: oNode.type,
        expanded: String(bCardExpanded)
      }
    }, aCardChildren);
  };

  const renderBranchColumns = (oNode) => {
    const aCols = oNode.branches.map((oBranch) => {
      const aColChildren = [];

      if (oState.mode === 'agent' && oBranch.kind === 'case') {
        // Agent Builder Switch Case style (Image 2): dark header bar + Equals field + actions
        aColChildren.push(createElement('div', { className: 'fd-agent-case-header' }, [
          createElement('span', { textContent: oBranch.caseKey ? oBranch.caseKey.replace(/_/g, ' ') : 'Case' })
        ]));
        if (oBranch.caseValue !== undefined) {
          aColChildren.push(createElement('div', { className: 'fd-agent-case-equals' }, [
            renderField('Equals', oBranch.caseValue)
          ]));
        }
      } else {
        aColChildren.push(createElement('div', {
          className: 'fd-branch-pill',
          dataset: { branchKind: oBranch.kind || 'default' },
          textContent: oBranch.label
        }));
      }

      if (oBranch.actions.length === 0) {
        aColChildren.push(renderTrailingPlus());
      } else {
        aColChildren.push(renderActionSequence(oBranch.actions, true));
        aColChildren.push(renderTrailingPlus());
      }

      return createElement('div', {
        className: 'fd-branch-column',
        dataset: { branchKind: oBranch.kind || 'default' }
      }, aColChildren);
    });

    return createElement('div', { className: 'fd-branches-row' }, aCols);
  };

  // Power Automate v3 Container (Images 3, 4, 5)
  const renderV3Container = (oNode) => {
    const bIsSelected = oState.selectedNodeId === oNode.id;
    const bIsCollapsed = oState.collapsedContainers.has(oNode.id);
    const iChildCount = oNode.branches.reduce((iSum, oB) => iSum + oB.actions.length, 0);

    // Special layout for Do Until (Images 3–5): blue "Do ^" pill on top, actions inside, slate "Do until" card at bottom
    if (oNode.type === 'Until') {
      const oBody = oNode.branches[0];
      const aInner = [
        createElement('button', {
          type: 'button',
          className: 'fd-do-pill',
          onClick: (oEvt) => {
            oEvt.stopPropagation();
            toggleContainerCollapse(oNode.id);
          },
          textContent: bIsCollapsed ? 'Do ▾' : 'Do ▴'
        })
      ];

      if (!bIsCollapsed) {
        if (oBody && oBody.actions.length > 0) {
          aInner.push(renderActionSequence(oBody.actions, true));
          aInner.push(renderConnectorLine(null));
        } else {
          aInner.push(renderTrailingPlus());
        }
      }

      const eFooterCard = createElement('button', {
        type: 'button',
        className: `fd-until-footer-card${bIsSelected ? ' fd-node-selected' : ''}`,
        dataset: { nodeTrigger: oNode.id, nodeId: oNode.id },
        onClick: () => handleNodeClick(oNode)
      }, [
        createIconElement(oNode.connector),
        createElement('div', { className: 'fd-node-titles' }, [
          createElement('div', { className: 'fd-node-title', textContent: oNode.title })
        ])
      ]);
      aInner.push(eFooterCard);

      return createElement('div', {
        className: 'fd-v3-container',
        dataset: { containerId: oNode.id, containerType: 'Until', collapsed: String(bIsCollapsed) }
      }, aInner);
    }

    // Scope, If (Condition), Switch, Foreach (Apply to each)
    const eHeaderBar = createElement('div', {
      className: `fd-v3-container-bar${bIsSelected ? ' fd-node-selected' : ''}`,
      role: 'button',
      tabindex: '0',
      dataset: {
        containerType: oNode.type,
        nodeTrigger: oNode.id,
        nodeId: oNode.id
      },
      onClick: () => handleNodeClick(oNode)
    }, [
      createIconElement(oNode.connector),
      createElement('div', { className: 'fd-v3-container-bar-title', textContent: oNode.title, title: oNode.title }),
      createElement('button', {
        type: 'button',
        className: 'fd-v3-collapse-toggle',
        'aria-label': bIsCollapsed ? `Expand ${oNode.title}` : `Collapse ${oNode.title}`,
        onClick: (oEvt) => {
          oEvt.stopPropagation();
          toggleContainerCollapse(oNode.id);
        },
        textContent: bIsCollapsed ? '▾' : '▴'
      })
    ]);

    const aBoxChildren = [eHeaderBar];

    if (bIsCollapsed) {
      aBoxChildren.push(createElement('div', {
        className: 'fd-collapsed-summary',
        textContent: `${iChildCount} action${iChildCount === 1 ? '' : 's'}`
      }));
    } else if (oNode.type === 'If' || oNode.type === 'Switch') {
      aBoxChildren.push(renderBranchColumns(oNode));
    } else {
      const oBody = oNode.branches[0];
      if (oBody && oBody.actions.length > 0) {
        aBoxChildren.push(renderActionSequence(oBody.actions, true));
        aBoxChildren.push(renderTrailingPlus());
      } else {
        aBoxChildren.push(renderTrailingPlus());
      }
    }

    return createElement('div', {
      className: 'fd-v3-container',
      dataset: { containerId: oNode.id, containerType: oNode.type, collapsed: String(bIsCollapsed) }
    }, aBoxChildren);
  };

  // Agent Builder Container (Image 2): crisp light outer box + white expandable header card inside
  const renderAgentContainer = (oNode) => {
    const bIsCollapsed = oState.collapsedContainers.has(oNode.id);
    const iChildCount = oNode.branches.reduce((iSum, oB) => iSum + oB.actions.length, 0);

    if (oNode.type === 'Until') {
      const oBody = oNode.branches[0];
      const aChildren = [
        createElement('button', {
          type: 'button',
          className: 'fd-do-pill',
          onClick: (oEvt) => {
            oEvt.stopPropagation();
            toggleContainerCollapse(oNode.id);
          },
          textContent: bIsCollapsed ? 'Do ▾' : 'Do ▴'
        })
      ];
      if (!bIsCollapsed && oBody && oBody.actions.length > 0) {
        aChildren.push(renderActionSequence(oBody.actions, true));
        aChildren.push(renderConnectorLine(null));
      }
      const sUntilSub = bIsCollapsed ? `${iChildCount} Action${iChildCount === 1 ? '' : 's'}` : null;
      aChildren.push(renderNodeCard(oNode, { subtitle: sUntilSub, isExpanded: !bIsCollapsed }));
      return createElement('div', {
        className: 'fd-agent-container',
        dataset: { containerId: oNode.id, containerType: 'Until', collapsed: String(bIsCollapsed) }
      }, aChildren);
    }

    const sSub = bIsCollapsed ? `${iChildCount} Action${iChildCount === 1 ? '' : 's'}` : null;
    const aBoxChildren = [renderNodeCard(oNode, { subtitle: sSub, isExpanded: !bIsCollapsed })];

    if (!bIsCollapsed) {
      if (oNode.type === 'If' || oNode.type === 'Switch') {
        aBoxChildren.push(renderBranchColumns(oNode));
      } else {
        const oBody = oNode.branches[0];
        if (oBody && oBody.actions.length > 0) {
          aBoxChildren.push(renderActionSequence(oBody.actions, true));
          aBoxChildren.push(renderTrailingPlus());
        } else {
          aBoxChildren.push(renderTrailingPlus());
        }
      }
    }

    return createElement('div', {
      className: 'fd-agent-container',
      dataset: { containerId: oNode.id, containerType: oNode.type, collapsed: String(bIsCollapsed) }
    }, aBoxChildren);
  };

  const renderNodeOrContainer = (oNode) => {
    if (!oNode.isContainer || !oNode.branches || oNode.branches.length === 0) {
      return renderNodeCard(oNode);
    }
    return oState.mode === 'agent' ? renderAgentContainer(oNode) : renderV3Container(oNode);
  };

  const renderActionSequence = (aActions, bLeadingConnector) => {
    const aLayers = groupActionsIntoLayers(aActions);
    const aElements = [];

    aLayers.forEach((aLayerNodes, iLayerIndex) => {
      const bNeedConnector = iLayerIndex > 0 || bLeadingConnector;
      if (aLayerNodes.length === 1) {
        if (bNeedConnector) {
          aElements.push(renderConnectorLine(aLayerNodes[0]));
        }
        aElements.push(renderNodeOrContainer(aLayerNodes[0]));
      } else {
        if (bNeedConnector) {
          aElements.push(renderConnectorLine(null));
        }
        const bHasDashedBranch = aLayerNodes.some((oN) => hasNonSuccessRunAfter(oN));
        const aCols = aLayerNodes.map((oNode) => createElement('div', { className: 'fd-parallel-col' }, [
          renderConnectorLine(oNode),
          renderNodeOrContainer(oNode)
        ]));
        aElements.push(createElement('div', {
          className: `fd-parallel-row${bHasDashedBranch ? ' fd-parallel-has-dashed' : ''}`
        }, aCols));
      }
    });

    return createElement('div', { className: 'fd-sequence' }, aElements);
  };

  // Power Automate v3 LEFT Inspector Panel (Images 3, 4, 5)
  const renderSidePanel = () => {
    if (!oState.showSidePanel || oState.mode !== 'v3' || !oState.selectedNodeId) {
      return null;
    }
    const oNode = oNodeIndex.get(oState.selectedNodeId);
    if (!oNode) {
      return null;
    }

    const aTabs = [
      { id: 'parameters', label: 'Parameters' },
      { id: 'settings', label: 'Settings' },
      { id: 'code', label: 'Code view' },
      { id: 'about', label: 'About' }
    ];

    const eTabBar = createElement('div', { className: 'fd-panel-tabs', role: 'tablist' }, aTabs.map((oTab) => (
      createElement('button', {
        type: 'button',
        role: 'tab',
        className: 'fd-panel-tab',
        'aria-selected': String(oState.activePanelTab === oTab.id),
        dataset: { panelTab: oTab.id },
        onClick: () => {
          oState.activePanelTab = oTab.id;
          render();
        },
        textContent: oTab.label
      })
    )));

    let aBodyContent = [];
    if (oState.activePanelTab === 'parameters') {
      aBodyContent = [...buildNodeParameterElements(oNode)];
      if (oNode.connector && oNode.connector.displayName && oNode.connector.tier !== 'Built-in') {
        aBodyContent.push(createElement('div', { className: 'fd-panel-connection-footer' }, [
          createElement('span', { textContent: `Connected to ${oNode.connector.displayName}.` })
        ]));
      }
    } else if (oState.activePanelTab === 'settings') {
      aBodyContent = buildNodeSettingsElements(oNode);
    } else if (oState.activePanelTab === 'code') {
      aBodyContent = [
        createElement('pre', {
          className: 'fd-code-block',
          textContent: JSON.stringify(oNode.raw || oNode, null, 2)
        })
      ];
    } else {
      aBodyContent = buildNodeAboutElements(oNode);
    }

    return createElement('aside', {
      className: 'fd-side-panel',
      role: 'complementary',
      'aria-label': `Inspector for ${oNode.title}`,
      dataset: { panelNodeId: oNode.id }
    }, [
      createElement('div', { className: 'fd-side-panel-header' }, [
        createIconElement(oNode.connector),
        createElement('div', { className: 'fd-side-panel-title-box', textContent: oNode.title }),
        createElement('button', {
          type: 'button',
          className: 'fd-close-btn',
          'aria-label': 'Close side panel',
          title: 'Close panel',
          onClick: () => {
            oState.selectedNodeId = null;
            render();
          },
          textContent: '«'
        })
      ]),
      eTabBar,
      createElement('div', { className: 'fd-side-panel-body' }, aBodyContent)
    ]);
  };

  // Floating Bottom-Left Command Dock (Image 6)
  const renderCanvasDock = () => {
    const bAnyCollapsed = oState.collapsedContainers.size > 0;
    return createElement('div', {
      className: 'fd-canvas-dock',
      role: 'toolbar',
      'aria-label': 'Canvas controls'
    }, [
      createElement('button', {
        type: 'button',
        className: 'fd-dock-btn',
        dataset: { dockAction: 'toggle-expand-all' },
        title: bAnyCollapsed ? 'Expand all nested actions' : 'Collapse all nested actions',
        'aria-label': bAnyCollapsed ? 'Expand all nested actions' : 'Collapse all nested actions',
        innerHTML: bAnyCollapsed ? DOCK_ICONS.expandAll : DOCK_ICONS.collapseAll,
        onClick: toggleExpandAllContainers
      }),
      createElement('button', {
        type: 'button',
        className: 'fd-dock-btn',
        dataset: { dockAction: 'zoom-in' },
        title: 'Zoom in',
        'aria-label': 'Zoom in',
        innerHTML: DOCK_ICONS.zoomIn,
        onClick: () => setZoom(oState.zoom + 0.1)
      }),
      createElement('button', {
        type: 'button',
        className: 'fd-dock-btn',
        dataset: { dockAction: 'zoom-out' },
        title: 'Zoom out',
        'aria-label': 'Zoom out',
        innerHTML: DOCK_ICONS.zoomOut,
        onClick: () => setZoom(oState.zoom - 0.1)
      }),
      createElement('button', {
        type: 'button',
        className: 'fd-dock-btn',
        dataset: { dockAction: 'fit-screen' },
        title: 'Fit diagram to screen',
        'aria-label': 'Fit diagram to screen',
        innerHTML: DOCK_ICONS.fitScreen,
        onClick: fitDiagramToScreen
      }),
      createElement('button', {
        type: 'button',
        className: 'fd-dock-btn',
        dataset: { dockAction: 'toggle-minimap' },
        'aria-pressed': String(oState.showMinimap),
        title: oState.showMinimap ? 'Hide mini map' : 'Show mini map',
        'aria-label': oState.showMinimap ? 'Hide mini map' : 'Show mini map',
        innerHTML: DOCK_ICONS.minimap,
        onClick: () => {
          oState.showMinimap = !oState.showMinimap;
          render();
        }
      })
    ]);
  };

  // Interactive Mini-Map Overlay showing real node rectangles + live viewport rectangle
  const updateMinimapOverlay = () => {
    if (!oState.showMinimap || !eCanvasScrollRef || !eMinimapStageRef) {
      return;
    }
    const iScrollW = Math.max(1, eCanvasScrollRef.scrollWidth);
    const iScrollH = Math.max(1, eCanvasScrollRef.scrollHeight);
    const iStageW = eMinimapStageRef.clientWidth || 194;
    const iStageH = eMinimapStageRef.clientHeight || 118;

    const aRects = [];
    const oScrollRect = eCanvasScrollRef.getBoundingClientRect ? eCanvasScrollRef.getBoundingClientRect() : null;
    if (oScrollRect && eCanvasScrollRef.querySelectorAll) {
      const aNodeEls = eCanvasScrollRef.querySelectorAll('.fd-node, .fd-v3-container-bar, .fd-until-footer-card');
      aNodeEls.forEach((eEl) => {
        const oR = eEl.getBoundingClientRect();
        const iX = ((oR.left - oScrollRect.left + eCanvasScrollRef.scrollLeft) / iScrollW) * iStageW;
        const iY = ((oR.top - oScrollRect.top + eCanvasScrollRef.scrollTop) / iScrollH) * iStageH;
        const iW = Math.max(4, (oR.width / iScrollW) * iStageW);
        const iH = Math.max(3, (oR.height / iScrollH) * iStageH);
        const bSel = eEl.classList.contains('fd-node-selected');
        aRects.push(
          `<rect x="${iX.toFixed(1)}" y="${iY.toFixed(1)}" width="${iW.toFixed(1)}" height="${iH.toFixed(1)}" rx="1" fill="${bSel ? '#0f6cbd' : '#8a8886'}" opacity="${bSel ? '0.95' : '0.55'}" />`
        );
      });
    }

    const eSvg = eMinimapStageRef.querySelector('.fd-minimap-svg');
    if (eSvg) {
      eSvg.setAttribute('viewBox', `0 0 ${iStageW} ${iStageH}`);
      eSvg.innerHTML = aRects.join('');
    }

    if (eMinimapViewportRef) {
      const iVpLeft = (eCanvasScrollRef.scrollLeft / iScrollW) * iStageW;
      const iVpTop = (eCanvasScrollRef.scrollTop / iScrollH) * iStageH;
      const iVpW = Math.min(iStageW, Math.max(14, (eCanvasScrollRef.clientWidth / iScrollW) * iStageW));
      const iVpH = Math.min(iStageH, Math.max(10, (eCanvasScrollRef.clientHeight / iScrollH) * iStageH));
      eMinimapViewportRef.style.left = `${iVpLeft}px`;
      eMinimapViewportRef.style.top = `${iVpTop}px`;
      eMinimapViewportRef.style.width = `${iVpW}px`;
      eMinimapViewportRef.style.height = `${iVpH}px`;
    }
  };

  const renderMinimap = () => {
    if (!oState.showMinimap) {
      eMinimapStageRef = null;
      eMinimapViewportRef = null;
      return null;
    }

    const eViewport = createElement('div', { className: 'fd-minimap-viewport' });
    const eSvg = createElement('svg', { className: 'fd-minimap-svg', 'aria-hidden': 'true' });

    const eStage = createElement('div', {
      className: 'fd-minimap-stage',
      onClick: (oEvt) => {
        if (!eCanvasScrollRef || !eStage.getBoundingClientRect) {
          return;
        }
        const oRect = eStage.getBoundingClientRect();
        const iRatioX = (oEvt.clientX - oRect.left) / Math.max(1, oRect.width);
        const iRatioY = (oEvt.clientY - oRect.top) / Math.max(1, oRect.height);
        eCanvasScrollRef.scrollLeft = Math.max(0, iRatioX * eCanvasScrollRef.scrollWidth - eCanvasScrollRef.clientWidth / 2);
        eCanvasScrollRef.scrollTop = Math.max(0, iRatioY * eCanvasScrollRef.scrollHeight - eCanvasScrollRef.clientHeight / 2);
        updateMinimapOverlay();
      }
    }, [eSvg, eViewport]);

    eMinimapStageRef = eStage;
    eMinimapViewportRef = eViewport;

    return createElement('div', {
      className: 'fd-minimap',
      role: 'region',
      'aria-label': 'Flow mini map'
    }, [
      createElement('div', { className: 'fd-minimap-header' }, [
        createElement('span', { textContent: 'Mini map' }),
        createElement('span', { textContent: `${Math.round(oState.zoom * 100)}%` })
      ]),
      eStage
    ]);
  };

  const renderToolbar = () => {
    if (!oState.showToolbar) {
      return null;
    }
    const oModel = oState.model;
    const iSteps = oModel && oModel.stats ? oModel.stats.totalSteps : 0;

    return createElement('div', { className: 'fd-toolbar' }, [
      createElement('div', { className: 'fd-toolbar-title' }, [
        createElement('span', {
          className: 'fd-flow-name',
          textContent: oModel ? oModel.name : 'No flow loaded'
        }),
        createElement('span', { className: 'fd-badge', textContent: `${iSteps} steps` }),
        oModel && oModel.sourceFormat
          ? createElement('span', {
            className: 'fd-badge fd-badge-brand',
            textContent: oModel.sourceFormat === 'definition'
              ? 'definition.json'
              : (oModel.sourceFormat === 'mermaid-with-meta' ? 'Mermaid + Meta' : 'Plain Mermaid')
          })
          : null
      ]),
      createElement('div', { className: 'fd-toolbar-controls' }, [
        createElement('div', { className: 'fd-segmented', role: 'group', 'aria-label': 'Renderer style' }, [
          createElement('button', {
            type: 'button',
            className: 'fd-seg-btn',
            'aria-pressed': String(oState.mode === 'v3'),
            dataset: { modeBtn: 'v3' },
            onClick: () => setMode('v3'),
            textContent: 'Power Automate v3'
          }),
          createElement('button', {
            type: 'button',
            className: 'fd-seg-btn',
            'aria-pressed': String(oState.mode === 'agent'),
            dataset: { modeBtn: 'agent' },
            onClick: () => setMode('agent'),
            textContent: 'Agent Builder'
          })
        ]),
        oState.mode === 'agent'
          ? (() => {
            const bHasExpanded = oState.expandedInlineIds.size > 0 || (aContainerIds.length > 0 && oState.collapsedContainers.size < aContainerIds.length);
            return createElement('button', {
              type: 'button',
              className: 'fd-btn',
              dataset: { toolbarAction: 'toggle-agent-cards' },
              onClick: () => {
                if (bHasExpanded) {
                  oState.expandedInlineIds.clear();
                  aContainerIds.forEach((sId) => oState.collapsedContainers.add(sId));
                } else {
                  oState.collapsedContainers.clear();
                  oNodeIndex.forEach((oNode) => oState.expandedInlineIds.add(oNode.id));
                }
                render();
              },
              textContent: bHasExpanded ? 'Collapse Cards' : 'Expand Cards'
            });
          })()
          : null
      ])
    ]);
  };

  const render = () => {
    const iPrevScrollTop = eCanvasScrollRef ? eCanvasScrollRef.scrollTop : 0;
    const iPrevScrollLeft = eCanvasScrollRef ? eCanvasScrollRef.scrollLeft : 0;

    eContainer.innerHTML = '';

    const aCanvasChildren = [];
    if (!oState.model) {
      aCanvasChildren.push(createElement('div', {
        className: 'fd-empty-state',
        textContent: 'Load a Power Automate definition.json, solution.zip, or Mermaid diagram to render.'
      }));
    } else {
      if (oState.model.trigger) {
        aCanvasChildren.push(renderNodeCard(oState.model.trigger));
      }
      if (oState.model.actions && oState.model.actions.length > 0) {
        aCanvasChildren.push(renderActionSequence(oState.model.actions, Boolean(oState.model.trigger)));
        aCanvasChildren.push(renderTrailingPlus());
      }
    }

    const eCanvasInner = createElement('div', {
      className: 'fd-canvas-inner',
      style: { transform: `scale(${oState.zoom})` }
    }, aCanvasChildren);

    const eCanvasScroll = createElement('div', {
      className: 'fd-canvas-scroll',
      onScroll: () => updateMinimapOverlay()
    }, [eCanvasInner]);

    eCanvasScrollRef = eCanvasScroll;
    eCanvasInnerRef = eCanvasInner;

    const eCanvasArea = createElement('div', { className: 'fd-canvas-area' }, [
      eCanvasScroll,
      oState.showFrame ? renderCanvasDock() : null,
      oState.showFrame ? createElement('div', { className: 'fd-zoom-badge', textContent: `${Math.round(oState.zoom * 100)}%` }) : null,
      oState.showFrame ? renderMinimap() : null
    ]);

    const eSidePanel = renderSidePanel();

    const eWorkspace = createElement('div', { className: 'fd-workspace' }, [
      eSidePanel,
      eCanvasArea
    ]);

    const eRoot = createElement('div', {
      className: `fd-root${oState.showFrame ? '' : ' fd-frameless'}`,
      dataset: {
        fdMode: oState.mode,
        fdTheme: oState.theme,
        fdPalette: oState.palette,
        fdFrame: String(oState.showFrame),
        fdPopup: String(oState.showSidePanel)
      }
    }, [
      renderToolbar(),
      eWorkspace
    ]);

    eContainer.appendChild(eRoot);

    eCanvasScroll.scrollTop = iPrevScrollTop;
    eCanvasScroll.scrollLeft = iPrevScrollLeft;

    if (oState.showMinimap && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(updateMinimapOverlay);
    }
  };

  const setModel = (oModel) => {
    oState.model = oModel;
    oState.selectedNodeId = null;
    oState.expandedInlineIds.clear();
    oState.collapsedContainers.clear();
    oState.zoom = 1;
    indexNodes(oModel);
    render();
  };

  const setMode = (sMode) => {
    const sNormalized = sMode === 'agent' ? 'agent' : 'v3';
    if (oState.mode !== sNormalized) {
      oState.mode = sNormalized;
      if (sNormalized === 'agent' && oState.selectedNodeId) {
        oState.expandedInlineIds.add(oState.selectedNodeId);
        oState.collapsedContainers.delete(oState.selectedNodeId);
        expandAncestorContainers(oState.selectedNodeId);
      }
      if (oState.onModeChange) {
        oState.onModeChange(sNormalized);
      }
      render();
    }
  };

  const setTheme = (sTheme) => {
    oState.theme = sTheme === 'dark' ? 'dark' : 'light';
    render();
  };

  const setPalette = (sPalette) => {
    oState.palette = sPalette || 'powerautomate';
    render();
  };

  const setShowSidePanel = (bShow) => {
    oState.showSidePanel = Boolean(bShow);
    if (!oState.showSidePanel) {
      oState.expandedInlineIds.clear();
    }
    render();
  };

  const setShowFrame = (bShow) => {
    oState.showFrame = Boolean(bShow);
    oState.showToolbar = oState.showFrame;
    if (!oState.showFrame) {
      oState.showMinimap = false;
    }
    render();
  };

  const setZoom = (iZoom) => {
    oState.zoom = Math.max(0.35, Math.min(1.6, Math.round(iZoom * 10) / 10));
    render();
  };

  const selectNode = (sNodeId) => {
    if (!sNodeId || !oNodeIndex.has(sNodeId)) {
      oState.selectedNodeId = null;
    } else {
      oState.selectedNodeId = sNodeId;
      if (oState.mode === 'agent') {
        if (oState.showSidePanel) {
          oState.expandedInlineIds.add(sNodeId);
        }
        oState.collapsedContainers.delete(sNodeId);
        expandAncestorContainers(sNodeId);
      }
    }
    render();
  };

  render();

  return {
    setModel,
    setMode,
    setTheme,
    setPalette,
    setShowSidePanel,
    setShowFrame,
    setZoom,
    fitDiagramToScreen,
    toggleExpandAllContainers,
    selectNode,
    getState: () => ({
      mode: oState.mode,
      theme: oState.theme,
      palette: oState.palette,
      selectedNodeId: oState.selectedNodeId,
      zoom: oState.zoom,
      showMinimap: oState.showMinimap,
      showFrame: oState.showFrame,
      showSidePanel: oState.showSidePanel,
      collapsedContainers: Array.from(oState.collapsedContainers)
    }),
    render
  };
};

export {
  createDiagramRenderer,
  tokenizeExpressions
};
