// Codex guarda sus límites en sesiones locales; solo se leen, sin sesión ni red.
const fs = require("fs");
const os = require("os");
const path = require("path");

const codexHome = () => process.env.USAGE_MONITOR_CODEX_HOME || process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
function feedError() { const e = new Error("Todavía no hay límites de uso de Codex. Usa una sesión de Codex en este equipo y vuelve a actualizar."); e.kind = "nofeed"; return e; }
function parseWindow(w, now) {
  if (!w || typeof w.used_percent !== "number" || !Number.isFinite(w.used_percent)) return null;
  const resetsAt = typeof w.resets_at === "number" && Number.isFinite(w.resets_at) ? w.resets_at * 1000 : null;
  if (resetsAt !== null && resetsAt <= now) return null;
  return { utilization: Math.max(0, Math.min(100, w.used_percent)), resetsAt };
}
// Último token_count con límites: se saltan líneas rotas y eventos sin rate_limits.
function parseFeed(text, now = Date.now()) {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    let data;
    try { data = JSON.parse(lines[i]); } catch (_) { continue; }
    const p = data && data.type === "event_msg" && data.payload;
    if (!p || p.type !== "token_count" || !p.rate_limits || typeof p.rate_limits !== "object" || Array.isArray(p.rate_limits)) continue;
    // Otros cupos (p. ej. limit_id "premium") llegan con primary y secondary en null: no dicen nada de la ventana, se sigue buscando atrás.
    const rl = p.rate_limits;
    if (!(rl.primary && typeof rl.primary === "object") && !(rl.secondary && typeof rl.secondary === "object")) continue;
    const primary = parseWindow(p.rate_limits.primary, now);
    const secondary = parseWindow(p.rate_limits.secondary, now);
    const weekly = secondary ? [{ key: "seven_day", ...secondary }] : [];
    return primary ? { ...primary, idle: false, weekly } : { utilization: 0, resetsAt: null, idle: true, weekly };
  }
  throw feedError();
}
function dirs(dir, pattern) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && pattern.test(d.name)).map(d => d.name).sort().reverse(); }
  catch (_) { return []; }
}
// Se recorren fechas de nuevas a antiguas, sin enumerar todos los archivos del árbol.
function* sessionDays(root) {
  for (const y of dirs(root, /^\d{4}$/))
    for (const m of dirs(path.join(root, y), /^\d{2}$/))
      for (const d of dirs(path.join(root, y, m), /^\d{2}$/)) yield path.join(root, y, m, d);
}
function readTail(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size, start = Math.max(0, size - 1024 * 1024);
    const buf = Buffer.alloc(size - start);
    const bytes = fs.readSync(fd, buf, 0, buf.length, start);
    const text = buf.toString("utf8", 0, bytes);
    return start ? text.slice(text.indexOf("\n") + 1) : text;
  } finally { fs.closeSync(fd); }
}
function readFeed(home = codexHome(), now = Date.now()) {
  const candidates = [];
  let days = 0;
  // Acotado a 14 carpetas de fecha; no se recorre todo el historial en cada sondeo.
  for (const dir of sessionDays(path.join(home, "sessions"))) {
    try {
      for (const name of fs.readdirSync(dir)) {
        if (!/^rollout-.*\.jsonl$/.test(name)) continue;
        try {
          const file = path.join(dir, name), stat = fs.statSync(file);
          if (stat.isFile()) candidates.push({ file, mtime: stat.mtimeMs });
        } catch (_) { /* la sesión pudo desaparecer */ }
      }
    } catch (_) { /* carpeta inaccesible */ }
    if (++days >= 14) break;
  }
  candidates.sort((a, b) => b.mtime - a.mtime);
  for (const { file } of candidates.slice(0, 64)) {
    try { return parseFeed(readTail(file), now); } catch (_) { /* archivo incompleto o aún sin límites */ }
  }
  throw feedError();
}
module.exports = { readFeed, parseFeed, codexHome };
