const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { parseFeed, readFeed, codexHome } = require("../src/providers/codex");
const now = 1800000000000;
const limits = { primary: { used_percent: 24, window_minutes: 300, resets_at: now / 1000 + 600 }, secondary: { used_percent: 44, window_minutes: 10080, resets_at: now / 1000 + 86400 } };
const line = rate_limits => JSON.stringify({ type: "event_msg", payload: { type: "token_count", rate_limits } });

test("Codex: convierte ventanas, usa el último evento con límites y omite líneas rotas", () => {
  const result = parseFeed([line({ primary: { ...limits.primary, used_percent: 1 } }), "{rota", line(limits), line(null), "null", "{incompleta"].join("\n"), now);
  assert.deepEqual(result, { utilization: 24, resetsAt: now + 600000, idle: false, weekly: [{ key: "seven_day", utilization: 44, resetsAt: now + 86400000 }] });
});
test("Codex: ventanas vencidas son inactivas; la semanal puede seguir activa", () => {
  assert.deepEqual(parseFeed(line({ ...limits, primary: { ...limits.primary, resets_at: now / 1000 } }), now), { utilization: 0, resetsAt: null, idle: true, weekly: [{ key: "seven_day", utilization: 44, resetsAt: now + 86400000 }] });
  assert.deepEqual(parseFeed(line({ primary: { used_percent: 12, resets_at: 1 }, secondary: { used_percent: 44, resets_at: 1 } }), now), { utilization: 0, resetsAt: null, idle: true, weekly: [] });
});
test("Codex: sin límites informa nofeed; datos inesperados no rompen el parseo", () => {
  for (const text of ["", "{rota", line(null), JSON.stringify({ type: "other", payload: { type: "token_count", rate_limits: limits } })]) assert.throws(() => parseFeed(text, now), e => e.kind === "nofeed" && /Codex/.test(e.message));
  assert.equal(parseFeed(line({ primary: { used_percent: "roto" } }), now).idle, true);
  assert.equal(parseFeed(line({ primary: { used_percent: 150 } }), now).utilization, 100);
});
test("Codex: fecha más reciente, archivos por mtime, respaldo sin límites y lectura de cola", t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "um-codex-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, "sessions", "2026", "12", "17");
  fs.mkdirSync(dir, { recursive: true });
  const oldDir = path.join(home, "sessions", "2026", "12", "16");
  fs.mkdirSync(oldDir);
  fs.writeFileSync(path.join(oldDir, "rollout-old.jsonl"), line({ primary: { ...limits.primary, used_percent: 99 } }));
  fs.utimesSync(path.join(oldDir, "rollout-old.jsonl"), 500, 500);
  const old = path.join(dir, "rollout-a.jsonl"), newest = path.join(dir, "rollout-b.jsonl"), empty = path.join(dir, "rollout-c.jsonl");
  fs.writeFileSync(old, line({ primary: { ...limits.primary, used_percent: 1 } }));
  fs.writeFileSync(newest, "x".repeat(2 * 1024 * 1024) + "\n" + line(limits) + "\n");
  fs.writeFileSync(empty, line(null));
  fs.utimesSync(old, 1000, 1000); fs.utimesSync(newest, 2000, 2000); fs.utimesSync(empty, 3000, 3000);
  assert.equal(readFeed(home, now).utilization, 24);
  // Una sesión de otra fecha puede haber recibido la escritura más reciente.
  fs.utimesSync(path.join(oldDir, "rollout-old.jsonl"), 4000, 4000);
  assert.equal(readFeed(home, now).utilization, 99);
  fs.rmSync(dir, { recursive: true });
  assert.equal(readFeed(home, now).utilization, 99);
  assert.throws(() => readFeed(path.join(home, "missing"), now), e => e.kind === "nofeed");
});
test("Codex: override de pruebas tiene prioridad sobre CODEX_HOME", () => {
  const prev = { home: process.env.CODEX_HOME, override: process.env.USAGE_MONITOR_CODEX_HOME };
  try {
    process.env.CODEX_HOME = "/tmp/codex-home"; delete process.env.USAGE_MONITOR_CODEX_HOME;
    assert.equal(codexHome(), "/tmp/codex-home");
    process.env.USAGE_MONITOR_CODEX_HOME = "/tmp/codex-test";
    assert.equal(codexHome(), "/tmp/codex-test");
  } finally {
    for (const [key, value] of [["CODEX_HOME", prev.home], ["USAGE_MONITOR_CODEX_HOME", prev.override]]) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
test("Codex: un evento de otro cupo (primary y secondary null) no oculta el último con ventanas", () => {
  const premium = line({ limit_id: "premium", primary: null, secondary: null });
  assert.deepEqual(parseFeed([line(limits), premium, premium].join("\n"), now), { utilization: 24, resetsAt: now + 600000, idle: false, weekly: [{ key: "seven_day", utilization: 44, resetsAt: now + 86400000 }] });
  assert.throws(() => parseFeed(premium, now), e => e.kind === "nofeed");
});
