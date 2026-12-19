// Связи по скоростям: проекционный метод Гаусса–Зейделя со сверхрелаксацией для
// плотностей частиц, минимального расстояния центров, стенок и стола. Все импульсы
// внутри системы взаимны, а при нулевом восстановлении каждый шаг метода не
// увеличивает кинетическую энергию.
"use strict";
const FlipSolve = (() => {
  // Контакты центров и стенок, которые могут стать активными за шаг dt.
  function collect(w, body, dt) {
    const { n, d, core, margin, R, A, lx, lz, px, py, cos, sin } = w;
    let cores = 0,
      walls = 0;
    for (let k = 0; k < w.pairs; k++) {
      const gap = w.pairR[k] - core;
      if (gap > 0.5 * d) continue;
      w.coreI[cores] = w.pairI[k];
      w.coreJ[cores] = w.pairJ[k];
      w.coreX[cores] = w.pairX[k];
      w.coreY[cores] = w.pairY[k];
      w.coreGap[cores] = gap;
      w.coreC[cores] = Math.max(0, gap) / dt;
      cores++;
    }
    // Порядок стенок: дно, крышка, левая, правая (нормали внутрь полости).
    // Запас на подлёт: за шаг частица сближается со стенкой не быстрее 8 м/с.
    const reach = margin + 0.75 * d + 8 * dt,
      inv = 1 / w.dm,
      invM = 1 / w.mb;
    for (let i = 0; i < n; i++)
      for (let side = 0; side < 4; side++) {
        const gap =
          (side === 0 ? lz[i] + A : side === 1 ? A - lz[i] : side === 2 ? lx[i] + R : R - lx[i]) -
          margin;
        if (gap > reach) continue;
        const nx = side === 0 ? -sin : side === 1 ? sin : side === 2 ? cos : -cos,
          ny = side === 0 ? cos : side === 1 ? -cos : side === 2 ? sin : -sin,
          rn = (px[i] - body.x) * ny - (py[i] - body.y) * nx;
        w.wallI[walls] = i;
        w.wallK[walls] = side;
        w.wallNX[walls] = nx;
        w.wallNY[walls] = ny;
        w.wallRN[walls] = rn;
        w.wallGap[walls] = gap;
        w.wallC[walls] = Math.max(0, gap) / dt;
        w.wallDen[walls] = inv + invM + (rn * rn) / w.jb;
        walls++;
      }
    w.cores = cores;
    w.walls = walls;
  }

  // Прикладывает прошлые импульсы и ослабляет их, если иначе выросла бы энергия.
  function warmStart(w, body, contacts, dt, friction) {
    const { n, px, py, ux, uy, start, other, gx, gy, sumX, sumY, wallX, wallY } = w,
      { press, bound, oldU, oldV, coreI, coreJ, coreX, coreY, coreC, coreP } = w,
      { wallI, wallK, wallNX, wallNY, wallRN, wallC, wallP, mb, jb, dm } = w;
    const inv = 1 / dm,
      invM = 1 / mb,
      invJ = 1 / jb;
    let vx = body.vx,
      vy = body.vy,
      om = body.w,
      gain = 0;
    const scale = w.lastStep > 0 ? Math.min(1, dt / w.lastStep) : 0;
    for (let i = 0; i < n; i++) {
      oldU[i] = ux[i];
      oldV[i] = uy[i];
    }
    for (let i = 0; i < n; i++) {
      press[i] = w.denom[i] > 0 ? scale * w.pressWarm[i] : 0;
      const p = press[i];
      if (p <= 0) continue;
      ux[i] -= p * (sumX[i] + wallX[i]) * inv;
      uy[i] -= p * (sumY[i] + wallY[i]) * inv;
      for (let a = start[i]; a < start[i + 1]; a++) {
        const j = other[a];
        ux[j] += p * gx[a] * inv;
        uy[j] += p * gy[a] * inv;
      }
      vx += p * wallX[i] * invM;
      vy += p * wallY[i] * invM;
      om += p * ((px[i] - body.x) * wallY[i] - (py[i] - body.y) * wallX[i]) * invJ;
      gain += p * bound[i];
    }
    for (let k = 0; k < w.cores; k++) {
      const i = coreI[k],
        j = coreJ[k],
        p = scale * w.coreWarm[i * n + j];
      coreP[k] = p;
      if (p <= 0) continue;
      ux[i] += p * coreX[k] * inv;
      uy[i] += p * coreY[k] * inv;
      ux[j] -= p * coreX[k] * inv;
      uy[j] -= p * coreY[k] * inv;
      gain += p * coreC[k];
    }
    for (let k = 0; k < w.walls; k++) {
      const i = wallI[k],
        p = scale * w.wallWarm[4 * i + wallK[k]];
      wallP[k] = p;
      if (p <= 0) continue;
      ux[i] += p * wallNX[k] * inv;
      uy[i] += p * wallNY[k] * inv;
      vx -= p * wallNX[k] * invM;
      vy -= p * wallNY[k] * invM;
      om -= p * wallRN[k] * invJ;
      gain += p * wallC[k];
    }
    for (const o of contacts) {
      o.pn *= scale;
      o.pt = Math.min(friction * o.pn, Math.max(-friction * o.pn, o.pt * scale));
      vx += o.pt * invM;
      vy += o.pn * invM;
      om += (o.x * o.pn - o.y * o.pt) * invJ;
      gain -= o.pn * o.target;
    }
    // Доля alpha прошлых импульсов, при которой двойственная функция не отрицательна.
    const { vx: vx0, vy: vy0, w: om0 } = body;
    let cross = mb * ((vx - vx0) * vx0 + (vy - vy0) * vy0) + jb * (om - om0) * om0,
      norm = mb * ((vx - vx0) ** 2 + (vy - vy0) ** 2) + jb * (om - om0) ** 2;
    for (let i = 0; i < n; i++) {
      const du = ux[i] - oldU[i],
        dv = uy[i] - oldV[i];
      cross += dm * (du * oldU[i] + dv * oldV[i]);
      norm += dm * (du * du + dv * dv);
    }
    const alpha = norm > 0 ? Math.min(1, Math.max(0, -(cross + gain) / norm)) : 1;
    if (alpha < 1) {
      for (let i = 0; i < n; i++) {
        ux[i] = oldU[i] + alpha * (ux[i] - oldU[i]);
        uy[i] = oldV[i] + alpha * (uy[i] - oldV[i]);
        press[i] *= alpha;
      }
      for (let k = 0; k < w.cores; k++) coreP[k] *= alpha;
      for (let k = 0; k < w.walls; k++) wallP[k] *= alpha;
      for (const o of contacts) {
        o.pn *= alpha;
        o.pt *= alpha;
      }
      vx = vx0 + alpha * (vx - vx0);
      vy = vy0 + alpha * (vy - vy0);
      om = om0 + alpha * (om - om0);
    }
    body.vx = vx;
    body.vy = vy;
    body.w = om;
  }

  // Проходы по связям: стенки, плотности, центры, стол.
  function sweeps(w, body, contacts, friction) {
    const { n, d, dm, px, py, ux, uy, start, other, gx, gy, sumX, sumY, wallX, wallY } = w,
      { press, bound, denom, coreI, coreJ, coreX, coreY, coreC, coreP } = w,
      { wallI, wallNX, wallNY, wallRN, wallC, wallP, wallDen, cfg } = w;
    const inv = 1 / dm,
      invM = 1 / w.mb,
      invJ = 1 / w.jb,
      relax = cfg.relax;
    let vx = body.vx,
      vy = body.vy,
      om = body.w,
      sweep = 0;
    for (; sweep < cfg.sweeps; sweep++) {
      let change = 0;
      for (let k = 0; k < w.walls; k++) {
        const i = wallI[k],
          nx = wallNX[k],
          ny = wallNY[k],
          rate = nx * (ux[i] - vx) + ny * (uy[i] - vy) - wallRN[k] * om;
        let p = wallP[k] - (relax * (rate + wallC[k])) / wallDen[k];
        if (p < 0) p = 0;
        const step = p - wallP[k];
        if (step === 0) continue;
        wallP[k] = p;
        ux[i] += step * nx * inv;
        uy[i] += step * ny * inv;
        vx -= step * nx * invM;
        vy -= step * ny * invM;
        om -= step * wallRN[k] * invJ;
        change = Math.max(change, Math.abs(step) * inv);
      }
      for (let i = 0; i < n; i++) {
        const bx = wallX[i],
          by = wallY[i],
          end = start[i + 1];
        let rate = (sumX[i] + bx) * ux[i] + (sumY[i] + by) * uy[i];
        for (let a = start[i]; a < end; a++) {
          const j = other[a];
          rate -= gx[a] * ux[j] + gy[a] * uy[j];
        }
        let rn = 0;
        if (bx !== 0 || by !== 0) {
          rn = (px[i] - body.x) * by - (py[i] - body.y) * bx;
          rate -= bx * vx + by * vy + rn * om;
        }
        let p = press[i] + (relax * (rate - bound[i])) / denom[i];
        if (!(p > 0)) p = 0;
        const step = p - press[i];
        if (step === 0) continue;
        press[i] = p;
        const k = step * inv;
        ux[i] -= k * (sumX[i] + bx);
        uy[i] -= k * (sumY[i] + by);
        for (let a = start[i]; a < end; a++) {
          const j = other[a];
          ux[j] += k * gx[a];
          uy[j] += k * gy[a];
        }
        vx += step * bx * invM;
        vy += step * by * invM;
        om += step * rn * invJ;
        // Поправка скорости роста плотности, умноженная на d, — масштаб скорости.
        change = Math.max(change, Math.abs(step) * denom[i] * d);
      }
      for (let k = 0; k < w.cores; k++) {
        const i = coreI[k],
          j = coreJ[k],
          ex = coreX[k],
          ey = coreY[k],
          rate = ex * (ux[i] - ux[j]) + ey * (uy[i] - uy[j]);
        let p = coreP[k] - relax * (rate + coreC[k]) * 0.5 * dm;
        if (p < 0) p = 0;
        const step = p - coreP[k];
        if (step === 0) continue;
        coreP[k] = p;
        const s = step * inv;
        ux[i] += s * ex;
        uy[i] += s * ey;
        ux[j] -= s * ex;
        uy[j] -= s * ey;
        change = Math.max(change, Math.abs(s));
      }
      for (const o of contacts) {
        const dn = Math.max(-o.pn, (o.target - (vy + o.x * om)) / o.kn);
        o.pn += dn;
        vy += dn * invM;
        om += o.x * dn * invJ;
        const limit = friction * o.pn,
          pt = Math.min(limit, Math.max(-limit, o.pt - (vx - o.y * om) / o.kt)),
          slip = pt - o.pt;
        o.pt = pt;
        vx += slip * invM;
        om -= o.y * slip * invJ;
        change = Math.max(change, (Math.abs(dn) + Math.abs(slip)) * invM);
      }
      if (change < cfg.tolerance) break;
    }
    w.sweepsUsed += sweep + 1;
    body.vx = vx;
    body.vy = vy;
    body.w = om;
  }

  // Запоминает импульсы для следующего шага и считает импульс воды на дно.
  function remember(w, dt) {
    const { n, press, floorG, coreI, coreJ, coreP, coreKeys, coreWarm, wallI, wallK, wallP } = w;
    w.lastStep = dt;
    w.pressWarm.set(press);
    w.wallWarm.fill(0);
    for (let k = 0; k < w.keys; k++) coreWarm[coreKeys[k]] = 0;
    let keys = 0,
      floor = 0;
    for (let i = 0; i < n; i++) floor += press[i] * floorG[i];
    for (let k = 0; k < w.cores; k++) {
      if (coreP[k] <= 0) continue;
      coreKeys[keys] = coreI[k] * n + coreJ[k];
      coreWarm[coreKeys[keys++]] = coreP[k];
    }
    for (let k = 0; k < w.walls; k++) {
      w.wallWarm[4 * wallI[k] + wallK[k]] = wallP[k];
      if (wallK[k] === 0) floor += wallP[k];
    }
    w.keys = keys;
    w.floorImpulse += floor;
  }

  // contacts — точки стола {x, y, pn, pt}: смещения от центра корпуса в мировых осях.
  function solve(w, body, contacts, dt, restitution, friction) {
    const { n, px, py, sumX, sumY, wallX, wallY, denom, bound, density } = w,
      inv = 1 / w.dm,
      invM = 1 / w.mb,
      invJ = 1 / w.jb;
    collect(w, body, dt);
    for (const o of contacts) {
      const normal = body.vy + o.x * body.w;
      o.target = normal < -restitution.minSpeed ? -restitution.e * normal : 0;
      o.kn = invM + o.x * o.x * invJ;
      o.kt = invM + o.y * o.y * invJ;
    }
    for (let i = 0; i < n; i++) {
      const sx = sumX[i] + wallX[i],
        sy = sumY[i] + wallY[i],
        rn = (px[i] - body.x) * wallY[i] - (py[i] - body.y) * wallX[i];
      // До этого в denom накоплены квадраты градиентов по соседям.
      denom[i] =
        (sx * sx + sy * sy + denom[i]) * inv +
        (wallX[i] * wallX[i] + wallY[i] * wallY[i]) * invM +
        rn * rn * invJ;
      // Допускаем рост плотности за шаг только до плотности покоя.
      bound[i] = Math.max(0, 1 - density[i]) / dt;
    }
    warmStart(w, body, contacts, dt, friction);
    sweeps(w, body, contacts, friction);
    remember(w, dt);
  }

  return { collect, solve };
})();
if (typeof module !== "undefined") module.exports = FlipSolve;
