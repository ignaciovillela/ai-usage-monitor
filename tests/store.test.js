const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

// store.js lee electron.app.getPath: se simula con un módulo mínimo para probar loadSettings sin Electron.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "um-store-"));
const Module = require("module");
const load = Module._load;
Module._load = function (request, ...rest) { return request === "electron" ? { app: { getPath: () => dir } } : load.call(this, request, ...rest); };
const store = require("../src/store");

test("ajustes heredados con source desconocido vuelven al valor por defecto y conservan el resto", () => {
  fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ source: "extension", shape: "pie2", alpha: 0.65 }));
  const s = store.loadSettings();
  assert.equal(s.source, "claude-code");
  assert.equal(s.shape, "pie2");
  assert.equal(s.alpha, 0.65);
});
test("source válido se respeta", () => {
  fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ source: "web" }));
  assert.equal(store.loadSettings().source, "web");
});
test("source «auto» y su prioridad se respetan; una prioridad inválida vuelve a la cuenta de Claude Code primero", () => {
  fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ source: "auto", priority: "claude-code" }));
  const s = store.loadSettings();
  assert.equal(s.source, "auto");
  assert.equal(s.priority, "claude-code");
  fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ source: "auto", priority: "otra" }));
  assert.equal(store.loadSettings().priority, "oauth");
});
test("etiqueta: apagada por defecto, respeta mayúsculas y minúsculas, con límites", () => {
  fs.writeFileSync(path.join(dir, "settings.json"), "{}");
  let s = store.loadSettings();
  assert.equal(s.showAccountTag, false); assert.equal(s.accountTag, "");
  assert.equal(s.tagDx, -.5); assert.equal(s.tagDy, -.5);
  store.saveSettings({ showAccountTag: true, accountTag: " aBcDe\n\u202e", tagDx: -9, tagDy: 9, tagScale: 99, tagAlpha: -1 });
  s = store.loadSettings();
  assert.equal(s.showAccountTag, true); assert.equal(s.accountTag, "aBc");
  assert.equal(s.tagDx, -.5); assert.equal(s.tagDy, .5);
  assert.equal(s.tagScale, 1.6); assert.equal(s.tagAlpha, .15);
  s = store.sanitizeSettings({ tagDx: NaN, tagDy: Infinity, tagScale: "mal", tagAlpha: undefined });
  assert.equal(s.tagDx, -.5); assert.equal(s.tagDy, -.5);
  assert.equal(s.tagScale, 1); assert.equal(s.tagAlpha, .7);
});

test("service válido se respeta; ausente o inválido usa Claude", () => {
  for (const service of [undefined, "otro", "claude", "codex"]) {
    store.saveSettings({ service, source: "web" });
    const s = store.loadSettings();
    assert.equal(s.service, service === "codex" ? "codex" : "claude");
    assert.equal(s.source, "web");
  }
});
test("historial por servicio conserva el archivo heredado de Claude", () => {
  store.saveData({ samples: [1], state: { lastNotifiedThreshold: 80 } });
  store.saveData({ samples: [2] }, "codex");
  assert.deepEqual(store.loadData("claude"), { samples: [1], state: { lastNotifiedThreshold: 80 } });
  assert.deepEqual(store.loadData("codex"), { samples: [2] });
  assert.ok(fs.existsSync(path.join(dir, "usage-data.json")));
  assert.ok(fs.existsSync(path.join(dir, "usage-data-codex.json")));
});

test("projMode: «now» por defecto, acepta now/plan/both y descarta lo inválido", () => {
  store.saveSettings({});
  assert.equal(store.loadSettings().projMode, "now");
  for (const mode of ["plan", "both", "now"]) {
    store.saveSettings({ ...store.loadSettings(), projMode: mode });
    assert.equal(store.loadSettings().projMode, mode);
  }
  store.saveSettings({ ...store.loadSettings(), projMode: "otra" });
  assert.equal(store.loadSettings().projMode, "now");
});
