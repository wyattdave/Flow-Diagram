---
name: flow-diagram
description: Use when the user wants to render, visualize, inspect, or convert Microsoft Power Automate flows (definition.json, solution.zip, or Mermaid flowcharts) into interactive Power Automate v3 or Agent Builder diagrams using @wyattdave/flow-diagram.
---

# `@wyattdave/flow-diagram` Agent Skill

`@wyattdave/flow-diagram` is a zero-dependency ES Module library that turns Power Automate flow definitions (`definition.json`), Dataverse solution archives (`solution.zip`), or Mermaid `flowchart TD` code into interactive, read-only Power Automate v3 (left side panel) and Agent Builder (inline expandable) diagrams with 800+ built-in connector icons.

## Installation

### Option A — Download Single Minified JS File or CDN `<script src>` (No Build Step)

Direct download: `https://raw.githubusercontent.com/wyattdave/Flow-Diagram/main/dist/flow-diagram.min.js`

```html
<!-- Self-hosted download: <script src="./flow-diagram.min.js"></script> -->
<script src="https://cdn.jsdelivr.net/gh/wyattdave/Flow-Diagram@main/dist/flow-diagram.min.js"></script>
<div id="flow-diagram"></div>
<script>
  // your definition.json / clientData
  const oFlowDefinition = { /* ... */ };

  renderFlowDiagram(oFlowDefinition, {
    mode: 'agent',       // 'power-automate' (or 'v3') | 'agent'
    disablePopup: false, // true deactivates built-in side panel (still fires onNodeSelect + flowdiagram:nodeselect)
    frame: false         // false removes border, toolbar, dock & minimap
  });
</script>
```

### Option B — npm Install

```bash
npm install @wyattdave/flow-diagram
```

Import the library and its stylesheet:

```js
import { createFlowDiagram } from '@wyattdave/flow-diagram';
import '@wyattdave/flow-diagram/styles.css';
```

> **Note:** All 800+ connector icons and 22 built-in Power Automate action SVGs are bundled automatically (`@wyattdave/flow-diagram/connectors`). No external script tag is required when installed from npm.

---

## Core Workflows

### 1. Render a Power Automate `definition.json` (Browser)

Accepts any of the three common Power Automate JSON shapes:
- Raw `definition.json` (`{ triggers, actions, ... }`)
- Wrapper object (`{ definition: { triggers, actions }, connectionReferences }`)
- Dataverse solution workflow JSON (`{ properties: { displayName, definition, connectionReferences } }`)

```js
import { createFlowDiagram } from '@wyattdave/flow-diagram';
import '@wyattdave/flow-diagram/styles.css';

const oDiagram = createFlowDiagram({
  container: '#flow-container', // CSS selector or HTMLElement
  mode: 'v3',                   // 'v3' (left inspector panel) | 'agent' (inline expandable cards)
  theme: 'light',               // 'light' | 'dark'
  showToolbar: true,
  onNodeSelect: (oNode) => {
    if (oNode) {
      console.log('Selected step:', oNode.id, oNode.type);
    }
  }
});

oDiagram.loadDefinition(oDefinitionJson);
```

Switch modes or themes dynamically at any time:

```js
oDiagram.setMode('agent'); // or 'v3'
oDiagram.setTheme('dark'); // or 'light'
oDiagram.selectNode('Check_Amount_Threshold');
```

### 2. Extract and Render Flows from a `solution.zip`

Works in both browsers (via `DecompressionStream`) and Node.js 18+ (via `node:zlib`), supporting Store (method 0) and Deflate (method 8) ZIP entries and reading display names from `customizations.xml` / `solution.xml`.

```js
import { extractFlowsFromSolutionZip } from '@wyattdave/flow-diagram';

const oBuffer = await oZipFile.arrayBuffer();
const oSolution = await extractFlowsFromSolutionZip(oBuffer);

console.log(oSolution.solutionName, oSolution.flows.length);
// oSolution.flows => [{ id, fileName, displayName, triggerName, topLevelActions, definition }, ...]

if (oSolution.flows.length > 0) {
  oDiagram.loadDefinition(oSolution.flows[0].definition);
}
```

### 3. Bidirectional Mermaid Export & Import (Browser or Node.js CLI)

Export any Power Automate flow to valid Mermaid `flowchart TD` syntax. Set `includeMetadata: true` (default) to embed `%% pa-meta:` and `%% pa-flow:` comments that standard Mermaid renderers ignore, allowing near-lossless round-tripping back to a Power Automate diagram or `definition.json`.

