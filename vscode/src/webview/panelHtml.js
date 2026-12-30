"use strict";

const { escXml } = require("../core/mermaidEngine");

function renderPanelHtml(opts) {
  const nonce = String(opts.nonce || "zeromermaidnonce");
  const initJson = JSON.stringify(opts.initialState || {}).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-${escXml(nonce)}'; script-src 'nonce-${escXml(nonce)}';">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ZeroMermaid Studio</title>
<style nonce="${escXml(nonce)}">
  :root{--bg:var(--vscode-editor-background,#0b1120);--fg:var(--vscode-editor-foreground,#e2e8f0);--muted:var(--vscode-descriptionForeground,#94a3b8);--border:var(--vscode-panel-border,#334155);--accent:var(--vscode-button-background,#0284c7);--card:var(--vscode-editorWidget-background,#111827)}
  *{box-sizing:border-box}
  body{margin:0;padding:12px;background:var(--bg);color:var(--fg);font:12px/1.45 var(--vscode-font-family,system-ui,sans-serif)}
  header{display:flex;justify-content:space-between;align-items:center;padding-bottom:10px;border-bottom:1px solid var(--border)}
  h1{font-size:14px;margin:0}
  .pill{padding:2px 8px;border:1px solid var(--border);border-radius:999px;font-size:11px;color:var(--muted)}
  .toolbar{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0;align-items:center}
  button,input,select,textarea{background:var(--card);color:var(--fg);border:1px solid var(--border);border-radius:4px;padding:4px 8px;font:inherit}
  button.primary{background:var(--accent);color:#fff;border-color:transparent}
  .stage{border:1px solid var(--border);border-radius:8px;padding:12px;overflow:auto;min-height:280px;background:var(--card)}
  .findings{margin-top:10px;font-family:ui-monospace,monospace;font-size:11px}
  .err{color:#f87171}.warn{color:#fbbf24}.ok{color:#4ade80}
  textarea{width:100%;min-height:76px;font-family:ui-monospace,monospace}
</style>
</head>
<body>
<header>
  <div><h1 id="title">ZeroMermaid Studio</h1><span class="pill">OFFLINE · ZERO LOGIN · ZERO AI BLOAT</span></div>
  <span class="pill" id="tier-pill">FREE</span>
</header>
<div class="toolbar">
  <select id="theme"><option value="dark">Dark</option><option value="light">Light</option></select>
  <button id="zoom-out">−</button><span id="zoom-lbl">100%</span><button id="zoom-in">+</button>
  <label>Max W <input id="max-w" type="number" value="1200" style="width:74px"></label>
  <label>Max H <input id="max-h" type="number" value="900" style="width:74px"></label>
  <button id="copy-svg">Copy SVG</button>
  <button id="export-capped" class="primary">Export Capped SVG/HTML (Team)</button>
</div>
<div class="stage" id="stage"><div id="canvas"></div></div>
<div class="findings" id="findings"></div>
<details style="margin-top:12px"><summary>Offline Ed25519 License (Team €79/yr · Org €249/yr · Steuerbefreiung für Kleinunternehmer gemäß § 19 UStG.)</summary>
  <textarea id="lic-input" placeholder="Paste Ed25519 JWT…"></textarea>
  <div class="toolbar"><button id="save-lic" class="primary">Verify Offline JWT</button><span id="lic-status"></span></div>
</details>
<script nonce="${escXml(nonce)}">
(function(){
  const vscode = typeof acquireVsCodeApi === "function" ? acquireVsCodeApi() : null;
  const state = ${initJson};
  let zoom = 1;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function render(){
    document.getElementById("title").textContent = state.title || "ZeroMermaid Studio";
    document.getElementById("tier-pill").textContent = (state.tier || "FREE").toUpperCase();
    const c = document.getElementById("canvas");
    c.innerHTML = state.svg || "";
    c.style.transform = "scale(" + zoom + ")";
    c.style.transformOrigin = "top left";
    document.getElementById("zoom-lbl").textContent = Math.round(zoom * 100) + "%";
    const f = state.findings || [];
    document.getElementById("findings").innerHTML = f.length === 0
      ? "<span class='ok'>0 syntax/security findings</span>"
      : f.map((x)=>"<div class='"+(x.severity==="error"?"err":"warn")+"'>["+esc(x.ruleId)+"] L"+esc(String(Number(x.line)||0))+": "+esc(x.message)+"</div>").join("");
  }
  document.getElementById("zoom-in").onclick=()=>{zoom=Math.min(3,zoom+0.2);render();};
  document.getElementById("zoom-out").onclick=()=>{zoom=Math.max(0.4,zoom-0.2);render();};
  document.getElementById("theme").onchange=(e)=>vscode&&vscode.postMessage({type:"rerender",theme:e.target.value,maxW:+document.getElementById("max-w").value,maxH:+document.getElementById("max-h").value});
  document.getElementById("copy-svg").onclick=()=>vscode&&vscode.postMessage({type:"copySvg"});
  document.getElementById("export-capped").onclick=()=>vscode&&vscode.postMessage({type:"exportCapped",maxW:+document.getElementById("max-w").value,maxH:+document.getElementById("max-h").value,theme:document.getElementById("theme").value});
  document.getElementById("save-lic").onclick=()=>vscode&&vscode.postMessage({type:"saveLicense",token:document.getElementById("lic-input").value});
  window.addEventListener("message",(ev)=>{
    const m=ev.data||{};
    if(m.type==="update"){ Object.assign(state,m.state); render(); }
    if(m.type==="licenseResult"){ document.getElementById("lic-status").textContent=m.message; if(m.tier){state.tier=m.tier;render();} }
  });
  render();
})();
</script>
</body>
</html>`;
}

module.exports = { renderPanelHtml };
