# @wyattdave/flow-diagram

A zero-dependency, Mermaid-style interactive diagram generator for **Microsoft Power Automate** flows.

Drop in a Power Automate `definition.json`, extract flows from a Dataverse `solution.zip`, or round-trip to and from Mermaid — and render authentic, read-only interactive diagrams in **Power Automate v3 (left side panel)** or **Agent Builder / Agent Flows (inline expandable)** mode.

![FlowDiagram Interactive Workbench](./docs/screenshot-demo.png)

---

## Features

- **Super-Simple Embed API** — Drop `<div id="flow-diagram"></div>` into your page and call `renderFlowDiagram(jsonOrMermaid, options)`. All HTML and CSS are generated automatically.
- **Single Minified JS File, CDN `<script src>`, or npm Package** — Download the standalone [`dist/flow-diagram.min.js`](https://raw.githubusercontent.com/wyattdave/Flow-Diagram/main/dist/flow-diagram.min.js) directly into your project, include it via jsDelivr CDN, or run `npm install @wyattdave/flow-diagram`.
- **Authentic Power Automate v3 Mode** — Compact white action cards with left connector accent strips, solid coloured container headers (`Scope`, `Condition`, `Switch`, `Apply to each`, `Do until`), 4-dot `runAfter` status indicators, dashed error paths, and an optional **left slide-out inspector panel** (`Parameters`, `Settings`, `Code view`, `About`).
- **Deactivate Side Panel + Custom Popup Events** — Set `disablePopup: true` (or `showSidePanel: false`) to turn off the built-in side panel while still receiving `onNodeSelect`, `onNodeClick`, and the bubbling DOM `flowdiagram:nodeselect` `CustomEvent` so you can attach your own popup or modal.
- **Frameless Documentation Embeds** — Set `frame: false` to remove the outer border, toolbar, floating canvas dock, and mini map for seamless embedding inside corporate wikis or SOP documentation.
- **Agent Builder / Agent Flows Mode** — Clean white inline expandable cards with visual condition rows, `Switch` case `Equals` fields, and `True`/`False`/`Default` branch pills.
- **800+ Bundled Connector Icons** — Automatically resolves `OpenApiConnection`, legacy `ApiConnection`, and built-in Power Automate actions out of the box.
- **Standalone `solution.zip` Unzip** — Call `unzipSolutionFlows(zipFile)` to unpack Store and Deflate Dataverse solution exports and receive an array of flow objects ready to render.
- **Bidirectional Mermaid Bridge** — Export any flow to valid Mermaid `flowchart TD` with hidden `%% pa-meta:` comments for near-lossless re-import, or import plain hand-written Mermaid diagrams with automatic icon inference.
- **Light & Dark Mode** — Full Fluent UI v9 light & dark theme support.

---

## Installation

### Option A — Download Single Minified JS File (Self-Hosted, No Build Step)

Download the single self-contained file directly and add it to your project (includes all HTML generation, auto-injected CSS, and 800+ connector icons):

- **Direct Download:** [`flow-diagram.min.js`](https://raw.githubusercontent.com/wyattdave/Flow-Diagram/main/dist/flow-diagram.min.js) (or [`./dist/flow-diagram.min.js`](./dist/flow-diagram.min.js))

```html
<script src="./flow-diagram.min.js"></script>
<div id="flow-diagram"></div>
```

### Option B — Direct `<script src>` CDN (No Build Step)

Hosted directly from `https://github.com/wyattdave/Flow-Diagram` via jsDelivr:

```html
<script src="https://cdn.jsdelivr.net/gh/wyattdave/Flow-Diagram@main/dist/flow-diagram.min.js"></script>
<div id="flow-diagram"></div>
```

### Option C — npm Install

```bash
npm install @wyattdave/flow-diagram
```

```js
import { renderFlowDiagram, unzipSolutionFlows } from '@wyattdave/flow-diagram';
import '@wyattdave/flow-diagram/styles.css';
```

---

## Quick Start

### 1. One-Call Render (Mermaid or JSON — Power Automate v3 View)

```html
<div id="flow-diagram"></div>
```

```js
// Pass Power Automate definition.json OR a Mermaid string — auto-detected!
renderFlowDiagram(oDefinitionOrMermaid, {
  mode: 'power-automate', // 'power-automate' (or 'v3') | 'agent'
  disablePopup: false,    // true deactivates side panel / inline popup
  frame: true,            // false removes toolbar, border, dock & minimap
  theme: 'light'          // 'light' | 'dark'
});
```

### 2. Super-Simple Frameless Agent View (`definition.json` / `clientData`)

```html
<!DOCTYPE html>
<html>
<head>
  <script src="./flow-diagram.min.js"></script>
</head>
<body>
  <div id="flow-diagram"></div>

  <script>
    // your definition.json / clientData
    const oFlowDefinition = {
      properties: {
        definition: {
          triggers: {
            manual: { type: 'Request', kind: 'Button', inputs: {} }
          },
          actions: {
            Send_an_email: {
              type: 'OpenApiConnection',
              runAfter: {},
              inputs: {
                host: { apiId: '/providers/Microsoft.PowerApps/apis/shared_office365', operationId: 'SendEmailV2' },
                parameters: { 'emailMessage/Subject': 'Hello from FlowDiagram' }
              }
            }
          }
        }
      }
    };

    renderFlowDiagram(oFlowDefinition, {
      mode: 'agent',       // Agent Builder inline expandable view
      disablePopup: false, // keep inline parameter expansion enabled
      frame: false         // frameless embed without border, toolbar, dock or minimap
    });
  </script>
</body>
</html>
```

### 3. Export a Flow from JSON to Mermaid

```js
// Headless conversion (no DOM container required)
const oConverter = FlowDiagram.createFlowDiagram();
oConverter.loadDefinition(oFlowDefinition); // your definition.json / clientData

// Clean Mermaid flowchart TD for Markdown / GitHub / wikis
const sCleanMermaid = oConverter.exportMermaid({ includeMetadata: false });

// Lossless Mermaid with hidden %% pa-meta: comments for re-importing later
const sRoundTripMermaid = oConverter.exportMermaid({ includeMetadata: true });

console.log(sCleanMermaid);
```

### 4. Deactivate the Side Panel & Hook Your Own Popup

```js
renderFlowDiagram(oDefinitionJson, {
  mode: 'power-automate',
  disablePopup: true,
  frame: false,
  onNodeSelect: (oNode) => {
    if (oNode) {
      openMyCustomPopup(oNode.title, oNode.inputs);
    }
  }
});

// Or listen to the bubbling CustomEvent on the container:
document.getElementById('flow-diagram').addEventListener('flowdiagram:nodeselect', (oEvent) => {
  const { node, clickedNode, selected, mode } = oEvent.detail;
  console.log('Clicked step:', clickedNode.title, clickedNode.inputs);
});
```

### 5. Unzip a `solution.zip` and Render Flows

`unzipSolutionFlows()` accepts a browser `File`, `Blob`, `ArrayBuffer`, or `Uint8Array` and returns an array of extracted flows:

```js
const aFlows = await unzipSolutionFlows(oZipFile);
// [{ id, fileName, displayName, triggerName, topLevelActions, definition, solutionName, solutionVersion }, ...]

if (aFlows.length > 0) {
  renderFlowDiagram(aFlows[0].definition, {
    mode: 'power-automate',
    disablePopup: false,
    frame: true
  });
}
```

### 6. Custom Connectors & Bidirectional Round-Trip

```js
const oDiagram = renderFlowDiagram(oDefinitionJson);

// Register a custom connector icon
oDiagram.registerCustomConnector('shared_autoreview', {
  displayName: 'AutoReview ERP',
  iconUri: 'data:image/svg+xml;base64,...',
  accentColor: '#0078D4'
});

// Bidirectional Mermaid round-trip
const sMermaid = oDiagram.exportMermaid({ includeMetadata: true });
oDiagram.load(sMermaid);
const oDefinition = oDiagram.exportDefinition();
```

---

## Local Development, Building the Bundle & Tests

Rebuild the standalone browser bundles (`dist/flow-diagram.js` and `dist/flow-diagram.min.js`):

```bash
npm run build
```

Run unit + DOM + bundle integration tests:

```bash
npm test
```

Serve the demo site locally:

```bash
npx serve .
```

---

## License

[MIT](./LICENSE) © 2026 [WyattDave](https://wyattdave.com) · [Power DevBox](https://powerdevbox.com)
