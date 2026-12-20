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

// В Overleaf теория должна компилироваться без файлов из репозитория.
function updateTheory(scan) {
  const file = here("..", "theory", "theory.tex");
  const tex = fs.readFileSync(file, "utf8");
  const start = "% BEGIN SCAN";
  const end = "% END SCAN";
  const before = tex.indexOf(start);
  const after = tex.indexOf(end);
  if (
    before < 0 ||
    after <= before ||
    before !== tex.lastIndexOf(start) ||
    after !== tex.lastIndexOf(end)
  )
    throw Error("Проверьте границы блока SCAN в theory.tex");

  const css = fs.readFileSync(here("style.css"), "utf8");
  const palette = ["ink", "teal", "mist", "rust"].map((name) => {
    const match = css.match(
      new RegExp("--" + name + ":\\s*#([0-9a-fA-F]{6})\\b"),
    );
    if (!match) throw Error("Ожидается шестизначный цвет --" + name);
    return "\\definecolor{" + name + "}{HTML}{" + match[1].toUpperCase() + "}";
  });
  const coordinates = scan.map(({ ml, pct }) => `(${ml},${pct})`);
  const lines = [];
  for (let i = 0; i < coordinates.length; i += 6)
    lines.push("    " + coordinates.slice(i, i + 6).join(" "));

  const block = [
    start,
    ...palette,
    "\\newcommand{\\plotScan}{%",
    "  \\addplot[teal,thick,no marks] coordinates {",
    ...lines,
    "  };%",
    "}",
    end,
  ].join(tex.includes("\r\n") ? "\r\n" : "\n");
  const updated = tex.slice(0, before) + block + tex.slice(after + end.length);
  if (updated !== tex) fs.writeFileSync(file, updated);
}

function formatPoint({ ml, wins, throws }) {
  return `{ ml: ${ml}, wins: ${wins}, throws: ${throws} }`;
}

// При file:// браузер может запретить fetch. Обычный script работает и без сервера.
function writeChart(scan, extended, points, checks) {
  const steps = [2, 1, 0.5];
  const volumes = [...new Set(checks.map((r) => r.ml))];
  const series = volumes.map((ml) => {
    const wins = steps.map((dt) => {
      const match = checks.filter((r) => r.ml === ml && r.dt_ms === dt);
      if (match.length !== 1 || match[0].throws !== checks[0].throws)
        throw Error("Проверьте серии для " + ml + " мл в convergence.csv");
      return match[0].wins;
    });
    return "    { ml: " + ml + ", wins: [" + wins.join(", ") + "] },";
  });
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
    "  stepThrows: " + checks[0].throws + ",",
    "  stepChecks: [",
    ...series,
    "  ],",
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
  updateTheory(scan);
  writeChart(scan, extended, points, readRows("convergence.csv"));
};
