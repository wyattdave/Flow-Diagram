// Zero-dependency bundler that compiles all src/* ES modules + src/flowDiagram.css
// into two self-contained browser scripts:
//   - dist/flow-diagram.js      (readable bundle)
//   - dist/flow-diagram.min.js  (minified single-file bundle for direct download / CDN)
//
// Developers can include it via:
//   <script src="https://cdn.jsdelivr.net/gh/wyattdave/Flow-Diagram@main/dist/flow-diagram.min.js"></script>
// or download dist/flow-diagram.min.js directly and include it locally, then call:
//   FlowDiagram.render(...) / renderFlowDiagram(...) / unzipSolutionFlows(...).

import fs from 'node:fs';
import path from 'node:path';

const sRoot = process.cwd();
const sDistDir = path.join(sRoot, 'dist');
fs.mkdirSync(sDistDir, { recursive: true });

const aModuleFiles = [
  'src/connectorsData.js',
  'src/connectorRegistry.js',
  'src/definitionParser.js',
  'src/mermaidBridge.js',
  'src/zipReader.js',
  'src/renderer.js',
  'src/flowDiagram.js'
];

const stripImportsAndExports = (sSource, sFileName) => {
  let sOut = sSource;
  // Remove single-line and multi-line import statements
  sOut = sOut.replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  // Remove multi-line export { ... }; blocks
  sOut = sOut.replace(/^\s*export\s*\{[\s\S]*?\};?\s*$/gm, '');
  // Handle DEFAULT_STANDARD_IMAGES / DEFAULT_CONNECTION_TIERS aliases from flowDiagram.js
  if (sFileName === 'src/flowDiagram.js') {
    sOut = sOut.replace(/\bDEFAULT_STANDARD_IMAGES\b/g, 'aStandardImages');
    sOut = sOut.replace(/\bDEFAULT_CONNECTION_TIERS\b/g, 'aConnectionTier');
  }
  return `  // --- ${sFileName} ---\n${sOut.trim()}\n`;
};

const minifyCss = (sCss) => {
  return sCss
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>~+])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
};

