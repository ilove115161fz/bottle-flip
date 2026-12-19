// node scan.js > repeat.csv — независимая проверка без перезаписи данных.
// node scan.js --write — обновить таблицу и данные интерфейса.
// node scan.js --data — только обновить данные из уже рассчитанных таблиц.
"use strict";
const {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} = require("node:worker_threads");
const F = require("./model.js");
const { countThrows, publish, generateData } = require("./tables.js");
if (isMainThread) {
  if (process.argv[2] === "--data") {
    generateData();
    return;
  }
  const write = process.argv[2] === "--write";
  const n = write ? 384 : Number(process.argv[2] || 384),
    step = Number(process.argv[3] || 10),
    p = JSON.parse(process.argv[4] || "{}");
  const special = write || process.argv.length === 2;
  const cap = p.cap || F.defaults.cap;
  const range = (a, b, h) =>
    Array.from({ length: Math.floor((b - a) / h) + 1 }, (_, i) => a + h * i);
  const volumes = p.volumes || [
    ...new Set(
      special
        ? [
            ...range(0, cap, 20),
            ...range(120, 400, 10),
            ...range(135, 235, 5),
            cap,
          ]
        : [...range(0, cap, step), cap],
    ),
  ];
  if (!volumes.length) throw Error("Пустой список объёмов");
  const rows = [],
    jobs = volumes.slice();
  const size = Math.min(
    jobs.length,
    20,
    require("node:os").availableParallelism(),
  );
  let done = 0;
  for (let j = 0; j < size; j++) {
    const w = new Worker(__filename, { workerData: { n, p } });
    const next = () =>
      jobs.length ? w.postMessage(jobs.shift()) : w.terminate();
    w.on("message", (r) => {
      rows.push(r);
      if (++done === volumes.length) {
        publish(
          "scan.csv",
          rows.sort((a, b) => a.ml - b.ml),
          write,
        );
      }
      next();
    });
    next();
  }
} else {
  const { n, p } = workerData;
  parentPort.on("message", (ml) =>
    parentPort.postMessage(countThrows(ml, n, p)),
  );
}
