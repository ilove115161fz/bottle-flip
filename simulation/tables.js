"use strict";
const fs = require("node:fs");
const path = require("node:path");
const Flip = require("./model.js");

const columns = [
  "ml",
  "throws",
  "bottom_after_one_turn",
  "wins",
  "pct",
  "first_win",
  "steps",
];
const file = (name) => path.join(__dirname, name);

// Для сканирования и контрольных серий действуют одни и те же правила подсчёта.
function countThrows(ml, throws, options, offset = 0) {
  const stats = {
    ml,
    throws,
    bottom_after_one_turn: 0,
    wins: 0,
    first_win: 0,
    steps: 0,
  };
  const mean = { ...Flip.launch, ...options.mean };
  for (let i = offset + 1; i <= offset + throws; i++) {
    const shot = Flip.sample(i, mean, options.scale);
    const result = Flip.simulate(ml, shot, options, false);
    if (result.win) {
      stats.wins++;
      if (!stats.first_win) stats.first_win = i;
    }
    if (result.hit.firstTouchOnBottomAfterOneTurn)
      stats.bottom_after_one_turn++;
    stats.steps += result.steps;
  }
  stats.pct = ((100 * stats.wins) / throws).toFixed(4);
  return stats;
}

function serialize(rows, keys) {
  return (
    [
      keys.join(","),
      ...rows.map((row) => keys.map((key) => row[key]).join(",")),
    ].join("\n") + "\n"
  );
}

// Столбцы числовых таблиц определяем по заголовкам, а не по порядку полей.
function readRows(name) {
  const [header, ...lines] = fs
    .readFileSync(file(name), "utf8")
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  const keys = header.split(",");
  for (const key of columns)
    if (!keys.includes(key)) throw Error("Нет поля " + key + " в " + name);
  return lines.map((line) => {
    const cells = line.split(",");
    const row = Object.fromEntries(
      keys.map((key, i) => [
        key,
        key === "scenario" ? cells[i] : Number(cells[i]),
      ]),
    );
    if (!columns.every((key) => Number.isFinite(row[key])))
      throw Error("Ошибочная строка в " + name + ": " + line);
    return row;
  });
}
function publish(name, rows, write) {
  const keys = name === "validation.csv" ? ["scenario", ...columns] : columns;
  const csv = serialize(rows, keys);
  if (!write) {
    process.stdout.write(csv);
    return;
  }
  fs.writeFileSync(file(name), csv);
  generateData();
}

module.exports = { countThrows, readRows, serialize, publish, generateData };
function generateData() {
  require("./generate.js")(readRows);
}
