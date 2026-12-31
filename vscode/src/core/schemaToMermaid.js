"use strict";

/**
 * Pure-JS SQL DDL & OpenAPI 3.x -> Mermaid erDiagram / sequenceDiagram converters.
 * Addresses JetBrains DBE-268 (200+ votes) & API architecture documentation workflows.
 */
const { parseJsonSafe } = require("./safeJson");

function sanitizeId(raw) {
  return String(raw || "entity").replace(/[^A-Za-z0-9_]/g, "_").replace(/^(\d)/, "t_$1");
}

function sqlDdlToErDiagram(sql) {
  const src = String(sql || "");
  const tblRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[`"\[]?[A-Za-z0-9_]+[`"\]]?\.)?[`"\[]?([A-Za-z0-9_]+)[`"\]]?\s*\(([\s\S]*?)\)\s*;/gi;
  const out = ["erDiagram"];
  const rels = [];
  let m;
  let count = 0;
  while ((m = tblRe.exec(src)) !== null) {
    count++;
    const tbl = sanitizeId(m[1]);
    const body = m[2];
    const parts = [];
    let cur = "";
    let depth = 0;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      if (ch === "," && depth === 0) { if (cur.trim()) parts.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());

    out.push(`  ${tbl} {`);
    for (const part of parts) {
      const fkM = part.match(/FOREIGN\s+KEY\s*\([`"\[]?([A-Za-z0-9_]+)[`"\]]?\)\s*REFERENCES\s+(?:[`"\[]?[A-Za-z0-9_]+[`"\]]?\.)?[`"\[]?([A-Za-z0-9_]+)[`"\]]?/i);
      if (fkM) {
        rels.push(`  ${sanitizeId(fkM[2])} ||--o{ ${tbl} : "${sanitizeId(fkM[1])}"`);
        continue;
      }
      if (/^(?:PRIMARY\s+KEY|UNIQUE|CHECK|CONSTRAINT)\b/i.test(part)) continue;
      const cm = part.match(/^[`"\[]?([A-Za-z0-9_]+)[`"\]]?\s+([A-Za-z0-9_]+)/);
      if (!cm) continue;
      const col = sanitizeId(cm[1]);
      const type = cm[2].toUpperCase();
      const flags = [];
      if (/\bPRIMARY\s+KEY\b/i.test(part)) flags.push("PK");
      const refM = part.match(/\bREFERENCES\s+(?:[`"\[]?[A-Za-z0-9_]+[`"\]]?\.)?[`"\[]?([A-Za-z0-9_]+)[`"\]]?/i);
      if (refM) {
        flags.push("FK");
        rels.push(`  ${sanitizeId(refM[1])} ||--o{ ${tbl} : "${col}"`);
      }
      if (/\bUNIQUE\b/i.test(part)) flags.push("UK");
      out.push(`    ${type} ${col}${flags.length ? " " + flags.join(",") : ""}`);
    }
    out.push("  }");
  }
  if (count === 0) throw new Error("no_create_table_found");
  for (const r of rels) out.push(r);
  return out.join("\n");
}

function resolveLocalSchemaRef(ref, schemaSet) {
  const m = String(ref || "").match(/^#\/components\/schemas\/([^/]+)$/);
  if (!m) return null;
  const target = m[1].replace(/~1/g, "/").replace(/~0/g, "~");
  return schemaSet.has(target) ? target : null;
}

function openApiToErDiagram(rawJson) {
  const doc = typeof rawJson === "string" ? parseJsonSafe(rawJson) : rawJson;
  const schemas = (doc && doc.components && doc.components.schemas) || {};
  const names = Object.keys(schemas);
  if (names.length === 0) throw new Error("no_openapi_schemas_found");
  const schemaSet = new Set(names);
  const out = ["erDiagram"];
  const rels = [];
  const emittedPairs = new Set();
  const emittedSelf = new Set();
  for (const name of names) {
    const ent = sanitizeId(name);
    const props = (schemas[name] && schemas[name].properties) || {};
    out.push(`  ${ent} {`);
    for (const [pk, pv] of Object.entries(props)) {
      const prop = pv || {};
      const ref = prop.$ref || (prop.items && prop.items.$ref) || "";
      const fieldId = sanitizeId(pk);
      let unresolved = false;
      if (ref) {
        const resolved = resolveLocalSchemaRef(ref, schemaSet);
        if (resolved) {
          const tgt = sanitizeId(resolved);
          if (ent === tgt) {
            const selfKey = `${ent}:${fieldId}`;
            if (!emittedSelf.has(selfKey)) {
              emittedSelf.add(selfKey);
              rels.push(`  ${ent} ||--o{ ${tgt} : "${fieldId}"`);
            }
          } else {
            const reverseKey = `${tgt}->${ent}`;
            const fwdKey = `${ent}->${tgt}`;
            // Dedupe/normalize cyclic A <-> B pairs while preserving distinct multi-FKs in one direction
            if (!emittedPairs.has(reverseKey)) {
              emittedPairs.add(fwdKey);
              rels.push(`  ${ent} ||--o{ ${tgt} : "${fieldId}"`);
            }
          }
        } else {
          unresolved = true;
        }
      }
      const pType = prop.type ? String(prop.type).toUpperCase() : (ref ? (unresolved ? "UNRESOLVED_REF" : "REF") : "ANY");
      out.push(`    ${pType} ${fieldId}`);
    }
    out.push("  }");
  }
  for (const r of rels) out.push(r);
  return out.join("\n");
}

function openApiToSequenceDiagram(rawJson) {
  const doc = typeof rawJson === "string" ? parseJsonSafe(rawJson) : rawJson;
  const paths = (doc && doc.paths) || {};
  const keys = Object.keys(paths);
  if (keys.length === 0) throw new Error("no_openapi_paths_found");
  const out = ["sequenceDiagram", "  participant Client", "  participant API"];
  for (const p of keys.slice(0, 20)) {
    const methods = paths[p] || {};
    for (const m of Object.keys(methods)) {
      const lm = m.toLowerCase();
      if (!["get", "post", "put", "patch", "delete"].includes(lm)) continue;
      const op = methods[m] || {};
      const status = Object.keys(op.responses || {})[0] || "200";
      out.push(`  Client->>API: ${m.toUpperCase()} ${p}`);
      out.push(`  API-->>Client: HTTP ${status}`);
    }
  }
  return out.join("\n");
}

module.exports = { sqlDdlToErDiagram, openApiToErDiagram, openApiToSequenceDiagram };
