# Privacy & Security — ZeroMermaid Studio

- **Zero Telemetry / Zero Network Egress:** Zero CDN, zero remote scripts, zero login walls, zero cloud accounts.
- **Strict Webview CSP:** `default-src 'none'; img-src data:; style-src 'nonce-...'; script-src 'nonce-...';`
- **XSS Defense:** All node labels, titles, edge labels, and lint findings XML/HTML-escaped; `click javascript:` / `data:` URIs flagged as errors.
- **Offline Ed25519 Verification:** Public key `lb-ed25519-50b16adf70182856` only — zero private keys, zero phone-home.
