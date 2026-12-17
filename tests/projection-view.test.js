const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Ejecuta las specs reales con un DOM mínimo, sin arrancar Electron ni los listeners del panel.
function panel() {
  const root = path.join(__dirname, "..", "renderer", "panel");
  const source = ["util.js", "core.js", "model.js", "popup.js"].map(file => {
    const src = fs.readFileSync(path.join(root, file), "utf8");
    return file === "popup.js" ? src.split("// ── Datos y ajustes")[0] + "\n" + src.match(/^const fmtDay = .+$/m)[0] : src;
  }).join("\n");
  const element = () => ({ children: [], attrs: {}, setAttribute(k, v) { this.attrs[k] = v; },
    appendChild(child) { this.children.push(child); }, append(child) { this.children.push(child); },
    addEventListener() {}, getComputedTextLength() { return 10; } });
  const document = { getElementById: element, createElementNS: element, createElement: element };
  return new Function("document", `${source}\nreturn { ui, windowSpec, weekSpec, setModel: value => { model = value; } };`)(document);
}

const HOUR = 3600000, WEEK = 7 * 24 * HOUR;
const reset = new Date(2026, 10, 17).getTime();
function cycle(end, until = end) {
  const pts = [];
  for (let ts = end - WEEK, value = 0; ts <= until; ts += HOUR, value += 0.2) pts.push([ts, value]);
  return ["seven_day", end, pts.at(-1)[1], pts];
}
function draw(spec) {
  const host = { appendChild() {}, append() {} };
  spec.draw(host); // Incluye banda, trayectoria y superposición real; detecta errores de ejecución.
}

test("panel: Plan semanal incluye plan en tabla y leyenda, también en semanas pasadas", () => {
  const p = panel();
  const current = cycle(reset, reset - 3 * 24 * HOUR);
  p.setModel({ now: reset - 3 * 24 * HOUR, weeklyLog: [cycle(reset - 2 * WEEK), cycle(reset - WEEK), current] });
  p.ui.projMode = "plan";
  for (const back of [0, 1]) {
    p.ui.weekBack = back;
    const spec = p.weekSpec();
    assert(spec.rows.some(row => row[0] === "Plan · al reinicio"));
    assert(spec.rows.some(row => row[1] === "~0% (0–0 %)"));
    assert(spec.legend.some(item => item.text.startsWith("Plan de la semana")));
    draw(spec);
  }
  p.ui.projMode = "now";
  assert(!p.weekSpec().rows.some(row => row[0].startsWith("Plan")));
  draw(p.weekSpec());
});

test("panel: Plan de ventana incluye inicio, banda y uso real sin forecast guardado", () => {
  const p = panel(), start = reset - 5 * HOUR, now = reset - 3 * HOUR;
  p.setModel({ now, blocks: [], samples: [{ ts: start, value: 0, resetsAt: reset }, { ts: now, value: 20, resetsAt: reset }],
    state: { status: "connected", utilization: 20, resetsAt: reset, updatedAt: now } });
  p.ui.projMode = "plan";
  const spec = p.windowSpec();
  assert(spec.rows.some(row => row[0] === "Plan · inicio" && row[1].endsWith("0 %")));
  assert(spec.rows.some(row => row[0] === "Plan · al reinicio"));
  assert(spec.legend.some(item => item.text.startsWith("Plan de la ventana")));
  assert.match(spec.caption, /Sin historial previo/);
  draw(spec);
  p.ui.projMode = "now";
  assert(!p.windowSpec().rows.some(row => row[0].startsWith("Plan")));
  draw(p.windowSpec());
});

test("panel: modo «ambas» en la semana muestra plan y proyección actual a la vez", () => {
  const p = panel(), now = reset - 3 * 24 * HOUR;
  p.setModel({ now, weeklyLog: [cycle(reset - 2 * WEEK), cycle(reset - WEEK), cycle(reset, now)] });
  p.ui.projMode = "both";
  const spec = p.weekSpec();
  assert(spec.rows.some(row => row[0] === "Plan · al reinicio"));
  assert(spec.rows.some(row => /^(Límite|Reinicio) ·/.test(row[0]) && row[1].endsWith("(proyección)")));
  assert(spec.legend.some(item => item.cls.includes("plan") && item.text.startsWith("Plan de la semana")));
  assert(spec.legend.some(item => !item.cls.includes("plan") && item.cls.startsWith("dashed") && item.text === "Proyección"));
  assert.equal(spec.legend.filter(item => item.cls.startsWith("band-key")).length, 1, "«Ambas» dibuja una sola banda");
  assert(!spec.legend.some(item => item.cls.startsWith("band-key") && item.cls.includes("plan")), "la banda que queda es la de la proyección actual");
  draw(spec);
  // «actual» y «completa» muestran cada una solo la suya.
  p.ui.projMode = "now";
  assert(!p.weekSpec().legend.some(item => item.text.startsWith("Plan")));
  p.ui.projMode = "plan";
  const only = p.weekSpec();
  assert(!only.legend.some(item => item.text === "Proyección"));
  assert(!only.legend.some(item => item.text === "Uso"), "«Completa» no muestra el uso real");
  assert(only.rows.every(row => row[0].startsWith("Plan")), "«Completa» solo lista el plan");
  draw(only);
});

test("panel: modo «ambas» en la ventana muestra plan y proyección actual a la vez", () => {
  const p = panel(), start = reset - 5 * HOUR, now = reset - 3 * HOUR;
  p.setModel({ now, blocks: [], samples: [{ ts: start, value: 0, resetsAt: reset }, { ts: now, value: 20, resetsAt: reset }],
    state: { status: "connected", utilization: 20, rate: 10, resetsAt: reset, updatedAt: now } });
  p.ui.projMode = "both";
  const spec = p.windowSpec();
  assert(spec.rows.some(row => row[0] === "Plan · inicio"));
  assert(spec.legend.some(item => item.cls.includes("plan") && item.text.startsWith("Plan de la ventana")));
  assert(spec.legend.some(item => !item.cls.includes("plan") && item.cls.startsWith("dashed") && item.text === "Proyección"));
  assert(!spec.legend.some(item => item.cls.startsWith("band-key") && item.cls.includes("plan")), "«Ambas» no dibuja la banda del plan");
  draw(spec);
  p.ui.projMode = "now";
  assert(!p.windowSpec().legend.some(item => item.text.startsWith("Plan")));
  p.ui.projMode = "plan";
  const only = p.windowSpec();
  assert(!only.legend.some(item => item.text === "Proyección"));
  assert(!only.legend.some(item => item.text === "Uso"), "«Completa» no muestra el uso real");
  assert(only.rows.every(row => /^Plan|\(plan\)$/.test(row[0])), "«Completa» solo lista el plan");
  draw(only);
  p.ui.projMode = "both";
  assert(p.windowSpec().legend.some(item => item.text === "Uso"), "«Ambas» sí muestra el uso real");
});
