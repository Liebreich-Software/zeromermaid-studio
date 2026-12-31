"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const { extractMermaidBlocks, lintMermaid, applySizeCap, renderMermaidToSvg, renderHtmlArchitecturePack } = require("../vscode/src/core/mermaidEngine");
const { sqlDdlToErDiagram, openApiToErDiagram, openApiToSequenceDiagram } = require("../vscode/src/core/schemaToMermaid");
const { verifyLicenseToken, resolveEntitlements, DEFAULT_ISSUER, DEFAULT_AUDIENCE, KEY_ID } = require("../vscode/src/core/license");
const { renderPanelHtml } = require("../vscode/src/webview/panelHtml");

function makeJwt(claims) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const pubPem = publicKey.export({ type: "spki", format: "pem" });
  const hdr = Buffer.from(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: KEY_ID })).toString("base64url");
  const pay = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const sig = crypto.sign(null, Buffer.from(`${hdr}.${pay}`), privateKey).toString("base64url");
  return { token: `${hdr}.${pay}.${sig}`, pubPem };
}

test("Markdown Mermaid extraction + syntax & XSS click-URI linter", () => {
  const md = "# Doc\n```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```\n```mermaid\nflowchart TD\n  click A \"javascript:alert(1)\"\n  A -->\n  subgraph sg\n```\n";
  const blocks = extractMermaidBlocks(md);
  assert.equal(blocks.length, 2);
  const ok = lintMermaid(blocks[0].code, { startLine: blocks[0].startLine });
  assert.equal(ok.valid, true);
  const bad = lintMermaid(blocks[1].code, { startLine: blocks[1].startLine });
  assert.equal(bad.valid, false);
  const ids = new Set(bad.findings.map((f) => f.ruleId));
  assert.ok(ids.has("ZM-XSS-CLICK-URI"));
  assert.ok(ids.has("ZM-DANGLING-EDGE"));
  assert.ok(ids.has("ZM-UNCLOSED-SUBGRAPH"));
  assert.equal(lintMermaid("notADiagram\nfoo").valid, false);
});

test("Offline SVG renderer + maxWidth/maxHeight bounding cap + XSS escape", () => {
  const flow = "flowchart LR\n  A[Client] --> B[<script>alert(1)</script>]\n  B --> C[DB]\n  C --> D[Cache]\n  D --> E[Audit]";
  const svg = renderMermaidToSvg(flow, { maxWidth: 400, maxHeight: 200, theme: "light" });
  assert.ok(svg.startsWith("<svg"));
  assert.ok(!svg.includes("<script>"));
  assert.ok(svg.includes("&lt;script&gt;"));
  const wm = Number((svg.match(/width="(\d+)"/) || [])[1]);
  const hm = Number((svg.match(/height="(\d+)"/) || [])[1]);
  assert.ok(wm <= 400 && hm <= 200, `cap exceeded: ${wm}x${hm}`);

  const seq = renderMermaidToSvg("sequenceDiagram\n  Client->>API: GET /items\n  API-->>Client: 200 OK");
  assert.ok(seq.includes("GET /items") && seq.includes("Client"));

  const html = renderHtmlArchitecturePack("<b>Arch</b>", [{ title: "T", code: flow }], { maxWidth: 500 });
  assert.ok(html.includes("default-src 'none'") && !html.includes("<b>Arch</b>"));
  assert.deepEqual(applySizeCap(2000, 1000, { maxWidth: 1000, maxHeight: 400 }), { width: 800, height: 400 });
});

