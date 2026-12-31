"use strict";

/**
 * Pure-JS 100% Offline Mermaid Extractor, Linter & Deterministic SVG Renderer.
 * Zero CDN, zero external network calls, zero AI bloatware, Azure-DevOps &
 * Confluence safe maxWidth/maxHeight bounding-box scaling.
 *
 * Renders native crisp SVGs for: flowchart/graph, sequenceDiagram, erDiagram,
 * classDiagram, and stateDiagram-v2.
 */
const VALID_HEADERS = /^(?:flowchart|graph)\s+(?:TB|TD|BT|RL|LR)\b|^sequenceDiagram\b|^erDiagram\b|^classDiagram\b|^stateDiagram(?:-v2)?\b|^gantt\b|^pie\b|^gitGraph\b|^mindmap\b/;

function escXml(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function extractMermaidBlocks(markdown) {
  const lines = String(markdown || "").split(/\r?\n/);
  const blocks = [];
  let inBlock = false;
  let startLine = 0;
  let buf = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!inBlock && /^\s*```+\s*mermaid\b/i.test(ln)) {
      inBlock = true;
      startLine = i + 2;
      buf = [];
    } else if (inBlock && /^\s*```+\s*$/.test(ln)) {
      blocks.push({ startLine, code: buf.join("\n") });
      inBlock = false;
    } else if (inBlock) {
      buf.push(ln);
    }
  }
  if (inBlock) blocks.push({ startLine, code: buf.join("\n"), unclosedFence: true });
  return blocks;
}

function decodeHtmlNumericEntities(s) {
  return String(s || "")
    .replace(/&#x([0-9a-fA-F]+);?/g, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);?/g, (_m, dec) => {
      const cp = parseInt(dec, 10);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    });
}

function hasDangerousClickScheme(line) {
  const m = String(line || "").match(/^\s*click\s+\S+([\s\S]*)$/i);
  if (!m) return false;
  let rest = m[1].trim();
  // Strip optional Mermaid keyword (`href` or `call`)
  rest = rest.replace(/^(?:href|call)\s+/i, "");
  const candidates = [];
  const tokenRe = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let tm;
  while ((tm = tokenRe.exec(rest)) !== null) {
    const val = tm[1] !== undefined ? tm[1] : tm[2] !== undefined ? tm[2] : tm[3];
    if (val) candidates.push(val);
  }
  for (const raw of candidates) {
    const decoded = decodeHtmlNumericEntities(raw);
    for (const variant of [raw, decoded]) {
      const norm = variant.replace(/[\x00-\x20\x7f]+/g, "").toLowerCase();
      if (/^(?:javascript|vbscript|data):/.test(norm)) return true;
    }
  }
  return false;
}

