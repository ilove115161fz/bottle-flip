// node scan.js [--check] > repeat.csv
const { Worker, isMainThread, parentPort } = require("node:worker_threads");
const F = require("./model.js"),
  data = require("./throws.json");
if (isMainThread) {
  const times = process.argv.includes("--check")
    ? [2, 1, 0.5, 0.25]
    : [F.defaults.dt * 1000];
  const jobs = [];
  for (const [i, p] of data.entries())
    for (const dt of times)
      for (const az of F.azimuths(i + 1)) jobs.push({ i, p, dt, az });
  const result = [];
  let count = jobs.length;
  for (
    let k = 0;
    k < Math.min(18, require("node:os").availableParallelism());
    k++
  ) {
    const worker = new Worker(__filename);
    function next() {
      if (jobs.length) worker.postMessage(jobs.shift());
      else worker.terminate();
    }
    worker.on("message", (r) => {
      result.push(r);
      next();
      if (--count % 1000 === 0) console.error(count);
      if (count === 0) {
        result.sort((a, b) => a.id - b.id || b.dt_ms - a.dt_ms || a.az - b.az);
        console.log(Object.keys(result[0]).join(","));
        for (const row of result) console.log(Object.values(row).join(","));
      }
    });
    next();
  }
} else {
  parentPort.on("message", ({ i, p, dt, az }) => {
    const r = F.simulate(p.ml, p, { dt: dt / 1000, az }, false);
    const deg = r.hit.th / F.rad;
    parentPort.postMessage({
      id: i + 1,
      file: p.file,
      ml: p.ml,
      dt_ms: dt,
      az: +az.toFixed(4),
      video_angle: p.theta.toFixed(3),
      model_angle: deg.toFixed(3),
      video_time: p.flight.toFixed(5),
      model_time: r.hit.t.toFixed(5),
      success: +r.win,
      bottom_after_one_turn: +r.hit.firstTouchOnBottomAfterOneTurn,
      outcome: r.outcome,
    });
  });
}
