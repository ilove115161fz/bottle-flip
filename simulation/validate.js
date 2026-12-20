"use strict";
// Сравнение с результатами повторного расчёта всех пар для опубликованных пределов.
const { read, parse, csv, summarize, limit } = require("./tables.js");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const data = parse(read("trials.csv"));
const main = data.filter((r) => r.dt_ms === limit);
const validation = [...new Set(main.map((r) => r.file))].map((file) => {
  const group = main.filter((r) => r.file === file);
  const wins = group.reduce((n, r) => n + r.success, 0);
  return {
    file,
    ml: group[0].ml,
    dt_ms: limit,
    fragments: group.length / 8,
    throws: group.length,
    wins,
    pct: +((100 * wins) / group.length).toFixed(5),
  };
});
if (process.argv[2] === "--write") {
  fs.writeFileSync(__dirname + "/validation.csv", csv(validation));
} else {
  assert.equal(read("validation.csv"), csv(validation));
  if (process.argv[2]) {
    const rows = parse(
      fs.readFileSync(process.argv[2], "utf8").replace(/^\uFEFF/, ""),
    );
    summarize(rows);
    const reference = rows.length === main.length ? main : data;
    assert.equal(rows.length, reference.length);
    for (const [i, r] of rows.entries())
      assert.deepEqual(r, reference[i], "Расхождение в строке " + (i + 2));
    console.log("Совпали все строки расчёта (" + rows.length + ").");
  }
}