function lintMermaid(code, options) {
  const opts = options || {};
  const baseLine = opts.startLine || 1;
  const maxSvgBytes = opts.maxSvgBytes || 51200;
  const findings = [];
  const raw = String(code || "");
  const lines = raw.split(/\r?\n/);
  const nonEmpty = lines.map((l, i) => ({ text: l.trim(), line: baseLine + i })).filter((x) => x.text && !x.text.startsWith("%%"));

  if (nonEmpty.length === 0) {
    findings.push({ ruleId: "ZM-EMPTY", severity: "warning", line: baseLine, message: "Empty Mermaid diagram block." });
    return { valid: false, diagramType: "unknown", findings };
  }

  const hdr = nonEmpty[0].text;
  if (!VALID_HEADERS.test(hdr)) {
    findings.push({ ruleId: "ZM-BAD-HEADER", severity: "error", line: nonEmpty[0].line, message: `Unknown or invalid Mermaid diagram header: "${hdr.slice(0, 48)}".` });
  }
  const diagramType = hdr.split(/\s+/)[0];

  let subgraphDepth = 0;
  const flaggedClickLines = new Set();
  for (let idx = 0; idx < nonEmpty.length; idx++) {
    const item = nonEmpty[idx];
    const t = item.text;
    // Security rule: strip ASCII control/whitespace before checking dangerous click URI schemes
    let clickCandidate = t;
    if (/^\s*click\s+\S+/i.test(t) && ((t.match(/(?<!\\)"/g) || []).length % 2 !== 0 || (t.match(/(?<!\\)'/g) || []).length % 2 !== 0)) {
      for (let j = idx + 1; j < nonEmpty.length && j <= idx + 10; j++) {
        clickCandidate += "\n" + nonEmpty[j].text;
        const dq = (clickCandidate.match(/(?<!\\)"/g) || []).length;
        const sq = (clickCandidate.match(/(?<!\\)'/g) || []).length;
        if (dq % 2 === 0 && sq % 2 === 0) break;
      }
    }
    if (!flaggedClickLines.has(item.line) && hasDangerousClickScheme(clickCandidate)) {
      flaggedClickLines.add(item.line);
      findings.push({ ruleId: "ZM-XSS-CLICK-URI", severity: "error", line: item.line, message: "Unsafe javascript:/vbscript:/data: URI inside Mermaid click directive." });
    }
    // Balance double quotes
    const quotes = (t.match(/(?<!\\)"/g) || []).length;
    if (quotes % 2 !== 0) {
      findings.push({ ruleId: "ZM-UNCLOSED-QUOTE", severity: "error", line: item.line, message: "Unclosed double quote on line." });
    }
    if (/^subgraph\b/i.test(t)) subgraphDepth++;
    if (/^end\b/i.test(t) && (diagramType === "flowchart" || diagramType === "graph")) {
      subgraphDepth--;
      if (subgraphDepth < 0) findings.push({ ruleId: "ZM-UNMATCHED-END", severity: "error", line: item.line, message: "Unexpected 'end' without matching 'subgraph'." });
    }
    if (/-->\s*$/.test(t) || /-->>\s*$/.test(t)) {
      findings.push({ ruleId: "ZM-DANGLING-EDGE", severity: "error", line: item.line, message: "Dangling edge arrow without target node." });
    }
  }
  if (subgraphDepth > 0) {
    findings.push({ ruleId: "ZM-UNCLOSED-SUBGRAPH", severity: "error", line: nonEmpty[nonEmpty.length - 1].line, message: `${subgraphDepth} unclosed 'subgraph' block(s).` });
  }
  if (Buffer.byteLength(raw, "utf8") > maxSvgBytes / 2) {
    findings.push({ ruleId: "ZM-WIKI-SIZE-WARN", severity: "warning", line: baseLine, message: "Large diagram source may exceed Azure DevOps Wiki / Confluence inline SVG budgets — use capped PNG/SVG export." });
  }
  return { valid: !findings.some((f) => f.severity === "error"), diagramType, findings };
}

function getPalette(theme) {
  return theme === "light"
    ? { bg: "#ffffff", card: "#f8fafc", stroke: "#0284c7", border: "#cbd5e1", text: "#0f172a", muted: "#475569", edge: "#334155" }
    : { bg: "#0b1120", card: "#111827", stroke: "#38bdf8", border: "#334155", text: "#e2e8f0", muted: "#94a3b8", edge: "#7dd3fc" };
}

function applySizeCap(naturalW, naturalH, opts) {
  const maxW = opts && opts.maxWidth ? Number(opts.maxWidth) : 0;
  const maxH = opts && opts.maxHeight ? Number(opts.maxHeight) : 0;
  let w = Math.max(120, Number(naturalW) || 120);
  let h = Math.max(80, Number(naturalH) || 80);
  if (maxW > 0 && w > maxW) {
    const s = maxW / w;
    w = Math.round(w * s);
    h = Math.round(h * s);
  }
  if (maxH > 0 && h > maxH) {
    const s = maxH / h;
    w = Math.round(w * s);
    h = Math.round(h * s);
  }
  if (maxW > 0) w = Math.min(maxW, w);
  if (maxH > 0) h = Math.min(maxH, h);
  return { width: Math.max(1, w), height: Math.max(1, h) };
}

function parseFlowchart(lines) {
  const nodes = new Map();
  const edges = [];
  const addNode = (id, label) => {
    const cleanId = id.trim();
    if (!cleanId) return;
    if (!nodes.has(cleanId)) nodes.set(cleanId, label ? label.trim() : cleanId);
    else if (label && nodes.get(cleanId) === cleanId) nodes.set(cleanId, label.trim());
  };
  const parseNodeTok = (tok) => {
    const m = tok.trim().match(/^([A-Za-z0-9_.\-]+)(?:\[\s*["']?([^\]"']+)["']?\s*\]|\(\s*["']?([^)"']+)["']?\s*\)|\{\s*["']?([^}"']+)["']?\s*\})?$/);
    if (!m) return null;
    const lbl = m[2] || m[3] || m[4] || m[1];
    addNode(m[1], lbl);
    return m[1];
  };
  for (const raw of lines.slice(1)) {
    const t = raw.trim();
    if (!t || t.startsWith("%%") || /^(?:subgraph|end|style|classDef|class|click)\b/i.test(t)) continue;
    const em = t.match(/^(.+?)\s*(--+>|==+>|-\.+->|-{3,}|={3,}|-\.+-)\s*(?:\|([^|]+)\|\s*)?(.+)$/);
    if (em) {
      const op = em[2];
      const src = parseNodeTok(em[1]);
      const dst = parseNodeTok(em[4]);
      if (src && dst) {
        edges.push({
          src,
          dst,
          label: (em[3] || "").trim(),
          directed: op.endsWith(">"),
          style: op.includes(".") ? "dashed" : op.startsWith("=") ? "thick" : "solid",
        });
      }
    } else {
      parseNodeTok(t);
    }
  }
  return { nodes, edges };
}

function renderFlowchartSvg(lines, dir, opts, pal) {
  const { nodes, edges } = parseFlowchart(lines);
  const ids = Array.from(nodes.keys());
  const horiz = dir === "LR" || dir === "RL";
  const boxW = 160, boxH = 44, gapX = 56, gapY = 44, pad = 28;
  const coords = new Map();
  const cols = horiz ? Math.max(1, ids.length) : Math.max(1, Math.min(3, Math.ceil(Math.sqrt(ids.length))));
  ids.forEach((id, i) => {
    const col = horiz ? i : i % cols;
    const row = horiz ? 0 : Math.floor(i / cols);
    coords.set(id, { x: pad + col * (boxW + gapX), y: pad + row * (boxH + gapY) });
  });
  const totalCols = horiz ? Math.max(1, ids.length) : cols;
  const totalRows = horiz ? 1 : Math.max(1, Math.ceil(ids.length / cols));
  const natW = Math.max(360, pad * 2 + totalCols * boxW + Math.max(0, totalCols - 1) * gapX);
  const natH = Math.max(160, pad * 2 + totalRows * boxH + Math.max(0, totalRows - 1) * gapY);
  const dim = applySizeCap(natW, natH, opts);

  const edgeSvg = edges.map((e) => {
    const a = coords.get(e.src); const b = coords.get(e.dst);
    if (!a || !b) return "";
    const x1 = horiz ? a.x + boxW : a.x + boxW / 2;
    const y1 = horiz ? a.y + boxH / 2 : a.y + boxH;
    const x2 = horiz ? b.x : b.x + boxW / 2;
    const y2 = horiz ? b.y + boxH / 2 : b.y;
    const lbl = e.label ? `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 5}" text-anchor="middle" font-size="10" fill="${pal.muted}" font-family="ui-sans-serif,system-ui">${escXml(e.label)}</text>` : "";
    const strokeW = e.style === "thick" ? "3" : "2";
    const dash = e.style === "dashed" ? ' stroke-dasharray="5 4"' : "";
    const marker = e.directed === false ? "" : ' marker-end="url(#arr)"';
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${pal.edge}" stroke-width="${strokeW}"${dash}${marker}/>${lbl}`;
  }).join("\n");
  const nodeSvg = ids.map((id) => {
    const c = coords.get(id);
    return `<rect x="${c.x}" y="${c.y}" width="${boxW}" height="${boxH}" rx="8" fill="${pal.card}" stroke="${pal.stroke}" stroke-width="2"/>` +
      `<text x="${c.x + boxW / 2}" y="${c.y + 26}" text-anchor="middle" font-size="12" font-weight="600" fill="${pal.text}" font-family="ui-sans-serif,system-ui">${escXml(nodes.get(id).slice(0, 22))}</text>`;
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim.width}" height="${dim.height}" viewBox="0 0 ${natW} ${natH}"><defs><marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="${pal.edge}"/></marker></defs><rect width="100%" height="100%" rx="8" fill="${pal.bg}"/>${edgeSvg}${nodeSvg}</svg>`;
}

function renderSequenceSvg(lines, opts, pal) {
  const actors = [];
  const msgs = [];
  const ensureActor = (a) => { const k = a.trim(); if (k && !actors.includes(k)) actors.push(k); };
  for (const raw of lines.slice(1)) {
    const t = raw.trim();
    const pm = t.match(/^participant\s+([A-Za-z0-9_.\-]+)/i);
    if (pm) { ensureActor(pm[1]); continue; }
    const mm = t.match(/^([A-Za-z0-9_.\-]+)\s*(-+>>|-->>|->|-->)\s*([A-Za-z0-9_.\-]+)\s*:\s*(.*)$/);
    if (mm) { ensureActor(mm[1]); ensureActor(mm[3]); msgs.push({ from: mm[1], to: mm[3], text: mm[4], dashed: mm[2].startsWith("--") }); }
  }
  const laneGap = 180, padX = 80, topY = 56, rowH = 38;
  const natW = Math.max(420, padX * 2 + Math.max(1, actors.length - 1) * laneGap + 120);
  const natH = Math.max(180, topY + 60 + Math.max(1, msgs.length) * rowH);
  const dim = applySizeCap(natW, natH, opts);
  const ax = (name) => padX + 60 + actors.indexOf(name) * laneGap;
  const lifelines = actors.map((a) => {
    const x = ax(a);
    return `<line x1="${x}" y1="${topY}" x2="${x}" y2="${natH - 24}" stroke="${pal.border}" stroke-dasharray="4 4"/>` +
      `<rect x="${x - 62}" y="16" width="124" height="32" rx="6" fill="${pal.card}" stroke="${pal.stroke}" stroke-width="1.5"/>` +
      `<text x="${x}" y="36" text-anchor="middle" font-size="12" font-weight="600" fill="${pal.text}" font-family="ui-sans-serif,system-ui">${escXml(a.slice(0, 16))}</text>`;
  }).join("\n");
  const msgSvg = msgs.map((m, i) => {
    const y = topY + 34 + i * rowH;
    const x1 = ax(m.from), x2 = ax(m.to);
    const dash = m.dashed ? ' stroke-dasharray="5 4"' : "";
    return `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${pal.edge}" stroke-width="1.8"${dash} marker-end="url(#arr)"/>` +
      `<text x="${(x1 + x2) / 2}" y="${y - 6}" text-anchor="middle" font-size="11" fill="${pal.text}" font-family="ui-monospace,monospace">${escXml(m.text.slice(0, 34))}</text>`;
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim.width}" height="${dim.height}" viewBox="0 0 ${natW} ${natH}"><defs><marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="${pal.edge}"/></marker></defs><rect width="100%" height="100%" rx="8" fill="${pal.bg}"/>${lifelines}${msgSvg}</svg>`;
}

function renderErSvg(lines, opts, pal) {
  const entities = new Map();
  const rels = [];
  let curEnt = null;
  for (const raw of lines.slice(1)) {
    const t = raw.trim();
    if (!t || t.startsWith("%%")) continue;
    const open = t.match(/^([A-Za-z0-9_]+)\s*\{\s*$/);
    if (open) { curEnt = open[1]; if (!entities.has(curEnt)) entities.set(curEnt, []); continue; }
    if (curEnt && t === "}") { curEnt = null; continue; }
    if (curEnt) { entities.get(curEnt).push(t); continue; }
    const rm = t.match(/^([A-Za-z0-9_]+)\s+[|o}][|\-o{]+\s+([A-Za-z0-9_]+)\s*:\s*["']?([^"']*)["']?$/);
    if (rm) {
      if (!entities.has(rm[1])) entities.set(rm[1], []);
      if (!entities.has(rm[2])) entities.set(rm[2], []);
      rels.push({ from: rm[1], to: rm[2], label: rm[3] });
    }
  }
  const names = Array.from(entities.keys());
  const boxW = 220, gapX = 48, gapY = 48, pad = 28;
  const cols = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(names.length))));
  const boxH = (n) => 36 + Math.max(1, entities.get(n).length) * 18 + 10;
  const coords = new Map();
  const rowHeights = [];
  names.forEach((n, i) => {
    const r = Math.floor(i / cols);
    rowHeights[r] = Math.max(rowHeights[r] || 0, boxH(n));
  });
  names.forEach((n, i) => {
    const c = i % cols, r = Math.floor(i / cols);
    const y = pad + rowHeights.slice(0, r).reduce((a, b) => a + b + gapY, 0);
    coords.set(n, { x: pad + c * (boxW + gapX), y, h: boxH(n) });
  });
  const natW = Math.max(420, pad * 2 + cols * boxW + Math.max(0, cols - 1) * gapX);
  const natH = Math.max(180, pad * 2 + rowHeights.reduce((a, b) => a + b + gapY, 0) - gapY);
  const dim = applySizeCap(natW, natH, opts);
  const relSvg = rels.map((rl) => {
    const a = coords.get(rl.from), b = coords.get(rl.to);
    if (!a || !b) return "";
    return `<line x1="${a.x + boxW / 2}" y1="${a.y + a.h / 2}" x2="${b.x + boxW / 2}" y2="${b.y + b.h / 2}" stroke="${pal.edge}" stroke-width="1.6" stroke-dasharray="4 3"/>` +
      `<text x="${(a.x + b.x + boxW) / 2}" y="${(a.y + b.y + a.h / 2 + b.h / 2) / 2 - 4}" text-anchor="middle" font-size="10" fill="${pal.muted}" font-family="ui-sans-serif,system-ui">${escXml(rl.label)}</text>`;
  }).join("\n");
  const entSvg = names.map((n) => {
    const c = coords.get(n);
    const fields = entities.get(n).slice(0, 12).map((f, idx) => `<text x="${c.x + 10}" y="${c.y + 48 + idx * 18}" font-size="11" fill="${pal.text}" font-family="ui-monospace,monospace">${escXml(f.slice(0, 28))}</text>`).join("");
    return `<rect x="${c.x}" y="${c.y}" width="${boxW}" height="${c.h}" rx="6" fill="${pal.card}" stroke="${pal.stroke}" stroke-width="1.8"/>` +
      `<rect x="${c.x}" y="${c.y}" width="${boxW}" height="28" rx="6" fill="${pal.stroke}"/>` +
      `<text x="${c.x + 10}" y="${c.y + 18}" font-size="12" font-weight="700" fill="#0b1120" font-family="ui-sans-serif,system-ui">${escXml(n)}</text>${fields}`;
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim.width}" height="${dim.height}" viewBox="0 0 ${natW} ${natH}"><rect width="100%" height="100%" rx="8" fill="${pal.bg}"/>${relSvg}${entSvg}</svg>`;
}

function renderMermaidToSvg(code, options) {
  const opts = options || {};
  const pal = getPalette(opts.theme || "dark");
  const lines = String(code || "").split(/\r?\n/).filter((l) => l.trim().length > 0 && !l.trim().startsWith("%%"));
  if (lines.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="100" viewBox="0 0 320 100"><rect width="100%" height="100%" rx="8" fill="${pal.bg}"/><text x="160" y="54" text-anchor="middle" font-size="12" fill="${pal.muted}">Empty Mermaid block</text></svg>`;
  }
  const hdr = lines[0].trim();
  if (/^(?:flowchart|graph)\s+(TB|TD|BT|RL|LR)\b/i.test(hdr)) {
    const dir = hdr.split(/\s+/)[1].toUpperCase();
    return renderFlowchartSvg(lines, dir, opts, pal);
  }
  if (/^sequenceDiagram\b/i.test(hdr)) return renderSequenceSvg(lines, opts, pal);
  if (/^erDiagram\b/i.test(hdr)) return renderErSvg(lines, opts, pal);
  // Crisp structured fallback preview for classDiagram/stateDiagram/pie/gantt
  const natW = 560, natH = Math.max(120, 48 + lines.length * 18);
  const dim = applySizeCap(natW, natH, opts);
  const textRows = lines.slice(0, 24).map((l, i) => `<text x="16" y="${36 + i * 18}" font-size="11.5" fill="${pal.text}" font-family="ui-monospace,monospace">${escXml(l.slice(0, 72))}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${dim.width}" height="${dim.height}" viewBox="0 0 ${natW} ${natH}"><rect width="100%" height="100%" rx="8" fill="${pal.bg}"/>${textRows}</svg>`;
}

function renderHtmlArchitecturePack(title, diagrams, options) {
  const sections = diagrams.map((d, idx) => `<section><h2>${escXml(d.title || `Diagram ${idx + 1}`)}</h2>${renderMermaidToSvg(d.code, options)}</section>`).join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;"><title>${escXml(title)}</title><style>body{background:#0b1120;color:#e2e8f0;font-family:ui-sans-serif,system-ui,sans-serif;padding:24px;margin:0}h1{font-size:20px;margin:0 0 12px}section{margin:20px 0;padding:16px;background:#111827;border:1px solid #334155;border-radius:8px}h2{font-size:14px;margin:0 0 10px;color:#38bdf8}svg{max-width:100%;height:auto}</style></head><body><h1>${escXml(title)}</h1>${sections}</body></html>`;
}

module.exports = { escXml, extractMermaidBlocks, lintMermaid, applySizeCap, renderMermaidToSvg, renderHtmlArchitecturePack };
