"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const F = require("./model.js");
const shots = require("./throws.json");
const read = (name) =>
  fs
    .readFileSync(path.join(__dirname, name), "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n");
function parse(text) {
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const names = head.split(",");
  return lines.map((line) => {
    const fields = line.split(",");
    assert.equal(fields.length, names.length);
    return Object.fromEntries(
      names.map((k, i) => [
        k,
        ["file", "outcome"].includes(k) ? fields[i] : Number(fields[i]),
      ]),
    );
  });
}
function csv(rows) {
  const header = Object.keys(rows[0]);
  return (
    [header, ...rows.map((row) => header.map((key) => row[key]))]
      .map((line) => line.join(","))
      .join("\n") + "\n"
  );
}
const key = (r) => r.id + "/" + r.az;
const limit = F.defaults.dt * 1000;
function summarize(rows) {
  const result = [];
  const groups = [...new Set(shots.map((s) => s.ml))].sort((a, b) => a - b);
  const times = [...new Set(rows.map((r) => r.dt_ms))].sort((a, b) => b - a);
  assert(times.includes(limit));
  assert.equal(rows.length, shots.length * 8 * times.length);
  for (const ml of groups) {
    let previous;
    for (const dt_ms of times) {
      const group = rows.filter((r) => r.ml === ml && r.dt_ms === dt_ms);
      const byPair = new Map(group.map((r) => [key(r), r]));
      const fragments = shots.filter((s) => s.ml === ml).length;
      assert.equal(group.length, 8 * fragments);
      assert.equal(byPair.size, group.length);
      for (const r of group) {
        const shot = shots[r.id - 1];
        assert.equal(shot.ml, ml);
        assert.equal(shot.file, r.file);
        assert(F.azimuths(r.id).some((a) => +a.toFixed(4) === r.az));
        assert.equal(r.success, +(r.outcome === "success"));
        assert(!r.success || r.bottom_after_one_turn);
      }
      const sum = (fn) => group.reduce((s, r) => s + fn(r), 0);
      const wins = sum((r) => r.success);
      const pct = (100 * wins) / group.length;
      result.push({
        ml,
        dt_ms,
        fragments,
        throws: group.length,
        bottom_after_one_turn: sum((r) => r.bottom_after_one_turn),
        wins,
        unfinished: sum((r) => +(r.outcome === "unstable")),
        pct: +pct.toFixed(5),
        change_pp: previous ? +(pct - previous.pct).toFixed(5) : "",
        different: previous
          ? sum((r) => +(r.success !== previous.byPair.get(key(r)).success))
          : "",
        angle_error_deg: +(
          sum((r) => Math.abs(r.model_angle - r.video_angle)) / group.length
        ).toFixed(5),
      });
      previous = { byPair, pct };
    }
  }
  return result;
}
module.exports = { read, parse, csv, summarize, limit, shots };