test("SQL DDL & OpenAPI 3.x -> Mermaid erDiagram & sequenceDiagram (DBE-268)", () => {
  const sql = `
    CREATE TABLE customers (id BIGINT PRIMARY KEY, email TEXT UNIQUE NOT NULL);
    CREATE TABLE orders (id BIGINT PRIMARY KEY, customer_id BIGINT REFERENCES customers(id), total NUMERIC);
    CREATE TABLE invoices (id BIGINT PRIMARY KEY, order_id BIGINT, FOREIGN KEY (order_id) REFERENCES orders(id));
  `;
  const erd = sqlDdlToErDiagram(sql);
  assert.ok(erd.startsWith("erDiagram"));
  assert.ok(erd.includes("customers ||--o{ orders"));
  assert.ok(erd.includes("orders ||--o{ invoices"));
  assert.equal(lintMermaid(erd).valid, true);
  assert.ok(renderMermaidToSvg(erd).includes("INVOICES") || renderMermaidToSvg(erd).includes("invoices"));
  assert.throws(() => sqlDdlToErDiagram("SELECT 1"), /no_create_table_found/);

  const oapi = {
    openapi: "3.1.0",
    paths: { "/v1/orders": { get: { responses: { "200": {} } }, post: { responses: { "201": {} } } } },
    components: { schemas: { Order: { properties: { id: { type: "string" }, customer: { $ref: "#/components/schemas/Customer" } } }, Customer: { properties: { name: { type: "string" } } } } },
  };
  const oErd = openApiToErDiagram(oapi);
  assert.ok(oErd.includes("Order ||--o{ Customer"));
  const oSeq = openApiToSequenceDiagram(oapi);
  assert.ok(oSeq.includes("GET /v1/orders") && oSeq.includes("HTTP 201"));
});

