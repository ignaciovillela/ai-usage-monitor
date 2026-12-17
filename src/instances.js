// Instancias independientes de la app: cada una es el mismo programa con su propia carpeta de datos (historial, ajustes,
// sesión de claude.ai). Se abren a la vez porque Electron toma el bloqueo de instancia única por carpeta de datos.
// La instancia principal usa la carpeta de siempre; las clonadas, «AI Usage Monitor 2», «… 3», etc. El registro con sus
// nombres vive en un archivo compartido, para que todas las instancias vean la misma lista. Este módulo no depende de Electron.
const fs = require("fs");
const os = require("os");
const path = require("path");

const BASE_NAME = "AI Usage Monitor";
const CLONE_DIR = /^AI Usage Monitor (\d+)$/;      // única forma de carpeta que la app crea, abre o borra

const registryFile = () => process.env.USAGE_MONITOR_INSTANCES_FILE || path.join(process.env.USAGE_MONITOR_FEED_DIR || path.join(os.homedir(), ".ai-usage-monitor"), "instances.json");

const cleanName = v => typeof v === "string" ? Array.from(v.replace(/[\x00-\x1f\x7f-\x9f‪-‮⁦-⁩]/g, "").trim()).slice(0, 24).join("") : "";
const isCloneDir = (appData, dir) => typeof dir === "string" && path.dirname(dir) === appData && CLONE_DIR.test(path.basename(dir));

function readRegistry(file = registryFile()) {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(data) ? data.filter(e => e && typeof e.dataDir === "string") : [];
  } catch (_) { return []; }
}
function writeRegistry(list, file = registryFile()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list.map(({ name, dataDir, autoOpen }) => ({ name, dataDir, ...(autoOpen ? { autoOpen: true } : {}) })), null, 2) + "\n");
  fs.renameSync(tmp, file);      // escritura atómica: un corte no deja el registro a medias
}

// Lista completa: la principal, las registradas (solo carpetas con la forma permitida y dentro de appData) y las que ya
// existían en disco sin registro (p. ej. creadas a mano con un lanzador), con su número como nombre.
function list(appData, file = registryFile()) {
  const reg = readRegistry(file);
  const mainDir = path.join(appData, BASE_NAME), mainEntry = reg.find(e => e.dataDir === mainDir);
  const items = [{ id: "main", name: cleanName(mainEntry && mainEntry.name) || "Principal", dataDir: mainDir, main: true, autoOpen: !!(mainEntry && mainEntry.autoOpen) }];
  const seen = new Set([mainDir]);
  for (const e of reg) {
    if (!isCloneDir(appData, e.dataDir) || seen.has(e.dataDir)) continue;
    seen.add(e.dataDir);
    items.push({ id: path.basename(e.dataDir), name: cleanName(e.name) || CLONE_DIR.exec(path.basename(e.dataDir))[1], dataDir: e.dataDir, autoOpen: !!e.autoOpen });
  }
  let names = [];
  try { names = fs.readdirSync(appData); } catch (_) { /* sin carpeta de datos todavía */ }
  for (const name of names) {
    const m = CLONE_DIR.exec(name), dir = path.join(appData, name);
    if (!m || seen.has(dir) || !["settings.json", "usage-data.json"].some(f => fs.existsSync(path.join(dir, f)))) continue;
    seen.add(dir);
    items.push({ id: name, name: m[1], dataDir: dir, autoOpen: false });
  }
  return items.sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0) || Number(CLONE_DIR.exec(path.basename(a.dataDir))?.[1]) - Number(CLONE_DIR.exec(path.basename(b.dataDir))?.[1]));
}

// Siguiente número libre (desde 2): no choca con carpetas existentes ni con entradas registradas.
function nextNumber(appData, items) {
  const used = new Set(items.map(i => CLONE_DIR.exec(path.basename(i.dataDir))?.[1]).filter(Boolean).map(Number));
  let n = 2;
  while (used.has(n) || fs.existsSync(path.join(appData, `${BASE_NAME} ${n}`))) n++;
  return n;
}

// Settings de la copia: los de la instancia de origen (forma, servicio, fuente…) sin lo propio de cada instancia
// (token del servidor propio, cifrado con la clave de la app; avisos ya mostrados) y con una etiqueta para distinguirla en el Dock.
const OWN_KEYS = ["remoteToken", "notifiedUpdates", "updateSummary", "lastVersion", "moveDeclined", "loginConfigured", "reapplyLogin"];
function cloneSettings(source, label) {
  const s = { ...source };
  for (const key of OWN_KEYS) delete s[key];
  return { ...s, showAccountTag: true, accountTag: Array.from(label).slice(0, 3).join(""), connectPrompted: true };
}

