# @wyattdave/flow-diagram

A zero-dependency, Mermaid-style interactive diagram generator for **Microsoft Power Automate** flows.

Drop in a Power Automate `definition.json`, extract flows from a Dataverse `solution.zip`, or round-trip to and from Mermaid — and render authentic, read-only interactive diagrams in **Power Automate v3 (left side panel)** or **Agent Builder / Agent Flows (inline expandable)** mode.

![FlowDiagram Interactive Workbench](./docs/screenshot-demo.png)

---

## Features

- **Authentic Power Automate v3 Mode** — Compact white action cards with left connector accent strips, solid coloured container headers (`Scope`, `Condition`, `Switch`, `Apply to each`, `Do until`), 4-dot `runAfter` status indicators, dashed error paths, and a read-only **left slide-out inspector panel** (`Parameters`, `Settings`, `Code view`, `About`).
- **Agent Builder / Agent Flows Mode** — Clean white inline expandable cards with visual condition rows, `Switch` case `Equals` fields, and `True`/`False`/`Default` branch pills.
- **800+ Bundled Connector Icons** — Automatically resolves `OpenApiConnection`, legacy `ApiConnection`, and built-in Power Automate actions (with official connector brand accent colours) out of the box.
- **Bidirectional Mermaid Bridge** — Export any flow to valid Mermaid `flowchart TD` with hidden `%% pa-meta:` comments for near-lossless re-import, or import plain hand-written Mermaid diagrams with automatic trigger, branch, and connector icon inference.
- **Custom Connectors & Custom Icons** — Register custom API IDs (`shared_*`) with PNG/SVG URLs or data URIs and re-render immediately.
- **Client-Side `solution.zip` Extraction** — Unpacks Store and Deflate Dataverse solution exports right in the browser (using `DecompressionStream`) or Node.js, reading workflow display names from `customizations.xml`.
- **Canvas Controls Dock & Mini Map** — Expand/collapse all nested containers, zoom in/out, fit diagram to screen, and toggle an interactive mini map.
- **Light & Dark Mode** — Full Fluent UI v9 light & dark theme support.

### Power Automate v3 Mode (Left Inspector Panel)

![Power Automate v3 Mode](./docs/screenshot-v3.png)

### Agent Builder Mode (Inline Expandable Cards)

![Agent Builder Mode](./docs/screenshot-agent.png)

---

## Installation

```bash
npm install @wyattdave/flow-diagram
```

---

## Quick Start

### 1. Render a `definition.json`

```html
<div id="myFlow" style="height: 700px;"></div>
```

```js
import { createFlowDiagram } from '@wyattdave/flow-diagram';
import '@wyattdave/flow-diagram/styles.css';

const oDiagram = createFlowDiagram({
  container: '#myFlow',
  mode: 'v3',      // 'v3' (left side panel) | 'agent' (inline expandable)
  theme: 'light'   // 'light' | 'dark'
});

oDiagram.loadDefinition(oDefinitionJson);
```

### 2. Extract Flows from a `solution.zip`

```js
import { createFlowDiagram, extractFlowsFromSolutionZip } from '@wyattdave/flow-diagram';
import '@wyattdave/flow-diagram/styles.css';

const oDiagram = createFlowDiagram({ container: '#myFlow', mode: 'v3' });

const oBuffer = await oZipFile.arrayBuffer();
const oSolution = await extractFlowsFromSolutionZip(oBuffer);

console.log(oSolution.solutionName, oSolution.flows);
oDiagram.loadDefinition(oSolution.flows[0].definition);
```

### 3. Export & Import Mermaid Diagrams

```js
// Export to Mermaid with embedded %% pa-meta: comments (ignored by Mermaid)
const sMermaid = oDiagram.exportMermaid({ includeMetadata: true });

// Import back (supports both %% pa-meta: and plain hand-written Mermaid)
oDiagram.loadMermaid(sMermaid);

// Serialize the current diagram back into definition.json
const oDefinition = oDiagram.exportDefinition();
```

### 4. Register Custom Connectors

```js
oDiagram.registerCustomConnector('shared_autoreview', {
  displayName: 'AutoReview ERP',
  iconUri: 'data:image/svg+xml;base64,...',
  accentColor: '#0078D4',
  tier: 'Custom'
});
```

---

## AI Agent Skill (`skill.md`)

This package ships with [`skill.md`](./skill.md) (also exported as `@wyattdave/flow-diagram/skill.md`) so coding agents can install, invoke, and generate interactive Power Automate diagrams or Mermaid conversions automatically.

---

## Local Development & Running the Demo

Serve the repository root with any static HTTP server:

```bash
npx serve .
```

Run tests:

```bash
npm test
```


---

## Publishing to npm

```bash
npm login
npm publish --access public
```

---

## License

[MIT](./LICENSE) © 2026 [WyattDave](https://wyattdave.com) · [Power DevBox](https://powerdevbox.com)
