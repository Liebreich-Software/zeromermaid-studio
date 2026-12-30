# ZeroMermaid Studio — Offline Diagram Preview & ERD

![ZeroMermaid Studio Preview](https://raw.githubusercontent.com/Liebreich-Software/zeromermaid-studio/main/vscode/marketplace/preview-dashboard-1280x720.png)

Zero-login, zero-AI-bloat, 100% offline Mermaid diagram preview, linter, and architecture pack exporter for **VS Code, Cursor, Windsurf & VSCodium**.

## Free Forever (`€0` — Zero Account, Zero AI Popups)
- Instant offline live preview for `.mmd`, `.mermaid` & fenced ```` ```mermaid ```` Markdown blocks (pan/zoom, dark/light theme sync)
- Native pure-JS SVG rendering (`flowchart`/`graph`, `sequenceDiagram`, `erDiagram` + structured offline preview for `classDiagram`/`stateDiagram`/`pie`/`gantt`)
- Line-level syntax & security linter (flags unclosed quotes/subgraphs, dangling edges, and `javascript:`/`data:` click-URI XSS)
- One-click raw SVG copy — zero remote CDN, works behind any corporate proxy!

## Optional Offline Pro Tiers (Ed25519 JWT — Zero Cloud, Zero Auto-Renewal)
`Steuerbefreiung für Kleinunternehmer gemäß § 19 UStG.`
- **Team (`€79/yr`):** Aspect-preserving `maxWidth`/`maxHeight` Azure DevOps Wiki & Confluence-safe SVG/HTML export + **SQL DDL (`CREATE TABLE` / `FOREIGN KEY`) -> `erDiagram`** + **OpenAPI 3.x -> `erDiagram` / `sequenceDiagram`** generators
- **Org CI (`€249/yr`, unlimited air-gapped seats):** Headless `zeromermaid-ci` batch linter & capped SVG exporter emitting **SARIF 2.1.0** (works directly for CI & local coding agents!)

Support: `support@liebreichsoftware.com` · `https://liebreichsoftware.com/pricing/`

## Install & Release Assets
- Download `liebreich-zeromermaid-studio-1.0.0.vsix` from [Releases](https://github.com/Liebreich-Software/zeromermaid-studio/releases/tag/v1.0.0) and run `code --install-extension liebreich-zeromermaid-studio-1.0.0.vsix` (works in VS Code, Cursor, Windsurf & VSCodium).
- Run the headless test suite: `node --test tests/zeromermaid.test.js`.
- Headless CI CLI: `node cli/zeromermaid-ci.js --format sarif --max-width 1200 docs/`.
