"use strict";
// Меняем только верхнюю границу шага, сохраняя пары (бросок, азимут).
const { read, parse, summarize, limit } = require("./tables.js");
const assert = require("node:assert/strict");
const summary = summarize(parse(read("trials.csv")));
const steps = [2, 1, 0.5, 0.25];
for (const { ml } of summary.filter((row) => row.dt_ms === limit)) {
  const rows = summary.filter((row) => row.ml === ml);
  assert.deepEqual(
    rows.map((row) => row.dt_ms),
    steps,
  );
  const delta = Math.max(...rows.slice(1).map((r) => Math.abs(r.change_pp)));
  console.log(
    ml + " мл, максимальное изменение " + delta.toFixed(2) + " п. п.",
  );
  assert(delta <= 2, "Превышен допуск 2 п. п.");
}