// Safe zero-dependency JS minifier:
// - Preserves string literals (', "), template literals (`...` including nested ${...}), and regex literals (/.../)
// - Strips // line comments and /* ... */ block comments (except /*! license banners)
// - Collapses unnecessary indentation & blank lines while preserving newlines needed for ASI safety
// - Compacts spaces around unambiguous punctuation outside literals
const minifyJs = (sCode) => {
  const iLen = sCode.length;
  let iPos = 0;
  let sOut = '';
  let sLastNonWs = '';
  let sLastWord = '';

  const isIdentChar = (sCh) => /[A-Za-z0-9_$]/.test(sCh);

  const canPrecedeRegex = () => {
    if (!sLastNonWs) return true;
    if ('([{,;:!?=+-*/%&|^~<>'.includes(sLastNonWs)) return true;
    if (['return', 'case', 'throw', 'typeof', 'void', 'delete', 'in', 'instanceof', 'of', 'new', 'else', 'do'].includes(sLastWord)) {
      return true;
    }
    return false;
  };

  const readString = (sQuote) => {
    let sTok = sQuote;
    iPos += 1;
    while (iPos < iLen) {
      const sCh = sCode[iPos];
      sTok += sCh;
      iPos += 1;
      if (sCh === '\\' && iPos < iLen) {
        sTok += sCode[iPos];
        iPos += 1;
      } else if (sCh === sQuote) {
        break;
      }
    }
    return sTok;
  };

  const readTemplate = () => {
    let sTok = '`';
    iPos += 1;
    while (iPos < iLen) {
      const sCh = sCode[iPos];
      if (sCh === '\\' && iPos + 1 < iLen) {
        sTok += sCh + sCode[iPos + 1];
        iPos += 2;
      } else if (sCh === '`') {
        sTok += '`';
        iPos += 1;
        break;
      } else if (sCh === '$' && sCode[iPos + 1] === '{') {
        sTok += '${';
        iPos += 2;
        let iDepth = 1;
        let sExpr = '';
        while (iPos < iLen && iDepth > 0) {
          const sC = sCode[iPos];
          if (sC === "'" || sC === '"') {
            sExpr += readString(sC);
          } else if (sC === '`') {
            sExpr += readTemplate();
          } else if (sC === '{') {
            iDepth += 1;
            sExpr += sC;
            iPos += 1;
          } else if (sC === '}') {
            iDepth -= 1;
            if (iDepth === 0) {
              iPos += 1;
              break;
            }
            sExpr += sC;
            iPos += 1;
          } else {
            sExpr += sC;
            iPos += 1;
          }
        }
        sTok += minifyJs(sExpr).trim() + '}';
      } else {
        sTok += sCh;
        iPos += 1;
      }
    }
    return sTok;
  };

  const readRegex = () => {
    let sTok = '/';
    iPos += 1;
    let bInClass = false;
    while (iPos < iLen) {
      const sCh = sCode[iPos];
      sTok += sCh;
      iPos += 1;
      if (sCh === '\\' && iPos < iLen) {
        sTok += sCode[iPos];
        iPos += 1;
      } else if (sCh === '[') {
        bInClass = true;
      } else if (sCh === ']') {
        bInClass = false;
      } else if (sCh === '/' && !bInClass) {
        while (iPos < iLen && /[a-z]/i.test(sCode[iPos])) {
          sTok += sCode[iPos];
          iPos += 1;
        }
        break;
      }
    }
    return sTok;
  };

  while (iPos < iLen) {
    const sCh = sCode[iPos];
    const sNext = sCode[iPos + 1] || '';

    // Strings
    if (sCh === "'" || sCh === '"') {
      const sStr = readString(sCh);
      sOut += sStr;
      sLastNonWs = sCh;
      sLastWord = '';
      continue;
    }

    // Template literals
    if (sCh === '`') {
      const sTpl = readTemplate();
      sOut += sTpl;
      sLastNonWs = '`';
      sLastWord = '';
      continue;
    }

    // Single-line comment
    if (sCh === '/' && sNext === '/') {
      iPos += 2;
      while (iPos < iLen && sCode[iPos] !== '\n') {
        iPos += 1;
      }
      continue;
    }

    // Multi-line comment
    if (sCh === '/' && sNext === '*') {
      const bKeep = sCode[iPos + 2] === '!';
      const iStart = iPos;
      iPos += 2;
      while (iPos < iLen && !(sCode[iPos] === '*' && sCode[iPos + 1] === '/')) {
        iPos += 1;
      }
      iPos = Math.min(iLen, iPos + 2);
      if (bKeep) {
        sOut += sCode.slice(iStart, iPos) + '\n';
      }
      continue;
    }

    // Regex literal
    if (sCh === '/' && canPrecedeRegex()) {
      const sRe = readRegex();
      sOut += sRe;
      sLastNonWs = '/';
      sLastWord = '';
      continue;
    }

    // Whitespace
    if (sCh === ' ' || sCh === '\t' || sCh === '\r' || sCh === '\n') {
      let bHasNewline = false;
      while (iPos < iLen && (sCode[iPos] === ' ' || sCode[iPos] === '\t' || sCode[iPos] === '\r' || sCode[iPos] === '\n')) {
        if (sCode[iPos] === '\n') {
          bHasNewline = true;
        }
        iPos += 1;
      }
      if (iPos >= iLen) break;
      const sAhead = sCode[iPos];
      const sPrev = sOut[sOut.length - 1] || '';
      if (!sPrev) continue;

      if (bHasNewline) {
        // Safe to drop newline after opening/continuing punctuation, otherwise keep a single newline for ASI safety
        if ('{([;,?:'.includes(sPrev) || '})];,'.includes(sAhead)) {
          if (isIdentChar(sPrev) && isIdentChar(sAhead)) {
            sOut += ' ';
          }
        } else {
          sOut += '\n';
        }
      } else {
        // Inline whitespace: keep only when needed to separate tokens
        const bNeedSpace =
          (isIdentChar(sPrev) && isIdentChar(sAhead)) ||
          (sPrev === '+' && sAhead === '+') ||
          (sPrev === '-' && sAhead === '-') ||
          (sPrev === '/' && sAhead === '/') ||
          (sPrev === '/' && sAhead === '*');
        if (bNeedSpace) {
          sOut += ' ';
        }
      }
      continue;
    }

    // Identifiers / keywords
    if (isIdentChar(sCh)) {
      let sWord = '';
      while (iPos < iLen && isIdentChar(sCode[iPos])) {
        sWord += sCode[iPos];
        iPos += 1;
      }
      sOut += sWord;
      sLastNonWs = sWord[sWord.length - 1];
      sLastWord = sWord;
      continue;
    }

    // Punctuation / operators
    sOut += sCh;
    sLastNonWs = sCh;
    sLastWord = '';
    iPos += 1;
  }

  return sOut.trim() + '\n';
};

