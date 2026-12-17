// Persistencia en disco (userData): historial/modelo y ajustes. Se escribe con retardo para no machacar el disco.
const fs = require("fs");
const path = require("path");
const { app } = require("electron");

const dataFile = service => path.join(app.getPath("userData"), service === "codex" ? "usage-data-codex.json" : "usage-data.json");
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");

// Etiqueta del ícono: hasta 3 caracteres, tal como se escriben, sin caracteres de control ni de dirección.
const cleanTag = v => typeof v === "string" ? Array.from(v.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "").trim()).slice(0, 3).join("") : "";

const DEFAULT_SETTINGS = { showAccountTag: false, accountTag: "", tagDx: -0.5, tagDy: -0.5, tagScale: 1, tagAlpha: 0.7, shape: "donut", mode: "pace", alpha: 0.7, pollSeconds: 20, scope: "window", projMode: "now", service: "claude", source: "claude-code", priority: "oauth", connectPrompted: false, alerts: true, numScale: 1, numDx: 0, numDy: 0, remoteUrl: "", remoteUrlOnline: "", remoteToken: "", updateCheck: true, notifiedUpdates: [], updateChannel: "", lastVersion: "", updateSummary: null };

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) { return fallback; }
}
function writeJson(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file);      // escritura atómica: un corte no deja el archivo a medias
  } catch (e) { console.error("no se pudo guardar", file, e.message); }
}
// `source` solo admite estos valores; los ajustes de la app antigua traen otros (p. ej. "extension") y se descartan.
const SOURCES = ["claude-code", "web", "remote", "oauth", "auto"];
const PRIORITIES = ["oauth", "claude-code", "web"];      // en «auto»: cuál se consulta primero
function sanitizeSettings(s) {
  s = { ...s, projMode: ["now", "plan", "both"].includes(s.projMode) ? s.projMode : "now", showAccountTag: s.showAccountTag === true, accountTag: cleanTag(s.accountTag) };
  for (const [key, min, max, fallback] of [
    ["tagDx", -0.5, 0.5, -0.5], ["tagDy", -0.5, 0.5, -0.5],
    ["tagScale", 0.5, 1.6, 1], ["tagAlpha", 0.15, 1, 0.7],
    ["numDx", -0.3, 0.3, 0], ["numDy", -0.3, 0.3, 0],
    ["numScale", 0.5, 1.6, 1], ["alpha", 0.15, 1, 0.7]
  ]) s[key] = Number.isFinite(Number(s[key])) ? Math.min(max, Math.max(min, Number(s[key]))) : fallback;
  return s;
}
function loadSettings() {
  const s = { ...DEFAULT_SETTINGS, ...readJson(settingsFile(), {}) };
  if (!["claude", "codex"].includes(s.service)) s.service = DEFAULT_SETTINGS.service;
  if (!SOURCES.includes(s.source)) s.source = DEFAULT_SETTINGS.source;
  if (s.scope !== "week") s.scope = "window";
  if (!PRIORITIES.includes(s.priority)) s.priority = DEFAULT_SETTINGS.priority;
  return sanitizeSettings(s);
}
const saveSettings = s => writeJson(settingsFile(), sanitizeSettings(s));
const loadData = service => readJson(dataFile(service), null);
const saveData = (d, service) => writeJson(dataFile(service), d);
module.exports = { loadSettings, saveSettings, loadData, saveData, DEFAULT_SETTINGS, sanitizeSettings };
