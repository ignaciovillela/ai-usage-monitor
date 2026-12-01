const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load");

test("etiqueta superpuesta sin cambiar la geometría del ícono", () => {
  const { drawIcon } = load();
  for (const layout of ["rings", "donut", "pie1", "pie2", "pie3"]) {
    for (const size of [32, 128, 512]) {
      const calls = tag => {
        const log = [];
        const ctx = new Proxy({ measureText: () => ({ width: 1 }) }, {
          get: (o, k) => k in o ? o[k] : (...args) => log.push([k, ...args]),
          set: (o, k, v) => { log.push([k, v]); o[k] = v; return true; }
        });
        drawIcon(ctx, size, { usage: .5, elapsed: .3, color: "red", text: "42", layout, tag });
        return log;
      };
      const base = calls(""), tagged = calls("ABC");
      assert.deepEqual(tagged.slice(0, base.length), base);
      const labels = [];
      const ctx = new Proxy({ measureText: () => ({ width: 1 }), fillText: (...args) => labels.push(args) }, {
        get: (obj, key) => key in obj ? obj[key] : () => {}
      });
      drawIcon(ctx, size, { usage: .5, elapsed: .3, color: "red", text: "42", layout, tag: "ABC" });
      assert.equal(labels[0][0], "42"); assert.equal(labels[1][0], "ABC");
      assert(Math.abs(labels[0][2] - size * .535) < 1e-9);
      assert.deepEqual(labels[1].slice(1), [0, 0]);          // por defecto, en la esquina
      const moved = [];
      ctx.fillText = (...args) => moved.push(args);
      drawIcon(ctx, size, { text: "42", layout, tag: "ABC", tagStyle: { dx: .5, dy: .5 } });
      assert.equal(moved[1][1], size - 1);                    // ancho simulado = 1: no se sale del cuadro
      assert.equal(moved[1][2], size - Math.round(size * .15));
    }
  }
});
