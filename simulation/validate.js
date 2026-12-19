// node validate.js > check.csv для сравнения или node validate.js --write для обновления.
// Дополнительные серии отделяют влияние измерений от численных и физических допущений.
"use strict";
const { Worker, isMainThread, parentPort } = require("node:worker_threads");
const F = require("./model.js");
const { readRows, countThrows, publish } = require("./tables.js");
const control = [
  100, 120, 125, 130, 132, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143,
  144, 145, 150, 155, 160, 180, 210, 240, 260, 290, 300, 305, 310, 315, 320,
  325, 330, 335, 340, 350, 400,
];
const measured = [
  100,
  ...Array.from({ length: 18 }, (_, i) => 130 + i),
  180,
  ...Array.from({ length: 9 }, (_, i) => 316 + i),
];
const isLimit = (name) => /^(low|high)/.test(name);
const scenarios = {
  base: {},
  lowHeight: { height: 231 },
  highHeight: { height: 233 },
  lowMass: { mb: 0.0264, cap: F.fullGrams - 26.4 },
  highMass: { mb: 0.0266, cap: F.fullGrams - 26.6 },
  lowFoot: { b: 0.023 },
  highFoot: { b: 0.025 },
  dt: { dt: 0.001 },
  mesh: { nx: 9 },
  dense: { nx: 12 },
  bounce: { e: 0.25 },
  friction: { mu: 0.25 },
  spin: { spin: 1 },
  toss: { mean: { w: 15 } },
  extended: {},
};
function extendedVolumes() {
  const best = readRows("scan.csv").sort(
    (a, b) => b.wins - a.wins || a.ml - b.ml,
  );
  const set = new Set([100, 135, 180]);
  // Включаем окрестности предварительных максимумов и все равные результаты на границе первой двадцатки.
  for (const centre of [136, 324])
    for (let i = -4; i <= 4; i++) set.add(centre + i);
  for (const row of best)
    if (row.wins >= best[Math.min(19, best.length - 1)].wins) set.add(row.ml);
  return [...set].sort((a, b) => a - b);
}
if (isMainThread) {
  const write = process.argv[2] === "--write";
  const mode = write ? "all" : process.argv[2] || "all";
  const group = Object.keys(scenarios).filter(
    (s) =>
      mode === "all" ||
      (mode === "limits" && isLimit(s)) ||
      (mode === "checks" && s !== "extended") ||
      mode === s,
  );
  if (!group.length) throw Error("Неизвестный сценарий");
  const jobs = group.flatMap((name) =>
    (name === "extended"
      ? extendedVolumes()
      : isLimit(name)
        ? measured
        : control
    ).map((V) => [name, V]),
  );
  const size = Math.min(
    jobs.length,
    Number(process.env.FLIP_WORKERS) || 18,
    require("node:os").availableParallelism(),
  );
  const byScenario = new Map(group.map((s) => [s, []]));
  let active = size;
  for (let i = 0; i < size; i++) {
    const worker = new Worker(__filename);
    function next() {
      if (jobs.length) {
        worker.postMessage(jobs.shift());
        return;
      }
      worker.terminate();
      if (--active === 0) {
        const result = group.flatMap((name) =>
          byScenario.get(name).sort((a, b) => a.ml - b.ml),
        );
        publish("validation.csv", result, write);
      }
    }
    worker.on("message", (row) => {
      const rows = byScenario.get(row.scenario);
      rows.push(row);
      if (
        rows.length ===
        (isLimit(row.scenario) ? measured.length : control.length)
      )
        console.error(row.scenario, "готово");
      next();
    });
    next();
  }
} else {
  parentPort.on("message", ([name, V]) => {
    const p = scenarios[name],
      n = name === "extended" ? 4096 : isLimit(name) ? 2048 : 512;
    parentPort.postMessage({ scenario: name, ...countThrows(V, n, p) });
  });
}
