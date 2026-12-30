"use strict";

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stripDangerousKeys(obj, depth) {
  if (depth > 64) throw new Error("json_depth_exceeded");
  if (Array.isArray(obj)) return obj.map((item) => stripDangerousKeys(item, depth + 1));
  if (!isPlainObject(obj)) return obj;
  const clean = Object.create(null);
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    clean[key] = stripDangerousKeys(obj[key], depth + 1);
  }
  return Object.assign({}, clean);
}

function parseJsonSafe(raw, options) {
  const opts = options || {};
  const maxBytes = typeof opts.maxBytes === "number" ? opts.maxBytes : 1024 * 1024;
  if (typeof raw !== "string") throw new Error("json_input_not_string");
  if (Buffer.byteLength(raw, "utf8") > maxBytes) throw new Error("json_payload_too_large");
  return stripDangerousKeys(JSON.parse(raw), 0);
}

module.exports = { isPlainObject, parseJsonSafe };
