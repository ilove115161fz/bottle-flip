"use strict";
const $ = (id) => document.getElementById(id),
  fmt = (x, n = 1) => x.toFixed(n).replace(".", ",");
// CSS задаёт одну палитру для разметки и обоих холстов.
const theme = getComputedStyle(document.documentElement);
const COLORS = Object.fromEntries(
  [
    "air",
    "water",
    "frame",
    "axisText",
    "mass",
    "axis",
    "grid",
    "table",
    "bright",
    "trail",
    "shell",
    "rim",
    "cap",
    "shadow",
    "muted",
    "chartGrid",
    "teal",
    "rust",
    "paper",
    "cursor",
  ].map((name) => {
    const variable = name.replace(
      /[A-Z]/g,
      (letter) => "-" + letter.toLowerCase(),
    );
    return [name, theme.getPropertyValue("--" + variable).trim()];
  }),
);
const waterRGB = COLORS.water
  .slice(1)
  .match(/../g)
  .map((pair) => parseInt(pair, 16));
const OUTCOMES = {
  success: "Устойчивая посадка",
  wrong_turns: "Число оборотов отличается от одного",
  not_on_bottom: "Первое касание корпусом или крышкой",
  tipped: "Бутылка опрокинулась",
  unstable: "Посадка неустойчива",
};

const initial = { ...Flip.launch, ...Flip.defaults, V: 135, w: 13.3 },
  p = { ...initial };
let run,
  playing = false,
  t = 0,
  last = null,
  frameId = null;
const defs = [
  {
    panel: "water",
    key: "V",
    label: "Объём, мл",
    min: 0,
    max: Flip.defaults.cap,
    step: 0.1,
  },
  {
    panel: "controls",
    key: "h",
    label: "Высота центра масс, м",
    min: 0.25,
    max: 1.5,
    step: 0.01,
  },
  {
    panel: "controls",
    key: "v",
    label: "Скорость, м/с",
    min: 0,
    max: 5,
    step: 0.01,
  },
  {
    panel: "controls",
    key: "a",
    label: "Угол скорости, °",
    min: 0,
    max: 180,
    step: 0.1,
  },
  {
    panel: "controls",
    key: "w",
    label: "Вращение, рад/с",
    min: -35,
    max: 35,
    step: 0.01,
  },
  {
    panel: "controls",
    key: "tilt",
    label: "Наклон оси, °",
    min: -180,
    max: 180,
    step: 0.1,
  },
  {
    panel: "extra",
    key: "az",
    label: "Азимут дна, °",
    min: 0,
    max: 72,
    step: 1,
  },
  {
    panel: "extra",
    key: "cap",
    label: "Вместимость, мл",
    min: 450,
    max: 570,
    step: 0.1,
  },
  {
    panel: "extra",
    key: "mu",
    label: "Трение о стол",
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    panel: "extra",
    key: "e",
    label: "Восстановление при ударе",
    min: 0,
    max: 0.55,
    step: 0.01,
  },
  {
    panel: "extra",
    key: "spin",
    label: "Течение при выпуске",
    min: -2,
    max: 2,
    step: 0.05,
  },
];
const volumes = [
  ...new Set([
    ...RESULTS.experiment.map((point) => point.ml),
    RESULTS.extended.ml,
  ]),
];
let pending;
for (const { panel, key, label, min, max, step } of defs) {
  let d = document.createElement("div");
  d.className = "ctrl";
  d.innerHTML =
    '<div class="line"><label for="' +
    key +
    '">' +
    label +
    '</label><input type="number" id="' +
    key +
    '"></div><input type="range" aria-label="' +
    label +
    '" id="' +
    key +
    'r">';
  $(panel).append(d);
  for (const el of d.querySelectorAll("input")) {
    Object.assign(el, { min, max, step });
    el.addEventListener(el.type === "range" ? "input" : "change", () => {
      if (el.value !== "")
        p[key] = Math.min(+el.max, Math.max(+el.min, +el.value));
      if (el.type === "range") {
        pause();
        $(key).value = p[key];
        clearTimeout(pending);
        pending = setTimeout(update, 90);
      } else update();
    });
    if (el.type === "range")
      el.addEventListener("change", () => {
        if (pending) update();
      });
  }
}
for (const v of volumes) {
  const button = document.createElement("button");
  button.textContent = v + " мл";
  button.id = "v" + v;
  button.onclick = () => {
    p.V = v;
    update();
  };
  $("presets").append(button);
}
const displayMl = (v) => fmt(v, 1).replace(/,0$/, "");
function runSimulation() {
  p.V = Math.min(p.V, p.cap);
  run = Flip.simulate(p.V, p);
  t = 0;
  pause();
}
function describeOutcome(outcome) {
  return OUTCOMES[outcome];
}
function renderTexts() {
  $("waterMl").textContent = "Вода " + displayMl(p.V) + " мл";
  $("airMl").textContent = "Воздух " + displayMl(p.cap - p.V) + " мл";
  for (const { key } of defs)
    for (const id of [key, key + "r"]) {
      if (key === "V") $(id).max = p.cap;
      $(id).value = p[key];
    }
  for (const v of volumes) $("v" + v).classList.toggle("active", p.V === v);
  $("totalMass").textContent = fmt(p.mb * 1000 + p.V) + " г";
  $("capacity").textContent = displayMl(p.cap) + " мл";
  $("part").textContent = fmt((100 * p.V) / p.cap) + " %";
  const h = run.hit;
  const reason = describeOutcome(run.outcome);
  $("out").className = run.outcome === "success" ? "green" : "orange";
  $("out").textContent = "Итог · " + reason;
  $("note").textContent =
    "При касании отклонение " +
    fmt(h.angle / Flip.rad) +
    "°. Скорость вращения изменилась с " +
    fmt(h.w) +
    " до " +
    fmt(h.after) +
    " рад/с. Нормальный импульс стола на первом шаге " +
    fmt(h.J, 3) +
    " Н·с.";
  $("mark").style.left = (100 * h.t) / run.t + "%";
}
function update() {
  clearTimeout(pending);
  pending = 0;
  runSimulation();
  renderTexts();
  redraw();
  drawChart();
}

