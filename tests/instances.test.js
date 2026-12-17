const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const inst = require("../src/instances");

function sandbox(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "um-inst-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const appData = path.join(root, "appData");
  fs.mkdirSync(path.join(appData, "AI Usage Monitor"), { recursive: true });
  return { appData, file: path.join(root, "reg", "instances.json"), root };
}

test("instancias: sin registro solo existe la principal", t => {
  const { appData, file } = sandbox(t);
  const items = inst.list(appData, file);
  assert.deepEqual(items.map(i => [i.id, i.name, !!i.main]), [["main", "Principal", true]]);
});

test("instancias: clonar crea carpeta, ajustes sin lo propio, etiqueta y registro; los números no se repiten", t => {
  const { appData, file } = sandbox(t);
  const settings = { service: "codex", shape: "ring", remoteToken: "enc:secreto", notifiedUpdates: ["x"], showAccountTag: false };
  const a = inst.create({ appData, name: "  Trabajo  ", settings, file });
  assert.equal(a.id, "AI Usage Monitor 2");
  assert.equal(a.name, "Trabajo");
  const saved = JSON.parse(fs.readFileSync(path.join(a.dataDir, "settings.json"), "utf8"));
  assert.equal(saved.service, "codex"); assert.equal(saved.shape, "ring");
  assert.equal(saved.showAccountTag, true); assert.equal(saved.accountTag, "Tra");
  assert(!("remoteToken" in saved) && !("notifiedUpdates" in saved), "no hereda el token ni los avisos");
  const b = inst.create({ appData, name: "", settings, file });
  assert.equal(b.id, "AI Usage Monitor 3"); assert.equal(b.name, "3");
  assert.deepEqual(inst.list(appData, file).map(i => i.name), ["Principal", "Trabajo", "3"]);
});

test("instancias: copiar historial es opcional y solo copia los archivos de historial", t => {
  const { appData, file } = sandbox(t);
  const main = path.join(appData, "AI Usage Monitor");
  fs.writeFileSync(path.join(main, "usage-data.json"), '{"a":1}');
  fs.writeFileSync(path.join(main, "usage-data-codex.json"), '{"b":2}');
  fs.writeFileSync(path.join(main, "settings.json"), '{"remoteToken":"enc:x"}');
  const sin = inst.create({ appData, name: "a", settings: {}, file });
  assert(!fs.existsSync(path.join(sin.dataDir, "usage-data.json")));
  const con = inst.create({ appData, name: "b", settings: {}, copyFrom: main, file });
  assert.equal(fs.readFileSync(path.join(con.dataDir, "usage-data.json"), "utf8"), '{"a":1}');
  assert.equal(fs.readFileSync(path.join(con.dataDir, "usage-data-codex.json"), "utf8"), '{"b":2}');
  assert(!JSON.parse(fs.readFileSync(path.join(con.dataDir, "settings.json"), "utf8")).remoteToken, "los ajustes no se copian del origen sino de lo recibido");
});

test("instancias: descubre carpetas «AI Usage Monitor N» creadas a mano y las numera sin chocar", t => {
  const { appData, file } = sandbox(t);
  const manual = path.join(appData, "AI Usage Monitor 2");
  fs.mkdirSync(manual); fs.writeFileSync(path.join(manual, "settings.json"), "{}");
  fs.mkdirSync(path.join(appData, "AI Usage Monitor 7"));                 // vacía: no es una instancia
  fs.mkdirSync(path.join(appData, "AI Usage Monitor Codex"));            // otro nombre: se ignora
  assert.deepEqual(inst.list(appData, file).map(i => i.id), ["main", "AI Usage Monitor 2"]);
  assert.equal(inst.create({ appData, name: "x", settings: {}, file }).id, "AI Usage Monitor 3");
});

test("instancias: un registro manipulado no puede apuntar fuera de appData ni a carpetas con otra forma", t => {
  const { appData, file, root } = sandbox(t);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify([
    { name: "x", dataDir: path.join(root, "otra", "AI Usage Monitor 2") },
    { name: "y", dataDir: path.join(appData, "Documentos") },
    { name: "z", dataDir: "/etc" }, { name: "w" }, null, "texto"
  ]));
  assert.deepEqual(inst.list(appData, file).map(i => i.id), ["main"]);
  assert.equal(inst.unregister(appData, "../Documentos", file), false);
  assert.equal(inst.isCloneDir(appData, "/etc"), false);
  fs.writeFileSync(file, "{rota");
  assert.deepEqual(inst.list(appData, file).map(i => i.id), ["main"]);
});

test("instancias: quitar del registro no borra datos", t => {
  const { appData, file } = sandbox(t);
  const a = inst.create({ appData, name: "a", settings: {}, file });
  assert.equal(inst.unregister(appData, a.id, file), true);
  assert(fs.existsSync(a.dataDir), "los datos siguen ahí");
  assert.equal(inst.unregister(appData, "main", file), false);
  assert.equal(inst.unregister(appData, "AI Usage Monitor", file), false);
});

test("instancias: nombres sin caracteres de control y de hasta 24 caracteres", () => {
  assert.equal(inst.cleanName(" a\u202eb\n"), "ab");
  assert.equal(inst.cleanName("x".repeat(40)).length, 24);
  assert.equal(inst.cleanName(5), "");
});

