// Ядро плотности w(r) = (1 - r)^3 (r в долях радиуса ядра) и интегралы этого ядра
// по области за стенкой: стенка добавляет частице плотность так, как если бы за ней
// продолжалась вода.
"use strict";
const FlipKernel = (() => {
  // quad(a, b) = ∫∫_{x>a, y>b} w, line(a, b) = ∫_{y>b} w(a, y) dy.
  const CELLS = 48,
    NODES = CELLS + 1;
  const { QUAD, LINE } = (() => {
    const quad = new Float64Array(NODES * NODES),
      line = new Float64Array(NODES * NODES),
      fine = 4,
      step = 1 / (CELLS * fine);
    const weight = (x, y) => {
      const r = Math.hypot(x, y);
      return r < 1 ? (1 - r) ** 3 : 0;
    };
    for (let a = CELLS; a >= 0; a--)
      for (let b = CELLS - 1; b >= 0; b--) {
        let sum = 0;
        for (let k = 0; k < fine; k++)
          sum += weight(a / CELLS, b / CELLS + (k + 0.5) * step);
        line[a * NODES + b] = line[a * NODES + b + 1] + sum * step;
      }
    for (let a = CELLS - 1; a >= 0; a--)
      for (let b = CELLS - 1; b >= 0; b--) {
        let cell = 0;
        for (let i = 0; i < fine; i++)
          for (let k = 0; k < fine; k++)
            cell += weight(a / CELLS + (i + 0.5) * step, b / CELLS + (k + 0.5) * step);
        quad[a * NODES + b] =
          quad[(a + 1) * NODES + b] +
          quad[a * NODES + b + 1] -
          quad[(a + 1) * NODES + b + 1] +
          cell * step * step;
      }
    return { QUAD: quad, LINE: line };
  })();

  // Билинейная интерполяция таблицы на [0, 1] × [0, 1].
  function lookup(table, a, b) {
    const x = Math.min(Math.max(a, 0), 1) * CELLS,
      y = Math.min(Math.max(b, 0), 1) * CELLS,
      i = Math.min(CELLS - 1, x | 0),
      j = Math.min(CELLS - 1, y | 0),
      u = x - i,
      v = y - j,
      k = i * NODES + j;
    return (
      (1 - u) * ((1 - v) * table[k] + v * table[k + 1]) +
      u * ((1 - v) * table[k + NODES] + v * table[k + NODES + 1])
    );
  }

  // Интеграл ядра по полуплоскости, начинающейся на расстоянии q от центра.
  const halfPlane = (q) => 2 * lookup(QUAD, 0, q);

  // Гексагональная решётка с шагом 1: сумма ядра радиуса support вокруг частицы и
  // часть суммы из рядов за стенкой, если первый ряд стоит на половине шага рядов.
  function latticeSums(support) {
    let all = 0,
      beyond = 0;
    const reach = Math.ceil(support) + 2;
    for (let j = -reach; j <= reach; j++)
      for (let i = -2 * reach; i <= 2 * reach; i++) {
        const q = Math.hypot(i + j / 2, (j * Math.sqrt(3)) / 2) / support;
        if (q >= 1) continue;
        all += (1 - q) ** 3;
        if (j < 0) beyond += (1 - q) ** 3;
      }
    return { all, beyond };
  }

  // Вклад четырёх стенок для частицы на расстояниях a, b, c, e от левой и правой
  // стенок, дна и крышки. out: значение и производные по этим расстояниям; в углах
  // дважды учтённую четверть плоскости вычитаем.
  function walls(a, b, c, e, out) {
    let value = 0,
      gl = 0,
      gr = 0,
      gb = 0,
      gt = 0;
    if (a < 1) {
      value += halfPlane(a);
      gl = -2 * lookup(LINE, a, 0);
    }
    if (b < 1) {
      value += halfPlane(b);
      gr = -2 * lookup(LINE, b, 0);
    }
    if (c < 1) {
      value += halfPlane(c);
      gb = -2 * lookup(LINE, c, 0);
    }
    if (e < 1) {
      value += halfPlane(e);
      gt = -2 * lookup(LINE, e, 0);
    }
    if (c < 1) {
      if (a < 1) {
        value -= lookup(QUAD, a, c);
        gl += lookup(LINE, a, c);
        gb += lookup(LINE, c, a);
      }
      if (b < 1) {
        value -= lookup(QUAD, b, c);
        gr += lookup(LINE, b, c);
        gb += lookup(LINE, c, b);
      }
    }
    if (e < 1) {
      if (a < 1) {
        value -= lookup(QUAD, a, e);
        gl += lookup(LINE, a, e);
        gt += lookup(LINE, e, a);
      }
      if (b < 1) {
        value -= lookup(QUAD, b, e);
        gr += lookup(LINE, b, e);
        gt += lookup(LINE, e, b);
      }
    }
    out[0] = value;
    out[1] = gl;
    out[2] = gr;
    out[3] = gb;
    out[4] = gt;
  }

  return { halfPlane, latticeSums, walls };
})();
if (typeof module !== "undefined") module.exports = FlipKernel;
