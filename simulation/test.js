"use strict";
const assert = require("node:assert/strict");
const { simulate, defaults } = require("./model.js");

// В полёте внутренние силы не нарушают параболу общего центра масс.
for (const ml of [0, 135, 220, defaults.cap]) {
  const shot = { w: 13.3 };
  const run = simulate(ml, shot);
  const start = run.frames[0];
  if (ml && ml < defaults.cap) {
    assert.equal(start.mx.length, 1488);
    assert.equal(new Set(start.mx).size, 31);
    assert.equal(new Set(start.mz).size, 48);
  } else assert.equal(start.mx.length, 0);
  assert(run.drift < 1e-8);
  assert.equal(run.outcome, simulate(ml, shot, {}, false).outcome);
  if (ml === 135) assert(run.win);
}

// Один и тот же набор частиц в полёте, в момент контакта и после него.
const side = simulate(135, { v: 5, w: 16.1 });
assert(side.frames.some((f) => f.t === side.hit.t));
for (const frame of side.frames) {
  assert.equal(frame.mx.length, 1488);
  assert.equal(frame.mz.length, 1488);
}
const last = side.frames.at(-1);
assert(Math.abs(Math.cos(last.th)) < 0.1);
// Проверяем нижнюю половину в лабораторной системе координат.
const lower = last.mx.filter(
  (x, i) => x * Math.sin(last.th) + last.mz[i] * Math.cos(last.th) < 0,
);
assert(lower.length > 0.98 * last.mx.length);
console.log("Проверки полёта, посадки и стекания воды пройдены.");

// Повторные серии при основном шаге должны воспроизвести обе исходные таблицы.
const { readRows } = require("./tables.js");
const scan = readRows("scan.csv");
const extended = readRows("validation.csv").filter(
  (r) => r.scenario === "extended",
);
const checks = readRows("convergence.csv");
const volumes = [100, 135, 170, 175, 180, 205];
assert.equal(checks.length, volumes.length * 3);
for (const ml of volumes) {
  const series = checks.filter((r) => r.ml === ml);
  assert.deepEqual(
    series.map((r) => r.dt_ms),
    [2, 1, 0.5],
  );
  for (const r of series) {
    assert.equal(r.throws, 1024);
    assert.equal(r.pct, Number(((100 * r.wins) / r.throws).toFixed(4)));
    assert(r.wins_384 <= r.wins && r.wins <= r.bottom_after_one_turn);
  }
  const base = series.find((r) => r.dt_ms === defaults.dt * 1000);
  const reference = extended.find((r) => r.ml === ml);
  for (const key of [
    "throws",
    "wins",
    "bottom_after_one_turn",
    "steps",
    "first_win",
  ])
    assert.equal(base[key], reference[key]);
  assert.equal(base.wins_384, scan.find((r) => r.ml === ml).wins);
}
console.log("Серии проверки шага согласуются с основными таблицами.");
