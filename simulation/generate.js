"use strict";

const fs = require("node:fs");
const path = require("node:path");
const here = (...segments) => path.join(__dirname, ...segments);
const experiment = (name) => here("..", "experiment", name);
const volumes = [100, 135, 180];
const initialSize = 50;

function loadAdditional() {
  const [header, ...rows] = fs
    .readFileSync(experiment("additional.csv"), "utf8")
    .trim()
    .split(/\r?\n/);
  if (header !== "video,ml,throws,wins")
    throw Error("Проверьте заголовок additional.csv");
  const counts = new Map();
  for (const row of rows) {
    const [ml, throws, wins] = row.split(",").slice(1).map(Number);
    if (
      !volumes.includes(ml) ||
      counts.has(ml) ||
      !Number.isInteger(throws) ||
      !Number.isInteger(wins) ||
      throws < 1 ||
      wins < 0 ||
      wins > throws
    )
      throw Error("Проверьте строку additional.csv " + row);
    counts.set(ml, { throws, wins });
  }
  if (counts.size !== volumes.length)
    throw Error("Отсутствует повторная серия");
  return counts;
}

// Интервал Уилсона для любой длины серии.
function observation(wins, throws) {
  const p = wins / throws,
    z = 1.96,
    denominator = 1 + (z * z) / throws;
  const center = (p + (z * z) / (2 * throws)) / denominator;
  const margin =
    (z * Math.sqrt((p * (1 - p)) / throws + (z * z) / (4 * throws ** 2))) /
    denominator;
  return {
    throws,
    wins,
    pct: (100 * wins) / throws,
    minus: ((p - center + margin) * 100).toFixed(5),
    plus: ((center + margin - p) * 100).toFixed(5),
  };
}

function comparison(ml, model, extra) {
  const rows = fs
    .readFileSync(experiment(ml + "ml-timestamps.csv"), "utf8")
    .trim()
    .split(/\r?\n/);
  const result = rows.shift().split(";").indexOf("Результат");
  const outcomes = rows.map((line) => line.split(";")[result]);
  if (
    outcomes.length < initialSize ||
    outcomes.some((value) => !["Неудача", "Успех"].includes(value))
  )
    throw Error("Проверьте разметку серии " + ml + " мл");

  const wins = (series) => series.filter((value) => value === "Успех").length;
  const initial = observation(
    wins(outcomes.slice(0, initialSize)),
    initialSize,
  );
  // Полная первая запись уже содержит первые 50 попыток.
  const fullWins = wins(outcomes);
  const total = observation(
    fullWins + extra.wins,
    outcomes.length + extra.throws,
  );
  return {
    ml,
    ...initial,
    model: model.pct,
    original_throws: outcomes.length,
    original_wins: fullWins,
    new_throws: extra.throws,
    new_wins: extra.wins,
    total_throws: total.throws,
    total_wins: total.wins,
    total_pct: total.pct,
    total_minus: total.minus,
    total_plus: total.plus,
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
  const additional = loadAdditional();
  const points = volumes.map((ml) => {
    const model = scan.find((row) => row.ml === ml);
    if (!model) throw Error(`В scan.csv нет расчёта для ${ml} мл`);
    return comparison(ml, model, additional.get(ml));
  });
  writePalette();
  const totals = points.map(({ ml, total_wins, total_throws }) => ({
    ml,
    wins: total_wins,
    throws: total_throws,
  }));
  writeChart(scan, extended, totals);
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
      "original_throws",
      "original_wins",
      "new_throws",
      "new_wins",
      "total_throws",
      "total_wins",
      "total_pct",
      "total_minus",
      "total_plus",
    ]),
  );
};