const volumesWord = (n) =>
  n % 10 === 1 && n % 100 !== 11 ? "объёма" : "объёмов";

function renderStepCheck() {
  const { stepChecks, stepThrows } = RESULTS;
  const table = $("steps");
  table.caption.textContent =
    "Доля успехов на одних и тех же " +
    stepThrows +
    " бросках. Оранжевым выделено изменение более 2 п. п. относительно столбца слева.";
  const body = table.tBodies[0];
  body.replaceChildren();
  const largest = [0, 0];
  for (const { ml, wins } of stepChecks) {
    const row = body.insertRow();
    const header = document.createElement("th");
    header.scope = "row";
    header.textContent = ml + " мл";
    row.append(header);
    wins.forEach((count, i) => {
      const cell = row.insertCell();
      cell.textContent = fmt((100 * count) / stepThrows, 2) + " %";
      cell.title = count + " из " + stepThrows;
      if (i === 0) return;
      const change = (100 * Math.abs(count - wins[i - 1])) / stepThrows;
      largest[i - 1] = Math.max(largest[i - 1], change);
      if (change > 2) cell.classList.add("sensitive");
    });
  }
  $("stepSummary").textContent =
    "При переходе с 2 на 1 мс максимальное изменение составило " +
    fmt(largest[0], 2) +
    " п. п., с 1 на 0,5 мс — " +
    fmt(largest[1], 2) +
    " п. п.";
  $("stepConclusion").textContent =
    Math.max(...largest) > 2
      ? "Критерий сходимости не выполнен. Количественный прогноз ненадёжен. Модель пока не объясняет, почему в опыте лучше всего показали себя 135 мл."
      : "На этих объёмах оба изменения укладываются в 2 п. п. Согласие с опытом требует отдельной проверки.";
}
function renderResults() {
  renderStepCheck();
  const { main, extended, checkedVolumes, experiment } = RESULTS;
  const rate = ({ wins, throws }) => (100 * wins) / throws;
  const percent = (point, digits = 2) => fmt(rate(point), digits) + " %";
  const capacity = displayMl(Flip.defaults.cap);
  $("peak").textContent =
    `Максимум на сетке у ${displayMl(main.ml)} мл. Удачных посадок ${main.wins} из ${main.throws} бросков (${percent(main)}).`;
  $("extended").textContent =
    `При проверке ${checkedVolumes} ${volumesWord(checkedVolumes)} на ${extended.throws} бросках максимум дали ${displayMl(extended.ml)} мл (${percent(extended)}).`;
  $("chart-sample").textContent =
    `Кривая посчитана для вместимости ${capacity} мл: на каждый объём взяты одни и те же ${main.throws} бросков с условиями по последовательности Холтона.`;
  const description = experiment
    .map(
      (point) =>
        `${point.ml} мл — ${point.wins} из ${point.throws} (${percent(point, 1)}).`,
    )
    .join(" ");
  $("chart-experiment").textContent = description;
  $("chart").setAttribute(
    "aria-label",
    `Зелёная кривая показывает расчёт при шаге до 2 мс. ${$("peak").textContent} Итог шести серий. ${description}`,
  );
  $("emptyMass").textContent = fmt(Flip.emptyGrams) + " ± 0,1 г";
  $("weighing").textContent =
    `Полная бутылка весит ${fmt(Flip.fullGrams)} г. Вычитаем массу пустой и получаем ${capacity} г воды. В расчёте 1 г воды занимает 1 мл.`;
}