// Crea la carpeta de la copia (con sus ajustes y, si se pide, el historial) y la registra. No la abre.
function create({ appData, name, settings, copyFrom = null, file = registryFile() }) {
  const items = list(appData, file);
  const n = nextNumber(appData, items);
  const dataDir = path.join(appData, `${BASE_NAME} ${n}`);
  const label = cleanName(name) || String(n);
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dataDir, "settings.json"), JSON.stringify(cloneSettings(settings, label)));
  if (copyFrom) {
    for (const f of ["usage-data.json", "usage-data-codex.json"]) {
      try { fs.copyFileSync(path.join(copyFrom, f), path.join(dataDir, f)); } catch (e) { if (e.code !== "ENOENT") throw e; }
    }
  }
  writeRegistry([...readRegistry(file), { name: label, dataDir }], file);
  return { id: path.basename(dataDir), name: label, dataDir };
}

// Cambia el nombre y/o «abrir juntas» de una instancia (también la principal); crea su entrada si solo existía en disco.
function update(appData, id, { name, autoOpen }, file = registryFile()) {
  const item = list(appData, file).find(i => i.id === id);
  if (!item) return null;
  const reg = readRegistry(file).filter(e => e.dataDir !== item.dataDir);
  const next = { name: item.main && item.name === "Principal" ? "" : item.name, dataDir: item.dataDir, autoOpen: item.autoOpen };
  if (name !== undefined) { const c = cleanName(name); next.name = c || (item.main ? "" : item.name); }
  if (autoOpen !== undefined) next.autoOpen = !!autoOpen;
  writeRegistry([...reg, next], file);
  return list(appData, file).find(i => i.id === id);
}

// Instancias que se abren junto con esta: solo si esta está marcada «abrir juntas»; devuelve las demás marcadas.
function companions(appData, currentDir, file = registryFile()) {
  const items = list(appData, file);
  const me = items.find(i => i.dataDir === currentDir);
  return me && me.autoOpen ? items.filter(i => i.autoOpen && i.dataDir !== currentDir) : [];
}

// Quita la entrada del registro (no borra datos). Devuelve false si no era una instancia clonada.
function unregister(appData, id, file = registryFile()) {
  const dir = path.join(appData, id);
  if (!isCloneDir(appData, dir)) return false;
  writeRegistry(readRegistry(file).filter(e => e.dataDir !== dir), file);
  return true;
}

// ¿Hay un proceso vivo con esta carpeta de datos? Chromium deja «SingletonLock» → «host-pid» mientras corre.
function isRunning(dataDir) {
  try {
    const pid = Number(/-(\d+)$/.exec(fs.readlinkSync(path.join(dataDir, "SingletonLock")))?.[1]);
    if (!pid) return false;
    process.kill(pid, 0);
    return true;
  } catch (e) { return e.code === "EPERM"; }
}

// Copia propia de la app para una instancia clonada (macOS): otro paquete .app con otro identificador, de modo que el Dock le da
// su propio ícono (fijable al lado del principal) en vez de sumarlo al final de las apps abiertas. Se nombra «AI Usage Monitor N.app»
// y, al arrancar con ese nombre, la copia usa sola la carpeta «AI Usage Monitor N» (sin variables de entorno).
const COPY_APP = /\/AI Usage Monitor (\d+)\.app\/Contents\/MacOS\/[^/]+$/;
const copyNumber = execPath => { const m = COPY_APP.exec(String(execPath).replace(/\\/g, "/")); return m ? Number(m[1]) : null; };
const bundlesDir = () => process.env.USAGE_MONITOR_BUNDLES || path.join(os.homedir(), "Applications", "Instancias de AI Usage Monitor");
const bundlePath = (dataDir, dir = bundlesDir()) => path.join(dir, `${path.basename(dataDir)}.app`);

// Cómo lanzar otra instancia. En macOS empaquetada se abre su copia con `open` (si ya corre, solo pasa al frente); en el resto,
// el mismo ejecutable con la carpeta de datos en el entorno.
function launchSpec({ platform, packaged, execPath, appPath, dataDir, bundle }) {
  if (platform === "darwin" && packaged && bundle) {
    return { command: "/usr/bin/open", args: ["-a", bundle, "--env", `USAGE_MONITOR_DATA=${dataDir}`], env: null };
  }
  return { command: execPath, args: packaged ? [] : [appPath], env: { USAGE_MONITOR_DATA: dataDir } };
}

module.exports = { update, companions, copyNumber, bundlesDir, bundlePath,  BASE_NAME, registryFile, cleanName, isCloneDir, readRegistry, list, nextNumber, cloneSettings, create, unregister, isRunning, launchSpec };
