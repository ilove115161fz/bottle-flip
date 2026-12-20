"use strict";
const assert = require("node:assert/strict");
const F = require("./model.js");
const shots = require("./throws.json");
// Независимость двух изолированных релаксаций от разбиения интервала.
for (const f of [F.defaults.pic, 2 * F.defaults.separation]) {
  const left = [0.00033, 0.00017, 0.001, 0.0005].reduce(
    (a, h) => a * (1 - F.relaxation(f, h)),
    1,
  );
  assert(Math.abs(left - (1 - f)) < 1e-12);
}
for (const ml of [0, F.defaults.cap]) {
  const r = F.simulate(ml, {}, {}, false);
  assert(Number.isFinite(r.hit.t) && r.drift < 1e-8);
}
for (const i of [3, 80, 150]) {
  const input = shots[i];
  const steps = new Set();
  for (const dt of [0.002, 0.001, 0.0005, 0.00025]) {
    const opts = { dt, az: ((i + 1) * 43.07764) % 72 };
    const r = F.simulate(input.ml, input, opts, false);
    assert(r.driveSteps > 0 && r.flightSteps > 0);
    assert(r.hit.t <= dt * r.flightSteps + 1e-8);
    assert(r.angleDrift < 1e-10 && r.drift < 1e-8);
    assert(r.peakGain < 1e-8 && r.touchEnergy <= r.releaseEnergy + 1e-8);
    assert(r.pressureMisses === 0 || r.maxDiv > F.defaults.divergenceTolerance);
    steps.add(r.flightSteps);
    if (dt === F.defaults.dt) {
      const replay = F.simulate(input.ml, input, opts, true);
      assert.equal(replay.outcome, r.outcome);
      assert.equal(replay.hit.th, r.hit.th);
      assert(replay.frames[0].t < 0 && replay.frames.some((f) => f.t === 0));
      assert(
        replay.frames.every(
          (f) => f.mx.length === 1488 && f.mz.length === 1488,
        ),
      );
    }
  }
  assert.equal(steps.size, 4);
}
console.log(
  "Проверены релаксация, разные шаги, баланс в полёте и воспроизведение бросков.",
);
