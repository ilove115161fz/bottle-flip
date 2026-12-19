// node validate.js > check.csv для сравнения или node validate.js --write для обновления.
// Проверяем число бросков, шаг по времени и разрешение сетки.
"use strict";
const { Worker, isMainThread, parentPort } = require("node:worker_threads");
const F = require("./model.js");
const { readRows, countThrows, publish } = require("./tables.js");
const scenarios = {
  extended: { throws: 1024 },
  resolution7: { throws: 128, nx: 7 },
  resolution12: { throws: 128, nx: 12 },
  halfStep: { throws: 128, dt: 0.001 },
  reference: { throws: 128 },
};
const control = [100, 135, 160, 180, 185, 200, 220, 300];
function extendedVolumes() {
  const ranked = readRows("scan.csv").sort(
    (a, b) => b.wins - a.wins || a.ml - b.ml,
  );
  const set = new Set(control);
  for (const row of ranked) if (row.wins >= ranked[9].wins) set.add(row.ml);
  return [...set];
}
if (isMainThread) {
  const write = process.argv[2] === "--write";
  const group = Object.keys(scenarios);
  const jobs = group.flatMap((name) =>
    (name === "extended" ? extendedVolumes() : control).map((V) => [name, V]),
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
      next();
    });
    next();
  }
} else {
  parentPort.on("message", ([name, V]) => {
    const { throws, ...params } = scenarios[name];
    parentPort.postMessage({
      scenario: name,
      ...countThrows(V, throws, params),
    });
  });
}
