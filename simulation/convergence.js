// node convergence.js --write сохраняет сравнение шагов в convergence.csv.
// Для каждого объёма и шага берём одни и те же точки Холтона с 1 по 1024.
"use strict";
const { Worker, isMainThread, parentPort } = require("node:worker_threads");
const { countThrows, serialize, generateData } = require("./tables.js");
const fs = require("node:fs");
const path = require("node:path");

const volumes = [100, 135, 170, 175, 180, 205];
const stepMs = [2, 1, 0.5];
const total = 1024,
  batch = 64;

if (!isMainThread) {
  parentPort.on("message", ({ ml, dt_ms, offset }) => {
    const row = countThrows(ml, batch, { dt: dt_ms / 1000 }, offset);
    parentPort.postMessage({ ...row, dt_ms, offset });
  });
} else {
  const rows = volumes.flatMap((ml) =>
    stepMs.map((dt_ms) => ({
      ml,
      dt_ms,
      throws: 0,
      bottom_after_one_turn: 0,
      wins: 0,
      pct: 0,
      first_win: 0,
      steps: 0,
      wins_384: 0,
    })),
  );
  // Короткие блоки распределяют нагрузку даже при разных шагах интегрирования.
  const jobs = [];
  for (let offset = 0; offset < total; offset += batch)
    for (const { ml, dt_ms } of rows) jobs.push({ ml, dt_ms, offset });
  let remaining = jobs.length;
  const workers = Math.min(
    20,
    require("node:os").availableParallelism(),
    Math.max(1, Math.floor(Number(process.env.FLIP_WORKERS) || 20)),
  );
  for (let i = 0; i < workers; i++) {
    const worker = new Worker(__filename);
    function next() {
      if (jobs.length) worker.postMessage(jobs.shift());
      else worker.terminate();
    }
    worker.on("message", (part) => {
      const row = rows.find((r) => r.ml === part.ml && r.dt_ms === part.dt_ms);
      for (const key of ["throws", "wins", "bottom_after_one_turn", "steps"])
        row[key] += part[key];
      if (part.offset < 384) row.wins_384 += part.wins;
      if (part.first_win && (!row.first_win || part.first_win < row.first_win))
        row.first_win = part.first_win;
      next();
      if (--remaining === 0) {
        for (const r of rows) {
          if (r.throws !== total) throw Error("Неполная серия");
          r.pct = ((100 * r.wins) / total).toFixed(4);
        }
        const csv = serialize(rows, Object.keys(rows[0]));
        if (process.argv.includes("--write")) {
          fs.writeFileSync(path.join(__dirname, "convergence.csv"), csv);
          generateData();
        } else process.stdout.write(csv);
      }
    });
    next();
  }
}