test("Offline Ed25519 JWT verifier + strict nonce-CSP webview HTML", () => {
  const now = Math.floor(Date.now() / 1000);
  const base = { iss: DEFAULT_ISSUER, aud: DEFAULT_AUDIENCE, sub: "LB-ZM", plan: "org", iat: now - 5, exp: now + 3600 };
  const good = makeJwt(base);
  const ok = verifyLicenseToken(good.token, { publicKeyPem: good.pubPem });
  assert.equal(ok.valid, true);
  assert.equal(resolveEntitlements(ok).sarifCiGate, true);
  assert.equal(resolveEntitlements(verifyLicenseToken("")).offlinePreview, true);
  assert.equal(resolveEntitlements(verifyLicenseToken("")).cappedBatchExport, false);
  assert.equal(verifyLicenseToken(good.token.slice(0, -1) + (good.token.endsWith("A") ? "B" : "A"), { publicKeyPem: good.pubPem }).valid, false);
  const wrongAud = makeJwt({ ...base, aud: "vscode-zerogrid-bi-studio" });
  assert.equal(verifyLicenseToken(wrongAud.token, { publicKeyPem: wrongAud.pubPem }).reason, "wrong_audience");
  const algNone = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${good.token.split(".")[1]}.`;
  assert.equal(verifyLicenseToken(algNone, { publicKeyPem: good.pubPem }).valid, false);

  const panel = renderPanelHtml({ nonce: "n42", initialState: { title: "X", svg: "<svg></svg>", findings: [] } });
  assert.ok(panel.includes("default-src 'none'") && panel.includes("nonce-n42"));
});

test("Headless zeromermaid-ci CLI batch lint, capped SVG export & SARIF 2.1.0", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zm-cli-"));
  const outDir = path.join(dir, "svgs");
  const goodMd = path.join(dir, "ok.md");
  fs.writeFileSync(goodMd, "```mermaid\nflowchart LR\n  A[One] --> B[Two]\n```\n");
  const badMmd = path.join(dir, "bad.mmd");
  fs.writeFileSync(badMmd, "flowchart TD\n  click A \"javascript:alert(1)\"\n");

  const cli = path.resolve(__dirname, "../cli/zeromermaid-ci.js");
  const rOk = spawnSync(process.execPath, [cli, "--export-svg", outDir, "--max-width", "320", goodMd], { encoding: "utf8" });
  assert.equal(rOk.status, 0);
  const svgFile = path.join(outDir, "ok_1.svg");
  assert.ok(fs.existsSync(svgFile));
  assert.ok(Number((fs.readFileSync(svgFile, "utf8").match(/width="(\d+)"/) || [])[1]) <= 320);

  const rBad = spawnSync(process.execPath, [cli, "--format", "sarif", badMmd], { encoding: "utf8" });
  assert.equal(rBad.status, 1);
  assert.equal(JSON.parse(rBad.stdout).version, "2.1.0");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("S04 Regressions #9-#12: click XSS control bypass, open links, applySizeCap floor, OpenAPI $ref validation & cycle dedupe", () => {
  // #9 ASCII control/whitespace/entity bypasses & all data:/vbscript:/javascript: schemes caught
  const bypasses = [
    'flowchart LR\n  A["x"]\n  click A "java\tscript:alert(1)"',
    'flowchart LR\n  A["x"]\n  click A href "ja\nva\rscript:alert(1)"',
    'flowchart LR\n  A["x"]\n  click A "vb\tscript:msgbox(1)"',
    'flowchart LR\n  A["x"]\n  click A "data:image/svg+xml,<svg onload=alert(1)>"',
    'flowchart LR\n  A["x"]\n  click A "java&#x09;script:alert(1)"',
  ];
  for (const src of bypasses) {
    const l = lintMermaid(src);
    assert.equal(l.valid, false, `expected invalid for ${JSON.stringify(src)}`);
    assert.ok(l.findings.some((f) => f.ruleId === "ZM-XSS-CLICK-URI"), `missing ZM-XSS-CLICK-URI for ${JSON.stringify(src)}`);
  }
  assert.equal(lintMermaid('flowchart LR\n  A["x"]\n  click A "https://example.com"').valid, true);

  // #10 Undirected flowchart links (---, ===, -.-) render nodes & non-arrow lines
  const openSolid = renderMermaidToSvg("flowchart LR\n  A --- B");
  assert.ok(openSolid.includes(">A<") && openSolid.includes(">B<"));
  assert.ok(!openSolid.includes('marker-end="url(#arr)"'));
  const openThick = renderMermaidToSvg("flowchart LR\n  A ===|pair| B");
  assert.ok(openThick.includes(">A<") && openThick.includes(">B<") && openThick.includes('stroke-width="3"') && openThick.includes("pair"));
  const openDash = renderMermaidToSvg("flowchart LR\n  A -.- B");
  assert.ok(openDash.includes(">A<") && openDash.includes(">B<") && openDash.includes('stroke-dasharray="5 4"'));

  // #11 applySizeCap never violates requested maxWidth / maxHeight
  const c1 = applySizeCap(1000, 500, { maxWidth: 100, maxHeight: 100 });
  assert.ok(c1.width <= 100 && c1.height <= 100, `got ${c1.width}x${c1.height}`);
  assert.deepEqual(c1, { width: 100, height: 50 });
  const c2 = applySizeCap(50, 40, { maxWidth: 60, maxHeight: 40 });
  assert.ok(c2.width <= 60 && c2.height <= 40, `got ${c2.width}x${c2.height}`);
  assert.deepEqual(applySizeCap(2000, 1000, { maxWidth: 1000, maxHeight: 400 }), { width: 800, height: 400 });

  // #12 OpenAPI $ref validates against components.schemas and dedupes cyclic A <-> B pairs
  const danglingErd = openApiToErDiagram({
    components: {
      schemas: {
        Order: {
          properties: {
            missing: { $ref: "#/components/schemas/Missing" },
            ext: { $ref: "https://evil.example/External.json#/components/schemas/Ext" },
            customer: { $ref: "#/components/schemas/Customer" },
          },
        },
        Customer: { properties: { id: { type: "string" } } },
      },
    },
  });
  assert.ok(!danglingErd.includes("Missing"), `dangling Missing emitted: ${danglingErd}`);
  assert.ok(!danglingErd.includes("Ext"), `external Ext emitted: ${danglingErd}`);
  assert.ok(danglingErd.includes("UNRESOLVED_REF missing"));
  assert.ok(danglingErd.includes('Order ||--o{ Customer : "customer"'));

  const cyclicErd = openApiToErDiagram({
    components: {
      schemas: {
        A: { properties: { b: { $ref: "#/components/schemas/B" } } },
        B: { properties: { a: { $ref: "#/components/schemas/A" } } },
      },
    },
  });
  const edges = cyclicErd.split("\n").filter((l) => l.includes("||--o{"));
  assert.equal(edges.length, 1, `expected 1 normalized edge for A<->B cycle, got: ${edges}`);
  assert.equal(edges[0].trim(), 'A ||--o{ B : "b"');

  // Distinct multi-FK in same direction preserved
  const multiFkErd = openApiToErDiagram({
    components: {
      schemas: {
        Order: {
          properties: {
            billing: { $ref: "#/components/schemas/Address" },
            shipping: { $ref: "#/components/schemas/Address" },
          },
        },
        Address: { properties: { city: { type: "string" } } },
      },
    },
  });
  assert.equal(multiFkErd.split("\n").filter((l) => l.includes("||--o{")).length, 2);
});