```js
import {
  createFlowDiagram,
  createConnectorRegistry,
  parseDefinition,
  flowToMermaid,
  parseMermaid,
  modelToDefinition,
  aStandardImages,
  aConnectionTier
} from '@wyattdave/flow-diagram';

// Using an instance:
const sMermaidWithMeta = oDiagram.exportMermaid({ includeMetadata: true });
const sCleanMermaid = oDiagram.exportMermaid({ includeMetadata: false });
oDiagram.loadMermaid(sMermaidWithMeta);
const oReconstructedDefinition = oDiagram.exportDefinition();

// Headless / Node.js usage without DOM:
const oRegistry = createConnectorRegistry({ aStandardImages, aConnectionTier });
const oModel = parseDefinition(oDefinitionJson, oRegistry);
const sMermaid = flowToMermaid(oModel, { includeMetadata: true });
const oRoundTripped = parseMermaid(sMermaid, oRegistry);
const oJson = modelToDefinition(oRoundTripped);
```

Plain hand-written Mermaid diagrams with **no** `%% pa-meta:` comments are also supported: `parseMermaid` automatically infers triggers, `If`/`Switch` branches from diamond nodes, and connector icons (SharePoint, Outlook, Teams, Dataverse, Excel, HTTP, Approvals, etc.) from node labels.

### 4. Register Custom Connectors & Custom Icons

Override any connector or supply icons for custom APIs (`shared_<custom>`):

```js
oDiagram.registerCustomConnector('shared_autoreview', {
  displayName: 'AutoReview ERP',
  iconUri: 'data:image/svg+xml;base64,...', // or https:// URL
  accentColor: '#0078D4',
  tier: 'Custom'
});
```

Calling `registerCustomConnector` or `removeCustomConnector` on a mounted diagram immediately re-renders the canvas with the updated icon.

---

## Standalone HTML Report Generation (Useful for Agents)

When a user asks an agent to "visualize this flow" or "generate an HTML diagram for this `definition.json` / `solution.zip`", create a self-contained HTML page that imports `@wyattdave/flow-diagram` (or points to `./node_modules/@wyattdave/flow-diagram/src/flowDiagram.js` and `flowDiagram.css`) and passes the JSON into `oDiagram.loadDefinition(...)`.

## API Quick Reference

| Export | Environment | Purpose |
| --- | --- | --- |
| `renderFlowDiagram(vJsonOrMermaid, oOptions)` | Browser | One-call mount into `#flow-diagram` with `mode`, `disablePopup`, `frame`, `onNodeSelect`. |
| `unzipSolutionFlows(vZipInput)` | Browser / Node | Unzips a `solution.zip` (File/Blob/ArrayBuffer) and returns an array of flow objects. |
| `createFlowDiagram(oOptions)` | Browser / Node | Creates an interactive diagram controller with bundled connectors. |
| `extractFlowsFromSolutionZip(oArrayBuffer)` | Browser / Node | Extracts all Power Automate flows from a `solution.zip`. |
| `parseDefinition(vJson, oRegistry, oOptions)` | Browser / Node | Parses a `definition.json` into a normalized `FlowModel`. |
| `modelToDefinition(oModel)` | Browser / Node | Serializes a `FlowModel` back into Power Automate `definition.json`. |
| `flowToMermaid(oModel, { includeMetadata })` | Browser / Node | Exports a `FlowModel` to Mermaid `flowchart TD`. |
| `parseMermaid(sMermaid, oRegistry, oOptions)` | Browser / Node | Parses Mermaid (with or without `%% pa-meta:`) into a `FlowModel`. |
| `flattenNodes(oModel)` | Browser / Node | Returns a flat array of all trigger + action + nested container nodes. |
| `createConnectorRegistry(oSources)` | Browser / Node | Creates a standalone connector lookup & custom icon registry. |

## Built-in Interactive Canvas Controls

Every mounted diagram automatically includes a floating bottom-left canvas dock:
1. **Expand / Collapse all nested actions** inside containers (`Scope`, `If`, `Switch`, `Foreach`, `Until`)
2. **Zoom in** (`+`)
3. **Zoom out** (`−`)
4. **Fit diagram to screen**
5. **Toggle interactive Mini Map** (bottom-right viewport overview with click-to-pan)
