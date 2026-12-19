// Поправка положений без изменения скоростей и переход воды из полёта.
"use strict";
const FlipShift = (() => {
  const Solve = typeof FlipSolve === "undefined" ? require("./water-solve.js") : FlipSolve;

  // Центр масс, импульс, момент импульса и инерция относительно него, кинетическая энергия.
  function moments(w, body) {
    const { n, dm, mb, jb, px, py, ux, uy } = w,
      total = mb + n * dm;
    let x = mb * body.x,
      y = mb * body.y,
      vx = mb * body.vx,
      vy = mb * body.vy;
    for (let i = 0; i < n; i++) {
      x += dm * px[i];
      y += dm * py[i];
      vx += dm * ux[i];
      vy += dm * uy[i];
    }
    x /= total;
    y /= total;
    vx /= total;
    vy /= total;
    let rx = body.x - x,
      ry = body.y - y,
      inertia = jb + mb * (rx * rx + ry * ry),
      momentum = jb * body.w + mb * (rx * (body.vy - vy) - ry * (body.vx - vx)),
      kinetic = 0.5 * (mb * (body.vx ** 2 + body.vy ** 2) + jb * body.w ** 2);
    for (let i = 0; i < n; i++) {
      rx = px[i] - x;
      ry = py[i] - y;
      inertia += dm * (rx * rx + ry * ry);
      momentum += dm * (rx * (uy[i] - vy) - ry * (ux[i] - vx));
      kinetic += 0.5 * dm * (ux[i] * ux[i] + uy[i] * uy[i]);
    }
    return { x, y, vx, vy, total, inertia, momentum, kinetic };
  }

  // Добавляет всей системе поворот с угловой скоростью turn вокруг центра масс m.
  function rotate(w, body, m, turn) {
    const { n, px, py, ux, uy } = w;
    for (let i = 0; i < n; i++) {
      ux[i] -= turn * (py[i] - m.y);
      uy[i] += turn * (px[i] - m.x);
    }
    body.vx -= turn * (body.y - m.y);
    body.vy += turn * (body.x - m.x);
    body.w += turn;
  }

  // Нужна ли поправка: переуплотнение, слишком близкие центры или выход за стенку.
  function violated(w) {
    const { n, R, A, core, margin, density, lx, lz, pairR } = w;
    for (let i = 0; i < n; i++)
      if (density[i] > 1.01 || Math.abs(lx[i]) > R - margin * 0.9 || Math.abs(lz[i]) > A - margin * 0.9)
        return true;
    for (let k = 0; k < w.pairs; k++) if (pairR[k] < core * 0.98) return true;
    return false;
  }

  // Сдвиги частиц и корпуса, снимающие нарушения: тот же метод Гаусса–Зейделя, что и
  // для скоростей, но по положениям и с долей correction. fixed — корпус неподвижен.
  function project(w, body, fixed) {
    const { n, dm, px, py, start, other, gx, gy, sumX, sumY, wallX, wallY, density, cfg } = w,
      { moveX, moveY, shiftP, shiftC, shiftW, coreI, coreJ, coreX, coreY, coreGap } = w,
      { wallI, wallNX, wallNY, wallRN, wallGap } = w;
    const inv = 1 / dm,
      invM = fixed ? 0 : 1 / w.mb,
      invJ = fixed ? 0 : 1 / w.jb,
      beta = cfg.correction;
    moveX.fill(0);
    moveY.fill(0);
    shiftP.fill(0);
    shiftC.fill(0, 0, w.cores);
    shiftW.fill(0, 0, w.walls);
    let bx0 = 0,
      by0 = 0,
      bt = 0;
    for (let sweep = 0; sweep < cfg.correctionSweeps; sweep++) {
      for (let k = 0; k < w.walls; k++) {
        if (wallGap[k] > 0) continue;
        const i = wallI[k],
          nx = wallNX[k],
          ny = wallNY[k],
          value = nx * (moveX[i] - bx0) + ny * (moveY[i] - by0) - wallRN[k] * bt;
        const den = inv + invM + wallRN[k] * wallRN[k] * invJ;
        let p = shiftW[k] + (-beta * wallGap[k] - value) / den;
        if (p < 0) p = 0;
        const step = p - shiftW[k];
        shiftW[k] = p;
        moveX[i] += step * nx * inv;
        moveY[i] += step * ny * inv;
        bx0 -= step * nx * invM;
        by0 -= step * ny * invM;
        bt -= step * wallRN[k] * invJ;
      }
      for (let i = 0; i < n; i++) {
        const excess = density[i] - 1.005;
        if (excess <= 0 && shiftP[i] === 0) continue;
        const bx = wallX[i],
          by = wallY[i],
          rn = (px[i] - body.x) * by - (py[i] - body.y) * bx;
        let value = (sumX[i] + bx) * moveX[i] + (sumY[i] + by) * moveY[i];
        for (let a = start[i]; a < start[i + 1]; a++)
          value -= gx[a] * moveX[other[a]] + gy[a] * moveY[other[a]];
        value -= bx * bx0 + by * by0 + rn * bt;
        let den = (sumX[i] + bx) ** 2 + (sumY[i] + by) ** 2;
        for (let a = start[i]; a < start[i + 1]; a++) den += gx[a] * gx[a] + gy[a] * gy[a];
        den = den * inv + (bx * bx + by * by) * invM + rn * rn * invJ;
        if (!(den > 0)) continue;
        let p = shiftP[i] + (value + beta * Math.max(0, excess)) / den;
        if (p < 0) p = 0;
        const step = p - shiftP[i];
        shiftP[i] = p;
        const k = step * inv;
        moveX[i] -= k * (sumX[i] + bx);
        moveY[i] -= k * (sumY[i] + by);
        for (let a = start[i]; a < start[i + 1]; a++) {
          moveX[other[a]] += k * gx[a];
          moveY[other[a]] += k * gy[a];
        }
        bx0 += step * bx * invM;
        by0 += step * by * invM;
        bt += step * rn * invJ;
      }
      for (let k = 0; k < w.cores; k++) {
        if (coreGap[k] > 0) continue;
        const i = coreI[k],
          j = coreJ[k],
          ex = coreX[k],
          ey = coreY[k],
          value = ex * (moveX[i] - moveX[j]) + ey * (moveY[i] - moveY[j]);
        let p = shiftC[k] + (-beta * coreGap[k] - value) * 0.5 * dm;
        if (p < 0) p = 0;
        const step = (p - shiftC[k]) * inv;
        shiftC[k] = p;
        moveX[i] += step * ex;
        moveY[i] += step * ey;
        moveX[j] -= step * ex;
        moveY[j] -= step * ey;
      }
    }
    return { x: bx0, y: by0, th: bt };
  }

  // Сдвиг положений без импульсов. Изменение момента импульса из-за переноса
  // возвращаем малым поворотом всей системы вокруг её центра масс.
  function apply(w, body, shift, keepMomentum) {
    const { n, dm, mb, px, py, ux, uy, moveX, moveY } = w;
    // Ограничиваем сдвиг, чтобы грубая линеаризация не выбросила частицу. Нижняя
    // граница 0,5 мм успевает за уходом стенки при быстром вращении.
    const limit = Math.max(0.1 * w.d, 5e-4);
    let mx = mb * shift.x,
      my = mb * shift.y;
    for (let i = 0; i < n; i++) {
      const length = Math.hypot(moveX[i], moveY[i]);
      if (length > limit) {
        moveX[i] *= limit / length;
        moveY[i] *= limit / length;
      }
      mx += dm * moveX[i];
      my += dm * moveY[i];
    }
    // Ограничение нарушает взаимность сдвигов: возвращаем общий центр масс.
    // Если реакцию берёт стол, переносить и поворачивать систему не нужно.
    const total = mb + n * dm,
      backX = keepMomentum ? mx / total : 0,
      backY = keepMomentum ? my / total : 0,
      tx = shift.x - backX,
      ty = shift.y - backY;
    let lost = mb * (tx * body.vy - ty * body.vx);
    body.x += tx;
    body.y += ty;
    body.th += shift.th;
    for (let i = 0; i < n; i++) {
      const sx = moveX[i] - backX,
        sy = moveY[i] - backY;
      lost += dm * (sx * uy[i] - sy * ux[i]);
      px[i] += sx;
      py[i] += sy;
    }
    if (keepMomentum) {
      const m = moments(w, body);
      rotate(w, body, m, -lost / m.inertia);
    }
    w.localize(body);
  }

  // Раздвигает переуплотнённые частицы и возвращает их из стенок без изменения
  // скоростей. Если корпус стоит на столе (fixed), реакцию берёт на себя стол.
  function correct(w, body, fixed, keepMomentum = !fixed) {
    if (!violated(w)) return false;
    Solve.collect(w, body, 1);
    apply(w, body, project(w, body, fixed), keepMomentum);
    // Импульсы следующего решения должны идти по новым линиям центров.
    w.geometry(body);
    return true;
  }

  // Переход из полёта. Точки местами сбиты в кучи, поэтому до первого импульса
  // разводим их до плотности покоя; корпус стоит на столе и не сдвигается. Как и
  // в прежней модели, сохраняем импульс, момент относительно центра масс и его
  // горизонтальное положение; если энергия выросла, гасим относительное движение.
  function relaxAll(w, body, g) {
    const { n, px, py, ux, uy } = w,
      before = moments(w, body);
    // Насколько выросла бы энергия, погасни вся относительная скорость: больше нуля
    // — подъём центра масс после поправки нечем оплатить.
    const unpaid = () => {
      const m = moments(w, body),
        rigid = 0.5 * (m.total * (m.vx ** 2 + m.vy ** 2) + before.momentum ** 2 / m.inertia);
      return rigid - before.kinetic + g * m.total * (m.y - before.y);
    };
    w.geometry(body);
    for (let k = 0; k < w.cfg.relaxSteps; k++) if (!correct(w, body, true)) break;
    // Почти неподвижной воде даём осесть: малый сдвиг вниз и поправка, пока это
    // уменьшает неоплаченный подъём.
    const keptX = new Float64Array(n),
      keptY = new Float64Array(n);
    for (let k = 0, rest = unpaid(); k < w.cfg.settleSteps && rest > 0; k++) {
      keptX.set(px);
      keptY.set(py);
      for (let i = 0; i < n; i++) py[i] -= 0.05 * w.d;
      w.geometry(body);
      for (let j = 0; j < 3; j++) correct(w, body, true);
      const next = unpaid();
      if (next >= rest) {
        px.set(keptX);
        py.set(keptY);
        break;
      }
      rest = next;
    }
    const dx = before.x - moments(w, body).x;
    body.x += dx;
    for (let i = 0; i < n; i++) px[i] += dx;
    let now = moments(w, body);
    rotate(w, body, now, (before.momentum - now.momentum) / now.inertia);
    now = moments(w, body);
    const excess = now.kinetic - before.kinetic + g * now.total * (now.y - before.y),
      turn = now.momentum / now.inertia,
      rigid = 0.5 * (now.total * (now.vx ** 2 + now.vy ** 2) + now.inertia * turn * turn),
      inner = now.kinetic - rigid;
    if (excess > 0 && inner > 0) {
      const keep = Math.sqrt(Math.max(0, inner - excess) / inner);
      for (let i = 0; i < n; i++) {
        const u = now.vx - turn * (py[i] - now.y),
          v = now.vy + turn * (px[i] - now.x);
        ux[i] = u + keep * (ux[i] - u);
        uy[i] = v + keep * (uy[i] - v);
      }
      const u = now.vx - turn * (body.y - now.y),
        v = now.vy + turn * (body.x - now.x);
      body.vx = u + keep * (body.vx - u);
      body.vy = v + keep * (body.vy - v);
      body.w = turn + keep * (body.w - turn);
    }
    w.geometry(body);
    return dx;
  }

  return { correct, relaxAll, moments };
})();
if (typeof module !== "undefined") module.exports = FlipShift;
