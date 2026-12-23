// Zero-dependency bundler that compiles all src/* ES modules + src/flowDiagram.css
// into a single self-contained browser script: dist/flow-diagram.js
// Developers can include it via:
//   <script src="https://cdn.jsdelivr.net/gh/wyattdave/Flow-Diagram@main/dist/flow-diagram.js"></script>
// and immediately call FlowDiagram.render(...) / renderFlowDiagram(...) / unzipSolutionFlows(...).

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

const sCssRaw = fs.readFileSync(path.join(sRoot, 'src/flowDiagram.css'), 'utf8');
const sPkg = JSON.parse(fs.readFileSync(path.join(sRoot, 'package.json'), 'utf8'));

const aParts = aModuleFiles.map((sRel) => {
  const sCode = fs.readFileSync(path.join(sRoot, sRel), 'utf8');
  return stripImportsAndExports(sCode, sRel);
});

const sStyleInjector = `  // Auto-inject bundled FlowDiagram CSS once into document.head
  const FLOW_DIAGRAM_CSS = ${JSON.stringify(sCssRaw)};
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
      version: ${JSON.stringify(sPkg.version)},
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

const sBundle = `/*!
 * @wyattdave/flow-diagram v${sPkg.version} (Standalone Browser Bundle)
 * https://github.com/wyattdave/Flow-Diagram
 * MIT License (c) 2026 WyattDave / Power DevBox
 */
(function (globalScope) {
  'use strict';

${sStyleInjector}
${aParts.join('\n')}
${sGlobalExposer}
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
`;

const sOutPath = path.join(sDistDir, 'flow-diagram.js');
fs.writeFileSync(sOutPath, sBundle, 'utf8');

const iKb = (Buffer.byteLength(sBundle, 'utf8') / 1024).toFixed(1);
console.log(`Built ${sOutPath} (${iKb} KB)`);
