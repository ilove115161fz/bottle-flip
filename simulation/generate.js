"use strict";

const fs = require("node:fs");
const path = require("node:path");
const here = (...segments) => path.join(__dirname, ...segments);
const experiment = (name) => here("..", "experiment", name);
const volumes = [100, 135, 180];
const throws = 50;

// Границы интервала Уилсона в процентах для графика эксперимента.
function observation(ml, model) {
  const rows = fs
    .readFileSync(experiment(ml + "ml-timestamps.csv"), "utf8")
    .trim()
    .split(/\r?\n/);
  const result = rows.shift().split(";").indexOf("Результат");
  const first = rows.slice(0, throws).map((line) => line.split(";")[result]);
  if (
    first.length !== throws ||
    first.some((value) => !["Неудача", "Успех"].includes(value))
  )
    throw Error("Проверьте разметку серии " + ml + " мл");
  const wins = first.filter((value) => value === "Успех").length;
  const p = wins / throws,
    z = 1.96,
    denominator = 1 + (z * z) / throws;
  const center = (p + (z * z) / (2 * throws)) / denominator;
  const margin =
    (z * Math.sqrt((p * (1 - p)) / throws + (z * z) / (4 * throws ** 2))) /
    denominator;
  return {
    ml,
    throws,
    wins,
    pct: (100 * wins) / throws,
    model: model.pct,
    minus: ((p - center + margin) * 100).toFixed(5),
    plus: ((center + margin - p) * 100).toFixed(5),
  };
}

function peak(rows) {
  if (!rows.length) throw Error("Нет данных для поиска максимума");
  return rows.reduce((best, row) => (row.wins > best.wins ? row : best));
}

// Палитра графиков в PDF берётся из тех же переменных, что и в браузере.
function writePalette() {
  const css = fs.readFileSync(here("style.css"), "utf8");
  const palette = ["ink", "teal", "mist", "rust"].map((name) => {
    const match = css.match(
      new RegExp("--" + name + ":\\s*#([0-9a-fA-F]{6})\\b"),
    );
    if (!match) throw Error("Ожидается шестизначный цвет --" + name);
    return "\\definecolor{" + name + "}{HTML}{" + match[1].toUpperCase() + "}";
  });
  fs.writeFileSync(here("..", "palette.tex"), palette.join("\n") + "\n");
}

function formatPoint({ ml, wins, throws }) {
  return `{ ml: ${ml}, wins: ${wins}, throws: ${throws} }`;
}

// При file:// браузер может запретить fetch. Обычный script работает и без сервера.
function writeChart(scan, extended, points) {
  const lines = [
    "// Создано командой node scan.js --data. Исправляйте исходные таблицы.",
    "const SCAN = [",
    ...scan.map(({ ml, pct }) => `  [${ml}, ${pct}],`),
    "];",
    "",
    "const RESULTS = {",
    `  main: ${formatPoint(peak(scan))},`,
    `  extended: ${formatPoint(peak(extended))},`,
    `  checkedVolumes: ${extended.length},`,
    "  experiment: [",
    ...points.map((point) => `    ${formatPoint(point)},`),
    "  ],",
    "};",
    "",
  ];
  fs.writeFileSync(here("scan-data.js"), lines.join("\n"));
}

module.exports = function generateData(readRows, serialize) {
  const scan = readRows("scan.csv");
  const extended = readRows("validation.csv").filter(
    (row) => row.scenario === "extended",
  );
  const points = volumes.map((ml) => {
    const model = scan.find((row) => row.ml === ml);
    if (!model) throw Error(`В scan.csv нет расчёта для ${ml} мл`);
    return observation(ml, model);
  });
  writePalette();
  writeChart(scan, extended, points);
  fs.writeFileSync(
    experiment("comparison.csv"),
    serialize(points, [
      "ml",
      "throws",
      "wins",
      "pct",
      "model",
      "minus",
      "plus",
    ]),
  );
};
