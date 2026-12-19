// Вода после первого касания: частицы с собственными двумерными положениями и
// скоростями (мировые координаты). Несжимаемость задаёт односторонняя связь на
// плотность каждой частицы — давление только толкает, поэтому на свободной
// поверхности нет растяжения. Ближе core·d центры не сходятся, стенки без трения.
// Импульсы между частицами идут по линии центров и взаимны, импульс стенок на частицу
// приложен в её точке и равен противоположному на корпусе: импульс и момент импульса
// системы «корпус + вода» меняют только тяжесть и стол.
// Части решателя: water-kernel.js — ядро плотности, water-solve.js — связи по
// скоростям, water-shift.js — поправка положений и переход из полёта.
"use strict";
const FlipWater = (() => {
  const Kernel = typeof FlipKernel === "undefined" ? require("./water-kernel.js") : FlipKernel,
    Solve = typeof FlipSolve === "undefined" ? require("./water-solve.js") : FlipSolve,
    Shift = typeof FlipShift === "undefined" ? require("./water-shift.js") : FlipShift;

  const CONFIG = Object.freeze({
    support: 2.1, // радиус ядра плотности в шагах гексагональной решётки d
    core: 0.75, // наименьшее расстояние между центрами, d
    wall: 0.35, // наименьший отступ центра от стенки, d
    relax: 1.5, // сверхрелаксация Гаусса–Зейделя (меньше 2)
    sweeps: 40, // наибольшее число проходов по связям за шаг
    tolerance: 0.002, // м/с, остановка по наибольшей поправке скорости
    correction: 0.5, // доля ошибки положения, исправляемая за шаг
    correctionSweeps: 2,
    courant: 0.35, // наибольший относительный сдвиг частиц за подшаг, d
    substeps: 8, // наибольшее число подшагов на шаг после удара
    density: 0.987, // плотность покоя в долях плотности решётки, по опыту покоя
    viscosity: 5, // 1/с, гашение относительной скорости соседей вдоль линии центров
    relaxSteps: 30, // наибольшее число поправок положений при переходе
    settleSteps: 60, // наибольшее число шагов осадки, если переход поднял бы энергию
  });

  // Рабочие массивы: частицы, пары соседей, строки связей и контакты.
  function buffers(n) {
    const maxPairs = Math.max(1, (n * (n - 1)) / 2);
    const vec = (k) => new Float64Array(k),
      int = (k) => new Int32Array(k);
    return {
      px: vec(n), py: vec(n), ux: vec(n), uy: vec(n),
      lx: vec(n), lz: vec(n), density: vec(n),
      // Пары соседей и строки связей плотности в сжатом виде (CSR).
      pairI: int(maxPairs), pairJ: int(maxPairs),
      pairX: vec(maxPairs), pairY: vec(maxPairs), pairR: vec(maxPairs),
      start: int(n + 1), fill: int(n), other: int(2 * maxPairs),
      gx: vec(2 * maxPairs), gy: vec(2 * maxPairs),
      sumX: vec(n), sumY: vec(n), wallX: vec(n), wallY: vec(n), side: vec(5),
      floorG: vec(n), denom: vec(n), press: vec(n), bound: vec(n),
      // Контакты центров и стенок.
      coreI: int(maxPairs), coreJ: int(maxPairs),
      coreX: vec(maxPairs), coreY: vec(maxPairs), coreC: vec(maxPairs),
      coreP: vec(maxPairs), coreGap: vec(maxPairs),
      wallI: int(4 * n), wallK: int(4 * n),
      wallNX: vec(4 * n), wallNY: vec(4 * n), wallRN: vec(4 * n),
      wallC: vec(4 * n), wallP: vec(4 * n), wallDen: vec(4 * n), wallGap: vec(4 * n),
      // Тёплый старт и поправка положений.
      coreWarm: vec(n * n), wallWarm: vec(4 * n), pressWarm: vec(n), coreKeys: int(maxPairs),
      oldU: vec(n), oldV: vec(n),
      moveX: vec(n), moveY: vec(n), shiftP: vec(n), shiftC: vec(maxPairs), shiftW: vec(4 * n),
    };
  }

  // Координаты частиц в осях бутылки: x поперёк, z от середины полости к крышке.
  function localize(w, body) {
    const { n, px, py, lx, lz } = w,
      cos = Math.cos(body.th),
      sin = Math.sin(body.th);
    for (let i = 0; i < n; i++) {
      const dx = px[i] - body.x,
        dy = py[i] - body.y;
      lx[i] = cos * dx + sin * dy;
      lz[i] = -sin * dx + cos * dy;
    }
    w.cos = cos;
    w.sin = sin;
  }

  // Соседи, плотности, стенки и строки связей при текущих положениях.
  function geometry(w, body) {
    localize(w, body);
    const { n, h, rho0, sin, cos, px, py, density, fill, pairI, pairJ, pairX, pairY, pairR } = w,
      h2 = h * h;
    let pairs = 0;
    for (let i = 0; i < n; i++) {
      density[i] = 1 / rho0;
      fill[i] = 0;
    }
    for (let i = 0; i < n; i++) {
      const xi = px[i],
        yi = py[i];
      for (let j = i + 1; j < n; j++) {
        const dx = xi - px[j],
          dy = yi - py[j],
          r2 = dx * dx + dy * dy;
        if (r2 >= h2) continue;
        let r = Math.sqrt(r2),
          ex = 0,
          ey = 1;
        if (r > 1e-9) {
          ex = dx / r;
          ey = dy / r;
        } else {
          // Совпавшие центры разводим вдоль оси бутылки.
          ex = -sin;
          ey = cos;
          r = 0;
        }
        pairI[pairs] = i;
        pairJ[pairs] = j;
        pairX[pairs] = ex;
        pairY[pairs] = ey;
        pairR[pairs] = r;
        const t = 1 - r / h,
          value = (t * t * t) / rho0;
        density[i] += value;
        density[j] += value;
        fill[i]++;
        fill[j]++;
        pairs++;
      }
    }
    w.pairs = pairs;
    gradients(w);
    wallDensity(w);
  }

  // Градиенты плотности каждой частицы по соседям.
  function gradients(w) {
    const { n, h, rho0, start, fill, other, gx, gy, sumX, sumY, denom } = w,
      { pairI, pairJ, pairX, pairY, pairR } = w;
    start[0] = 0;
    for (let i = 0; i < n; i++) {
      start[i + 1] = start[i] + fill[i];
      fill[i] = start[i];
      sumX[i] = sumY[i] = 0;
      denom[i] = 0;
    }
    for (let k = 0; k < w.pairs; k++) {
      const i = pairI[k],
        j = pairJ[k],
        t = 1 - pairR[k] / h,
        slope = (-3 * t * t) / h / rho0,
        x = slope * pairX[k],
        y = slope * pairY[k];
      let a = fill[i]++;
      other[a] = j;
      gx[a] = x;
      gy[a] = y;
      a = fill[j]++;
      other[a] = i;
      gx[a] = -x;
      gy[a] = -y;
      sumX[i] += x;
      sumY[i] += y;
      sumX[j] -= x;
      sumY[j] -= y;
      denom[i] += slope * slope;
      denom[j] += slope * slope;
    }
  }

  // Стенки дополняют плотность так, как если бы за ними продолжалась решётка.
  function wallDensity(w) {
    const { n, h, R, A, cos, sin, lx, lz, density, wallX, wallY, floorG, side, wallScale } = w,
      k = wallScale / h;
    for (let i = 0; i < n; i++) {
      Kernel.walls((lx[i] + R) / h, (R - lx[i]) / h, (lz[i] + A) / h, (A - lz[i]) / h, side);
      density[i] += wallScale * side[0];
      const bx = k * (side[1] - side[2]),
        bz = k * (side[3] - side[4]);
      wallX[i] = cos * bx - sin * bz;
      wallY[i] = sin * bx + cos * bz;
      floorG[i] = -k * side[3];
    }
  }

  // Вязкость: гасим часть скорости сближения соседей вдоль линии центров. Импульсы
  // противоположны, поэтому импульс и момент импульса не меняются, энергия убывает.
  function damp(w, dt) {
    const { d, pairI, pairJ, pairX, pairY, pairR, ux, uy } = w,
      rate = w.cfg.viscosity * dt,
      reach = 1.6 * d;
    if (!(rate > 0)) return;
    for (let k = 0; k < w.pairs; k++) {
      const r = pairR[k];
      if (r >= reach) continue;
      const i = pairI[k],
        j = pairJ[k],
        ex = pairX[k],
        ey = pairY[k],
        part = 0.5 * Math.min(1, rate * (1 - r / reach)),
        step = part * (ex * (ux[i] - ux[j]) + ey * (uy[i] - uy[j]));
      ux[i] -= step * ex;
      uy[i] -= step * ey;
      ux[j] += step * ex;
      uy[j] += step * ey;
    }
  }

  // Наибольшая скорость частиц относительно корпуса.
  function maxSpeed(w, body) {
    const { n, px, py, ux, uy } = w;
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const rx = px[i] - body.x,
        ry = py[i] - body.y,
        du = ux[i] - body.vx + body.w * ry,
        dv = uy[i] - body.vy - body.w * rx;
      worst = Math.max(worst, du * du + dv * dv);
    }
    return Math.sqrt(worst);
  }

  // Вода собрана у дна и спокойна: ни одна частица не выше уровня покоя больше
  // чем на 1,5 шага, центр масс у дна, и каждая частица движется относительно
  // бутылки медленнее speed.
  function settled(w, body, speed) {
    const { n, d, R, A, area, lz } = w;
    if (!n) return true;
    localize(w, body);
    const level = area / (2 * R);
    let height = 0;
    for (let i = 0; i < n; i++) {
      const z = lz[i] + A;
      if (z > level + 1.5 * d) return false;
      height += z / n;
    }
    return height <= level / 2 + 0.5 * d && maxSpeed(w, body) < speed;
  }

  // Вода из n частиц массы dm в полости [-R, R] × [-A, A], занимающая площадь area.
  // mb, jb — масса и инерция твёрдого тела, к которому относятся стенки.
  function create({ n, dm, mb, jb, R, A, area, config }) {
    const cfg = { ...CONFIG, ...config },
      own = n ? area / n : 0,
      d = n ? Math.sqrt((2 * own) / Math.sqrt(3)) : 1,
      h = cfg.support * d;
    const { all, beyond } = Kernel.latticeSums(cfg.support),
      rho0 = all * cfg.density,
      wallScale = beyond / rho0 / Kernel.halfPlane((d * Math.sqrt(3)) / 4 / h);
    const water = {
      ...buffers(n),
      n, dm, mb, jb, R, A, area, cfg, d, h, rho0, wallScale,
      core: cfg.core * d,
      margin: cfg.wall * d,
      radius: n ? Math.sqrt(own / Math.PI) : 0,
      pairs: 0, cores: 0, walls: 0, keys: 0, lastStep: 0, cos: 1, sin: 0,
      floorImpulse: 0,
      sweepsUsed: 0,
    };
    water.localize = (body) => localize(water, body);
    water.geometry = (body) => geometry(water, body);
    water.solve = (body, contacts, dt, restitution, friction) =>
      Solve.solve(water, body, contacts, dt, restitution, friction);
    water.damp = (dt) => damp(water, dt);
    water.correct = (body, fixed, keepMomentum) => Shift.correct(water, body, fixed, keepMomentum);
    water.relaxAll = (body, g) => Shift.relaxAll(water, body, g);
    water.settled = (body, speed) => settled(water, body, speed);
    water.maxSpeed = (body) => maxSpeed(water, body);
    water.substeps = (body, dt) =>
      n ? Math.min(cfg.substeps, Math.max(1, Math.ceil((maxSpeed(water, body) * dt) / (cfg.courant * d)))) : 1;
    // Свободное движение: тяжесть, перенос и подъём вместе с корпусом.
    water.kick = (body, dt, g) => {
      body.vy -= g * dt;
      for (let i = 0; i < n; i++) water.uy[i] -= g * dt;
    };
    water.drift = (body, dt) => {
      body.x += dt * body.vx;
      body.y += dt * body.vy;
      body.th += dt * body.w;
      for (let i = 0; i < n; i++) {
        water.px[i] += dt * water.ux[i];
        water.py[i] += dt * water.uy[i];
      }
    };
    water.lift = (dy) => {
      for (let i = 0; i < n; i++) water.py[i] += dy;
    };
    water.kinetic = () => {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += water.ux[i] * water.ux[i] + water.uy[i] * water.uy[i];
      return 0.5 * dm * sum;
    };
    water.heightSum = () => {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += water.py[i];
      return sum;
    };
    return water;
  }

  return { create, CONFIG };
})();
if (typeof module !== "undefined") module.exports = FlipWater;