function prepareCanvas(id) {
  const el = $(id),
    c = el.getContext("2d"),
    W = el.clientWidth,
    H = el.clientHeight,
    d = devicePixelRatio || 1;
  if (el.width !== Math.round(W * d) || el.height !== Math.round(H * d)) {
    el.width = Math.round(W * d);
    el.height = Math.round(H * d);
  }
  c.setTransform(d, 0, 0, d, 0, 0);
  c.clearRect(0, 0, W, H);
  c.font = "12px Segoe UI, sans-serif";
  c.textAlign = "left";
  return { W, H, c };
}
function drawLine(c, x, y, X, Y, color, width = 1) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(X, Y);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
// Восстанавливаем границу по точкам воды, сохраняя долю заполнения.
// Растр используется только для показа, поэтому размер экрана не влияет на расчёт.
const liquid = document.createElement("canvas"),
  cw = 68,
  ch = 232;
liquid.width = cw;
liquid.height = ch;
const ctx = liquid.getContext("2d"),
  field = new Float32Array(cw * ch);
function drawWater(f) {
  const fill = p.V / p.cap;
  ctx.fillStyle = COLORS.air;
  ctx.fillRect(0, 0, cw, ch);
  ctx.fillStyle = COLORS.water;
  if (!fill || fill === 1 || f.t === 0) {
    ctx.fillRect(0, ch * (1 - fill), cw, ch * fill);
    return;
  }
  field.fill(0);
  // Ядро сглаживания соответствует расстоянию между частицами на растре.
  const sig = Math.max(1.2, 1.25 * Math.sqrt((cw * ch * fill) / f.mx.length)),
    r = Math.ceil(3 * sig),
    weight = new Float32Array(2 * r + 1);
  for (let k = 0; k < f.mx.length; k++) {
    const x = cw * (0.5 + (0.5 * f.mx[k]) / run.R),
      y = ch * (0.5 - f.mz[k] / (2 * run.A));
    const start = Math.floor(x) - r;
    for (let i = 0; i < weight.length; i++)
      weight[i] = Math.exp(-(((start + i + 0.5 - x) / sig) ** 2) / 2);
    for (let j = Math.floor(y) - r; j <= Math.floor(y) + r; j++) {
      const yy = j < 0 ? -1 - j : j >= ch ? 2 * ch - 1 - j : j;
      const d = Math.exp(-(((j + 0.5 - y) / sig) ** 2) / 2);
      for (let i = Math.floor(x) - r; i <= Math.floor(x) + r; i++) {
        const xx = i < 0 ? -1 - i : i >= cw ? 2 * cw - 1 - i : i;
        field[yy * cw + xx] += weight[i - start] * d;
      }
    }
  }
  const sorted = field.slice().sort(),
    cut =
      sorted[Math.min(field.length - 1, Math.round((1 - fill) * field.length))];
  const img = ctx.getImageData(0, 0, cw, ch);
  for (let i = 0; i < field.length; i++)
    if (field[i] >= cut && field[i] > 0) {
      img.data.set(waterRGB, 4 * i);
    }
  ctx.putImageData(img, 0, 0);
}
function drawSection(f) {
  const { W, H, c } = prepareCanvas("section");
  const w = Math.min(W - 10, ((H - 28) * run.A) / run.R),
    h = (w * run.R) / run.A,
    left = (W - w) / 2,
    top = 4;
  c.save();
  c.translate(left + w, top);
  c.rotate(Math.PI / 2);
  if ($("markers").checked && f.mx.length) {
    // Здесь видны сами расчётные точки, без восстановления контура.
    c.fillStyle = COLORS.air;
    c.fillRect(0, 0, h, w);
    c.fillStyle = COLORS.water;
    const radius = Math.max(
      0.55,
      Math.min(
        1.5,
        0.37 * Math.sqrt((h * w * run.V) / (run.p.cap * f.mx.length)),
      ),
    );
    c.beginPath();
    for (let i = 0; i < f.mx.length; i++) {
      const x = h * (0.5 + f.mx[i] / (2 * run.R)),
        y = w * (0.5 - f.mz[i] / (2 * run.A));
      c.moveTo(x + radius, y);
      c.arc(x, y, radius, 0, 2 * Math.PI);
    }
    c.fill();
  } else c.drawImage(liquid, 0, 0, h, w);
  c.restore();
  c.strokeStyle = COLORS.frame;
  c.lineWidth = 1;
  c.strokeRect(left, top, w, h);
  c.fillStyle = COLORS.axisText;
  c.fillText("Дно", left, top + h + 17);
  c.textAlign = "right";
  c.fillText("Горлышко", left + w, top + h + 17);
  if (p.V) {
    const x = left + (w * (f.zw - run.zb + run.A)) / (2 * run.A);
    drawLine(c, x, top, x, top + h, COLORS.mass, 2);
    c.textAlign = "center";
    c.fillText("ЦМ воды", left + w / 2, top + h + 17);
  }
}
function describeWater(f) {
  $("down").style.transform = `rotate(${f.th + Math.PI}rad)`;
  $("markers").disabled = !f.mx.length;
  $("mesh").textContent = f.mx.length
    ? `${run.p.particleCols} × ${run.p.particleRows} · ${f.mx.length} частиц`
    : "Без свободной поверхности";

  $("spread").textContent = p.V
    ? "Центр массы воды в " +
      fmt(f.zw * 100) +
      " см от опор. Импульс воды на дно " +
      (p.V === p.cap
        ? "учтён в массе полной бутылки."
        : fmt(f.waterJ, 3) + " Н·с с момента касания.")
    : "В бутылке только воздух.";
}
function state(t) {
  let start = 0,
    stop = run.frames.length;
  while (stop - start > 1) {
    const mid = (start + stop) >> 1;
    if (run.frames[mid].t <= t + 1e-9) start = mid;
    else stop = mid;
  }
  return run.frames[start];
}
function sceneView(f) {
  const { W, H, c } = prepareCanvas("path"),
    base = H - 30;
  const peak = p.h + (p.v * Math.sin(p.a * Flip.rad)) ** 2 / (2 * Flip.g);
  const flight = state(run.hit.t);
  const sc = Math.min(
    (W - 70) / (Math.abs(flight.xc) + 0.48),
    (base - 38) / (peak + 0.24),
  );
  const origin = Math.max(
    f.X - (W * 0.5 - 52) / sc,
    Math.min(f.X + (W * 0.5 - 52) / sc, flight.xc / 2),
  );
  const X = (x) => W / 2 + 10 + (x - origin) * sc,
    Y = (y) => base - y * sc;
  return { c, W, H, base, sc, X, Y };
}
function drawGrid({ c, W, H, base, sc, Y }) {
  c.fillStyle = COLORS.axis;
  c.fillText("Высота, м", 13, 21);
  for (let i = 0; i * sc * 0.2 < base - 42; i++) {
    const y = Y(i * 0.2);
    drawLine(c, 41, y, W, y, COLORS.grid);
    c.fillText(fmt(i * 0.2), 12, y + 4);
  }
  drawLine(c, 40, base, W, base, COLORS.table, 2);
  c.fillText("Стол", W - 48, H - 10);
  c.fillStyle = COLORS.mass;
  c.textAlign = "right";
  c.fillText("● ЦМ", W - 12, 21);
  c.fillStyle = COLORS.bright;
  c.textAlign = "center";
  c.font = "bold 13px Segoe UI";
  const dt = t - run.hit.t;
  c.fillText(
    dt < -0.00001 ? "Полёт" : dt < 0.012 ? "Удар" : "После удара",
    W / 2,
    21,
  );
}
function drawTrajectory({ c, X, Y }) {
  for (let j = 0; j <= 66; j++) {
    const time = (run.hit.t * j) / 66,
      a = state(time);
    if (X(a.xc) < 43) continue;
    c.beginPath();
    c.arc(X(a.xc), Y(a.yc), j % 4 ? 1 : 2, 0, 7);
    c.fillStyle = time <= t ? COLORS.mass : COLORS.trail;
    c.fill();
  }
}
function drawBottle(f, { c, X, Y, sc }) {
  drawWater(f);
  c.save();
  c.translate(X(f.X), Y(f.Y));
  c.rotate(-f.th);
  c.scale(sc / 1000, sc / 1000);
  c.translate(0, 1000 * run.zb);
  const body = new Path2D();
  for (const [z, r] of Flip.profile) body.lineTo(z ? r : 1000 * run.right, -z);
  for (let j = Flip.profile.length - 1; j >= 0; j--) {
    const [z, r] = Flip.profile[j];
    body.lineTo(z ? -r : -1000 * run.left, -z);
  }
  body.closePath();
  c.fillStyle = COLORS.shell;
  c.fill(body);
  c.save();
  c.clip(body);
  c.drawImage(liquid, -33, -1000 * (run.zb + run.A), 66, 2000 * run.A);
  c.restore();
  c.lineJoin = "round";
  c.lineWidth = 1100 / sc;
  c.strokeStyle = COLORS.rim;
  c.stroke(body);
  c.fillStyle = COLORS.cap;
  c.fillRect(-15, -p.height, 30, p.height - Flip.profile.at(-2)[0]);
  c.restore();
  c.beginPath();
  c.arc(X(f.xc), Y(f.yc), 4, 0, 7);
  c.fillStyle = COLORS.mass;
  c.fill();
  c.strokeStyle = COLORS.shadow;
  c.lineWidth = 1.3;
  c.stroke();
}
function drawMetrics(f) {
  const dt = t - run.hit.t;
  $("clock").textContent = fmt(t, 3) + " / " + fmt(run.t, 3) + " с";
  $("time").value = (10000 * t) / run.t;
  $("elapsed").textContent =
    (dt < -0.00001 ? "До касания " : "После касания ") +
    fmt(Math.abs(dt), 3) +
    " с";
  $("metrics").innerHTML = [
    ["Поворот оси", fmt(f.th / Flip.rad, 0) + "°"],
    ["Вращение", fmt(Math.abs(f.w) < 0.05 ? 0 : f.w) + " рад/с"],
    ["ЦМ от дна", fmt(f.z * 100) + " см"],
    ["Импульс стола", fmt(f.impulse, 2) + " Н·с"],
  ]
    .map(([a, b]) => "<div><small>" + a + "</small><b>" + b + "</b></div>")
    .join("");
}
function redraw() {
  const f = state(t);
  const view = sceneView(f);
  drawGrid(view);
  drawTrajectory(view);
  drawBottle(f, view);
  drawSection(f);
  describeWater(f);
  drawMetrics(f);
}
function drawChart() {
  const maxPct = Math.max(
    ...SCAN.map(([, pct]) => pct),
    ...RESULTS.experiment.map(({ wins, throws }) => (100 * wins) / throws),
  );
  const scaleMax = Math.max(16, 4 * Math.ceil((maxPct + 1) / 4));
  const { c, W, H } = prepareCanvas("chart"),
    x = (v) => 35 + (v / Flip.defaults.cap) * (W - 72),
    y = (r) => H - 28 - (r * (H - 51)) / scaleMax;
  c.fillStyle = COLORS.muted;
  c.textAlign = "center";
  for (let j = 0; j <= scaleMax; j += 4) {
    drawLine(c, 33, y(j), W - 25, y(j), COLORS.chartGrid);
    c.fillText(j + "%", 14, y(j) + 4);
  }
  for (let j = 0; j <= 500; j += W < 400 ? 200 : 100)
    c.fillText(j, x(j), H - 8);
  c.fillText("мл", W - 10, H - 8);
  for (let i = 1; i < SCAN.length; i++) {
    const [v0, y0] = SCAN[i - 1],
      [v1, y1] = SCAN[i];
    drawLine(c, x(v0), y(y0), x(v1), y(y1), COLORS.teal, 2);
  }
  for (const [ml, pct] of SCAN) {
    c.beginPath();
    c.arc(x(ml), y(pct), 2.1, 0, 2 * Math.PI);
    c.fillStyle = COLORS.teal;
    c.fill();
  }
  if (p.V <= Flip.defaults.cap) {
    drawLine(c, x(p.V), y(scaleMax), x(p.V), y(0), COLORS.cursor, 1.5);
    c.fillStyle = COLORS.rust;
    c.fillText(displayMl(p.V) + " мл", x(p.V), 13);
  }
  for (const { ml: v, wins, throws } of RESULTS.experiment) {
    const pct = (100 * wins) / throws;
    c.beginPath();
    c.arc(x(v), y(pct), 4.8, 0, 2 * Math.PI);
    c.fillStyle = COLORS.rust;
    c.fill();
    c.strokeStyle = COLORS.paper;
    c.lineWidth = 1.5;
    c.stroke();
  }
}
function seek(v) {
  t = Math.max(0, Math.min(run.t, v));
  pause();
  redraw();
}
$("before").onclick = () => seek(run.hit.t - 0.03);
$("touch").onclick = () => seek(run.hit.t);
$("after").onclick = () => seek(Math.min(run.t, run.hit.t + 0.03));
$("finish").onclick = () => seek(run.t);
function pause() {
  if (frameId !== null) cancelAnimationFrame(frameId);
  frameId = null;
  last = null;
  playing = false;
  $("play").textContent =
    t === 0 ? "Бросок" : t >= run.t ? "Повторить" : "Продолжить";
}
function frame(now) {
  if (!playing) return;
  // Время первого кадра берём у того же таймера, что и время всех следующих.
  const elapsed = last === null ? 0 : Math.max(0, Math.min(100, now - last));
  last = now;
  t = Math.min(run.t, t + (elapsed * Number($("speed").value)) / 1000);
  redraw();
  if (t >= run.t) pause();
  else frameId = requestAnimationFrame(frame);
}
$("play").onclick = () => {
  if (playing) return pause();
  if (t >= run.t - 1e-8) t = 0;
  last = null;
  playing = true;
  $("play").textContent = "Пауза";
  redraw();
  frameId = requestAnimationFrame(frame);
};
$("time").oninput = () => {
  t = run.t * ($("time").value / 10000);
  pause();
  redraw();
};
$("markers").onchange = () => drawSection(state(t));
$("reset").onclick = () => {
  $("markers").checked = false;
  Object.assign(p, initial);
  update();
};
window.onresize = () => {
  redraw();
  drawChart();
};
renderResults();
update();