test("instancias: detecta si hay un proceso vivo con la carpeta", t => {
  const { appData } = sandbox(t);
  const dir = path.join(appData, "AI Usage Monitor 2");
  fs.mkdirSync(dir);
  assert.equal(inst.isRunning(dir), false);
  fs.symlinkSync(`host-${process.pid}`, path.join(dir, "SingletonLock"));
  assert.equal(inst.isRunning(dir), true);
  fs.rmSync(path.join(dir, "SingletonLock"));
  fs.symlinkSync("host-99999999", path.join(dir, "SingletonLock"));
  assert.equal(inst.isRunning(dir), false);
});

test("instancias: cómo se lanza otra instancia según plataforma", () => {
  const dataDir = "/d/AI Usage Monitor 2";
  const mac = inst.launchSpec({ platform: "darwin", packaged: true, execPath: "/x", appPath: "/x", dataDir, bundle: "/b/AI Usage Monitor 2.app" });
  assert.deepEqual(mac, { command: "/usr/bin/open", args: ["-a", "/b/AI Usage Monitor 2.app", "--env", `USAGE_MONITOR_DATA=${dataDir}`], env: null });
  const win = inst.launchSpec({ platform: "win32", packaged: true, execPath: "C:\\App\\AI Usage Monitor.exe", appPath: "x", dataDir });
  assert.deepEqual(win, { command: "C:\\App\\AI Usage Monitor.exe", args: [], env: { USAGE_MONITOR_DATA: dataDir } });
  const dev = inst.launchSpec({ platform: "darwin", packaged: false, execPath: "/n/electron", appPath: "/repo", dataDir });
  assert.deepEqual(dev, { command: "/n/electron", args: ["/repo"], env: { USAGE_MONITOR_DATA: dataDir } });
});

test("instancias: renombrar y marcar «abrir juntas», también la principal", t => {
  const { appData, file } = sandbox(t);
  const a = inst.create({ appData, name: "a", settings: {}, file });
  assert.equal(inst.update(appData, a.id, { name: "  Codex  ", autoOpen: true }, file).name, "Codex");
  assert.equal(inst.update(appData, "main", { name: "Claude" }, file).name, "Claude");
  assert.equal(inst.update(appData, "main", { autoOpen: true }, file).autoOpen, true);
  const items = inst.list(appData, file);
  assert.deepEqual(items.map(i => [i.name, i.autoOpen]), [["Claude", true], ["Codex", true]]);
  assert.equal(inst.update(appData, "main", { name: "" }, file).name, "Principal", "nombre vacío en la principal vuelve al de siempre");
  assert.equal(inst.update(appData, a.id, { name: "" }, file).name, "Codex", "una clonada no puede quedar sin nombre");
  assert.equal(inst.update(appData, "AI Usage Monitor 9", { name: "x" }, file), null);
  assert.equal(inst.update(appData, "../x", { name: "x" }, file), null);
});

test("instancias: renombrar una carpeta descubierta a mano la registra", t => {
  const { appData, file } = sandbox(t);
  const dir = path.join(appData, "AI Usage Monitor 2");
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, "settings.json"), "{}");
  assert.equal(inst.update(appData, "AI Usage Monitor 2", { name: "Codex" }, file).name, "Codex");
  assert.deepEqual(inst.readRegistry(file).map(e => e.name), ["Codex"]);
});

test("instancias: las marcadas se abren juntas solo si la que arranca también está marcada", t => {
  const { appData, file } = sandbox(t);
  const a = inst.create({ appData, name: "a", settings: {}, file });
  const b = inst.create({ appData, name: "b", settings: {}, file });
  const main = path.join(appData, "AI Usage Monitor");
  assert.deepEqual(inst.companions(appData, main, file), [], "nada marcado: cada una se abre sola");
  inst.update(appData, "main", { autoOpen: true }, file); inst.update(appData, a.id, { autoOpen: true }, file);
  assert.deepEqual(inst.companions(appData, main, file).map(i => i.name), ["a"]);
  assert.deepEqual(inst.companions(appData, a.dataDir, file).map(i => i.id), ["main"]);
  assert.deepEqual(inst.companions(appData, b.dataDir, file), [], "una sin marcar no arrastra a las demás");
});

test("instancias: una copia propia se reconoce por el nombre de su paquete", () => {
  const exe = "/Users/x/Applications/Instancias de AI Usage Monitor/AI Usage Monitor 3.app/Contents/MacOS/AI Usage Monitor";
  assert.equal(inst.copyNumber(exe), 3);
  assert.equal(inst.copyNumber("/Applications/AI Usage Monitor.app/Contents/MacOS/AI Usage Monitor"), null);
  assert.equal(inst.copyNumber("/Applications/AI Usage Monitor dev.app/Contents/MacOS/AI Usage Monitor"), null);
  assert.equal(inst.copyNumber("/Users/x/electron"), null);
  assert.equal(inst.bundlePath("/d/AI Usage Monitor 2", "/b"), "/b/AI Usage Monitor 2.app");
});