const sCssRaw = fs.readFileSync(path.join(sRoot, 'src/flowDiagram.css'), 'utf8');
const sCssMin = minifyCss(sCssRaw);
const oPkg = JSON.parse(fs.readFileSync(path.join(sRoot, 'package.json'), 'utf8'));

const aParts = aModuleFiles.map((sRel) => {
  const sCode = fs.readFileSync(path.join(sRoot, sRel), 'utf8');
  return stripImportsAndExports(sCode, sRel);
});

const buildStyleInjector = (sCssContent) => `  // Auto-inject bundled FlowDiagram CSS once into document.head
  const FLOW_DIAGRAM_CSS = ${JSON.stringify(sCssContent)};
  const injectFlowDiagramStyles = () => {
    if (typeof document === 'undefined' || !document.head) {
      return;
    }
    if (document.getElementById('wyattdave-flow-diagram-styles')) {
      return;
    }
    const eStyle = document.createElement('style');
    eStyle.id = 'wyattdave-flow-diagram-styles';
    eStyle.textContent = FLOW_DIAGRAM_CSS;
    document.head.appendChild(eStyle);
  };
  injectFlowDiagramStyles();
`;

const sGlobalExposer = `  // Expose clean top-level functions and FlowDiagram namespace on globalThis / window
  if (typeof globalThis !== 'undefined') {
    globalThis.FlowDiagram = {
      version: ${JSON.stringify(oPkg.version)},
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
      createStoredZip,
      injectStyles: injectFlowDiagramStyles
    };
    globalThis.renderFlowDiagram = renderFlowDiagram;
    globalThis.unzipSolutionFlows = unzipSolutionFlows;
  }
`;

const sBanner = `/*!
 * @wyattdave/flow-diagram v${oPkg.version} (Standalone Browser Bundle)
 * https://github.com/wyattdave/Flow-Diagram
 * MIT License (c) 2026 WyattDave / Power DevBox
 */`;

const sBundle = `${sBanner}
(function (globalScope) {
  'use strict';

${buildStyleInjector(sCssRaw)}
${aParts.join('\n')}
${sGlobalExposer}
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
`;

const sBundleForMin = `${sBanner}
(function (globalScope) {
  'use strict';

${buildStyleInjector(sCssMin)}
${aParts.join('\n')}
${sGlobalExposer}
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
`;

const sMinBundle = minifyJs(sBundleForMin);

const sOutPath = path.join(sDistDir, 'flow-diagram.js');
const sMinOutPath = path.join(sDistDir, 'flow-diagram.min.js');

fs.writeFileSync(sOutPath, sBundle, 'utf8');
fs.writeFileSync(sMinOutPath, sMinBundle, 'utf8');

const sKb = (Buffer.byteLength(sBundle, 'utf8') / 1024).toFixed(1);
const sMinKb = (Buffer.byteLength(sMinBundle, 'utf8') / 1024).toFixed(1);
console.log(`Built ${sOutPath} (${sKb} KB)`);
console.log(`Built ${sMinOutPath} (${sMinKb} KB)`);
