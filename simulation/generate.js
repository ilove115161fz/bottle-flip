"use strict";

const fs = require("node:fs");
const path = require("node:path");
const here = (...segments) => path.join(__dirname, ...segments);

// Таблица отчёта содержит два счёта по записям и итог для каждого объёма.
// Для графика берём только итог, проверив его по обеим записям.
function readExperiment() {
  const tex = fs.readFileSync(here("..", "experiment", "results.tex"), "utf8");
  const rows = tex
    .replace(/%.*$/gm, "")
    .matchAll(
      /\\seriesrow(?:\[[^\]]*\])?\s*\{(\d+)\}\s*\{(\d+)\/(\d+)\}\s*\{(\d+)\/(\d+)\}\s*\{(\d+)\/(\d+)\}/g,
    );
  const points = [];
  for (const row of rows) {
    const [ml, w1, n1, w2, n2, wins, throws] = row.slice(1).map(Number);
    if (
      !n1 ||
      !n2 ||
      w1 > n1 ||
      w2 > n2 ||
      w1 + w2 !== wins ||
      n1 + n2 !== throws
    )
      throw Error("Проверьте сумму по двум записям для " + ml + " мл");
    points.push({ ml, wins, throws });
  }
  if (
    points.length !== 3 ||
    new Set(points.map((point) => point.ml)).size !== 3
  )
    throw Error(
      "В results.tex ожидаются три строки \\seriesrow с разными объёмами",
    );
  return points;
}

function peak(rows) {
  if (!rows.length) throw Error("Нет данных для поиска максимума");
  return rows.reduce((best, row) => (row.wins > best.wins ? row : best));
}

// Палитра графиков в теории берётся из тех же переменных, что и в браузере.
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

module.exports = function generateData(readRows) {
  const scan = readRows("scan.csv");
  const extended = readRows("validation.csv").filter(
    (row) => row.scenario === "extended",
  );
  const points = readExperiment();
  writePalette();
  writeChart(scan, extended, points);
};
