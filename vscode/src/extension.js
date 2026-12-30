"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vscode = require("vscode");
const { extractMermaidBlocks, lintMermaid, renderMermaidToSvg, renderHtmlArchitecturePack } = require("./core/mermaidEngine");
const { sqlDdlToErDiagram, openApiToErDiagram, openApiToSequenceDiagram } = require("./core/schemaToMermaid");
const { verifyLicenseToken, resolveEntitlements } = require("./core/license");
const { renderPanelHtml } = require("./webview/panelHtml");

function getEnt() {
  const tok = vscode.workspace.getConfiguration("zeromermaid").get("licenseToken", "");
  return resolveEntitlements(verifyLicenseToken(tok));
}

function getDiagramText(doc) {
  const text = doc.getText();
  if (doc.fileName.toLowerCase().endsWith(".md")) {
    const blocks = extractMermaidBlocks(text);
    return blocks[0] ? { code: blocks[0].code, startLine: blocks[0].startLine } : { code: "", startLine: 1 };
  }
  return { code: text, startLine: 1 };
}

function attachPreview(webview, doc) {
  const nonce = crypto.randomBytes(16).toString("base64");
  const cfg = vscode.workspace.getConfiguration("zeromermaid");
  const maxW = cfg.get("maxExportWidth", 1200);
  const maxH = cfg.get("maxExportHeight", 900);
  const { code, startLine } = getDiagramText(doc);
  const lint = lintMermaid(code, { startLine });
  let curSvg = renderMermaidToSvg(code, { theme: "dark", maxWidth: maxW, maxHeight: maxH });

  webview.options = { enableScripts: true, localResourceRoots: [] };
  webview.html = renderPanelHtml({
    nonce,
    initialState: { title: path.basename(doc.fileName), svg: curSvg, findings: lint.findings, tier: getEnt().tier },
  });

  webview.onDidReceiveMessage(async (msg) => {
    const ent = getEnt();
    if (msg.type === "rerender") {
      curSvg = renderMermaidToSvg(code, { theme: msg.theme, maxWidth: msg.maxW, maxHeight: msg.maxH });
      webview.postMessage({ type: "update", state: { svg: curSvg, findings: lint.findings, tier: ent.tier } });
    } else if (msg.type === "copySvg") {
      await vscode.env.clipboard.writeText(curSvg);
      vscode.window.showInformationMessage("ZeroMermaid: Offline SVG copied.");
    } else if (msg.type === "exportCapped") {
      if (!ent.cappedBatchExport) return vscode.window.showWarningMessage("ZeroMermaid Team (€79/yr) unlocks size-capped SVG/HTML export.");
      const out = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(doc.fileName + ".capped.html") });
      if (out) fs.writeFileSync(out.fsPath, renderHtmlArchitecturePack(path.basename(doc.fileName), [{ title: path.basename(doc.fileName), code }], { theme: msg.theme, maxWidth: msg.maxW, maxHeight: msg.maxH }), "utf8");
    } else if (msg.type === "saveLicense") {
      const res = verifyLicenseToken(msg.token);
      if (!res.valid) return webview.postMessage({ type: "licenseResult", message: `Invalid: ${res.reason}` });
      await vscode.workspace.getConfiguration("zeromermaid").update("licenseToken", String(msg.token).trim(), vscode.ConfigurationTarget.Global);
      webview.postMessage({ type: "licenseResult", message: `Active: ${res.tier.toUpperCase()}`, tier: res.tier });
    }
  });
}

function activate(context) {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider("liebreich.zeromermaidViewer", {
      openCustomDocument(uri) { return { uri, dispose() {} }; },
      async resolveCustomEditor(doc, panel) {
        const textDoc = await vscode.workspace.openTextDocument(doc.uri);
        attachPreview(panel.webview, textDoc);
      },
    }),
    vscode.commands.registerCommand("zeromermaid.preview", () => {
      const ed = vscode.window.activeTextEditor;
      if (!ed) return;
      const panel = vscode.window.createWebviewPanel("zeromermaid.preview", `ZeroMermaid: ${path.basename(ed.document.fileName)}`, vscode.ViewColumn.Beside, { enableScripts: true });
      attachPreview(panel.webview, ed.document);
    }),
    vscode.commands.registerCommand("zeromermaid.sqlToErd", async () => {
      if (!getEnt().sqlAndOpenApiGenerators) return vscode.window.showWarningMessage("ZeroMermaid Team (€79/yr) unlocks SQL DDL -> erDiagram.");
      const ed = vscode.window.activeTextEditor;
      if (!ed) return;
      const erd = sqlDdlToErDiagram(ed.document.getText());
      const doc = await vscode.workspace.openTextDocument({ language: "mermaid", content: erd });
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
    }),
    vscode.commands.registerCommand("zeromermaid.openApiToDiagram", async () => {
      if (!getEnt().sqlAndOpenApiGenerators) return vscode.window.showWarningMessage("ZeroMermaid Team (€79/yr) unlocks OpenAPI -> ERD/Sequence.");
      const ed = vscode.window.activeTextEditor;
      if (!ed) return;
      const mode = await vscode.window.showQuickPick(["erDiagram", "sequenceDiagram"], { placeHolder: "Select Mermaid output" });
      if (!mode) return;
      const out = mode === "sequenceDiagram" ? openApiToSequenceDiagram(ed.document.getText()) : openApiToErDiagram(ed.document.getText());
      const doc = await vscode.workspace.openTextDocument({ language: "mermaid", content: out });
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
    }),
    vscode.commands.registerCommand("zeromermaid.exportCapped", () => vscode.commands.executeCommand("zeromermaid.preview")),
    vscode.commands.registerCommand("zeromermaid.activateLicense", async () => {
      const tok = await vscode.window.showInputBox({ prompt: "Paste offline ZeroMermaid Ed25519 JWT", password: true });
      if (!tok) return;
      const res = verifyLicenseToken(tok);
      if (!res.valid) return vscode.window.showErrorMessage(`Invalid license: ${res.reason}`);
      await vscode.workspace.getConfiguration("zeromermaid").update("licenseToken", tok.trim(), vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage(`ZeroMermaid active: ${res.tier.toUpperCase()}`);
    })
  );
}

function deactivate() {}
module.exports = { activate, deactivate };
