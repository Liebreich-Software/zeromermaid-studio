#!/usr/bin/env node
"use strict";

/**
 * ZeroMermaid Studio — Headless Batch Linter & Capped Exporter CLI (SARIF 2.1.0 / JSON).
 * Zero login, zero network egress — built directly for CI pipelines & coding agents.
 */
const fs = require("fs");
const path = require("path");
const { extractMermaidBlocks, lintMermaid, renderMermaidToSvg } = require("../vscode/src/core/mermaidEngine");

function collectFiles(target) {
  const st = fs.statSync(target);
  if (st.isFile()) return [target];
  const out = [];
  for (const name of fs.readdirSync(target)) {
    if (name === "node_modules" || name === ".git") continue;
    const p = path.join(target, name);
    const s = fs.statSync(p);
    if (s.isDirectory()) out.push(...collectFiles(p));
    else if (/\.(?:md|mmd|mermaid)$/i.test(name)) out.push(p);
  }
  return out;
}

function main(argv) {
  const args = argv.slice(2);
  let fmt = "json";
  let exportDir = "";
  let maxW = 1200;
  let maxH = 900;
  const targets = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--format" && args[i + 1]) fmt = args[++i].toLowerCase();
    else if (args[i] === "--export-svg" && args[i + 1]) exportDir = args[++i];
    else if (args[i] === "--max-width" && args[i + 1]) maxW = Number(args[++i]) || 1200;
    else if (args[i] === "--max-height" && args[i + 1]) maxH = Number(args[++i]) || 900;
    else targets.push(args[i]);
  }
  if (targets.length === 0) {
    process.stderr.write("Usage: zeromermaid-ci [--format json|sarif] [--export-svg dir] [--max-width N] [--max-height N] <file-or-dir>\n");
    return 2;
  }

  const allResults = [];
  let diagramCount = 0;
  for (const tgt of targets) {
    for (const fp of collectFiles(path.resolve(tgt))) {
      const content = fs.readFileSync(fp, "utf8");
      const blocks = fp.toLowerCase().endsWith(".md") ? extractMermaidBlocks(content) : [{ startLine: 1, code: content }];
      blocks.forEach((b, idx) => {
        diagramCount++;
        const l = lintMermaid(b.code, { startLine: b.startLine });
        for (const f of l.findings) allResults.push({ file: path.basename(fp), ...f });
        if (exportDir && l.valid) {
          fs.mkdirSync(exportDir, { recursive: true });
          const svg = renderMermaidToSvg(b.code, { maxWidth: maxW, maxHeight: maxH });
          fs.writeFileSync(path.join(exportDir, `${path.parse(fp).name}_${idx + 1}.svg`), svg, "utf8");
        }
      });
    }
  }

  if (fmt === "sarif") {
    const sarif = {
      $schema: "https://json.schemastore.org/sarif-2.1.0.json",
      version: "2.1.0",
      runs: [{
        tool: { driver: { name: "ZeroMermaid Studio", version: "1.0.0", informationUri: "https://liebreichsoftware.com/pricing/" } },
        results: allResults.map((r) => ({
          ruleId: r.ruleId,
          level: r.severity,
          message: { text: r.message },
          locations: [{ physicalLocation: { artifactLocation: { uri: r.file }, region: { startLine: r.line } } }],
        })),
      }],
    };
    process.stdout.write(JSON.stringify(sarif, null, 2) + "\n");
  } else {
    process.stdout.write(JSON.stringify({ diagrams: diagramCount, findings: allResults }, null, 2) + "\n");
  }
  return allResults.some((r) => r.severity === "error") ? 1 : 0;
}

if (require.main === module) {
  try { process.exit(main(process.argv)); } catch (err) { process.stderr.write(String(err.message) + "\n"); process.exit(2); }
}
module.exports = { main };
