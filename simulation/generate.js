"use strict";
const { read, parse, csv, summarize, limit, shots } = require("./tables.js");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const results = read("../experiment/results.tex");
const experiment = Array.from(
  results.matchAll(
    /^\\seriesrow(?:\[.*?\])?\{(\d+)\}\{[^}]+\}\{[^}]+\}\{(\d+)\/(\d+)\}/gm,
  ),
  (m) => ({ ml: +m[1], wins: +m[2], throws: +m[3] }),
);
const summary = summarize(parse(read("trials.csv")));
const main = summary.filter((r) => r.dt_ms === limit);
assert.deepEqual(
  experiment.map((r) => r.ml),
  main.map((r) => r.ml),
);
const scan = main.map(({ change_pp, different, ...row }) => row);
const sources = {
  "scan.csv": csv(scan),
  "convergence.csv": csv(summary),
  "scan-data.js":
    "// Файл собирается командой node generate.js\nconst shots = [\n" +
    shots.map((s) => "  " + JSON.stringify(s)).join(",\n") +
    "\n];\nconst RESULTS = " +
    JSON.stringify({ limit, scan, experiment, summary }, null, 2) +
    ";\n",
};
for (const [name, data] of Object.entries(sources)) {
  if (process.argv.includes("--check"))
    assert(read(name) === data, "Обновите " + name);
  else fs.writeFileSync(path.join(__dirname, name), data);
}
