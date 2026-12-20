"use strict";
const Flip = (() => {
  const g = 9.81,
    rad = Math.PI / 180;
  // По фотографии масштабируем только высоты. Ширина известна из измерения.
  const outline = [
    [0, 24],
    [6, 27],
    [12, 29],
    [30, 31],
    [46, 30],
    [56, 27],
    [75, 27],
    [110, 30],
    [150, 33],
    [166, 32],
    [181, 29],
    [195, 24],
    [210, 13],
    [218, 13],
    [220, 15],
    [235, 15],
  ];
  const cache = new Map();
  // Центр и момент инерции оболочки нужны и в полёте, и при обработке удара.
  function geometry(height = 232, b = 0.024) {
    const key = height + ":" + b;
    if (cache.has(key)) return cache.get(key);
    const scale = height / 235,
      H = 0.2 * scale,
      zb = 0.112 * scale;
    const profile = outline.map(([z, r]) => [z * scale, z ? r : b * 1000]);
    let area = 0,
      moment = 0,
      inertia = 0,
      volume = 0;
    for (let i = 1; i < profile.length; i++) {
      const [z0, r0] = profile[i - 1],
        [z1, r1] = profile[i],
        dz = z1 - z0,
        dr = r1 - r0;
      // Двух узлов Гаусса достаточно для моментов на линейном участке профиля.
      for (const u of [0.5 - 0.5 / Math.sqrt(3), 0.5 + 0.5 / Math.sqrt(3)]) {
        const z = z0 + u * dz,
          r = r0 + u * dr,
          weight = r * Math.hypot(dz, dr);
        area += weight;
        moment += weight * z;
        inertia += weight * ((z - zb * 1000) ** 2 + (r * r) / 2);
      }
      const lo = Math.max(z0, 12 * scale),
        hi = Math.min(z1, 212 * scale);
      if (hi > lo) {
        const a = r0 + (dr * (lo - z0)) / dz - 0.4,
          c = r0 + (dr * (hi - z0)) / dz - 0.4;
        volume += (Math.PI * (hi - lo) * (a * a + a * c + c * c)) / 3000;
      }
    }
    const result = {
      profile,
      H,
      zb,
      jb: (inertia / area) * 1e-6,
      centre: moment / area,
      volume,
    };
    cache.set(key, result);
    return result;
  }
  const nominal = geometry();
  const launch = { h: 0.4, v: 2.8, a: 84, w: 18, tilt: 0, az: 18 };
  // Обе массы в граммах с крышкой. Принимаем плотность воды равной 1 г/мл.
  const fullGrams = 552.8,
    emptyGrams = 26.5;
  const defaults = {
    cap: fullGrams - emptyGrams,
    height: 232,
    mb: emptyGrams / 1000,
    e: 0.12,
    mu: 0.4,
    b: 0.024,
    spin: 0,
    dt: 0.0005,
    iterations: 24,
    // Доли, заданные для опорного интервала 2 мс.
    pic: 0.12,
    separation: 0.41,
    nx: 9,
    particleCols: 31,
    particleRows: 48,
    // Лимит времени наблюдения после удара, не требование к длительности стойки.
    observation: 5,
    maxSweeps: 768,
    divergenceTolerance: 0.1,
    // Ограничения переноса в единицах расстояния между частицами и радианах.
    cfl: 0.175,
    turnLimit: 0.005,
  };
  const vec = (n) => new Float64Array(n),
    clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
  function classifyOutcome({ hit, tippedOver, win }) {
    if (Math.abs(hit.turns) !== 1) return "wrong_turns";
    if (!hit.base) return "not_on_bottom";
    if (tippedOver) return "tipped";
    return win ? "success" : "unstable";
  }

  // Свободная поверхность PIC/FLIP. Сетка MAC вращается вместе с бутылкой.
  // x,z — координаты маркеров в бутылке, u,v — абсолютные скорости в её базисе.
  // На каждом шаге давление и контакт со столом меняют скорость одной оболочки.
  // Вода не переходит на другую модель после удара.
  // У изолированной пары за 2 мс остаётся 1−2a исходного дефицита расстояния.
  // Для PIC аналогично масштабируем остаток скорости, не разрешённый сеткой.
  const referenceTime = 0.002;
  function relaxation(fraction, h) {
    return -Math.expm1(Math.log1p(-fraction) * (h / referenceTime));
  }
  function simulate(V, options = {}, override = {}, record = true) {
    const p = { ...launch, ...defaults, ...options, ...override };
    const { cap, mb, nx, dt, iterations, pic } = p;
    if (!(V >= 0 && V <= cap && nx >= 3 && dt > 0 && iterations > 0))
      throw Error("Проверьте параметры модели");
    if (!(pic >= 0 && pic <= 1 && p.separation >= 0 && p.separation < 0.5))
      throw Error("Проверьте коэффициенты сглаживания");
    if (
      !(
        p.observation > 0 &&
        p.turnLimit > 0 &&
        p.cfl > 0 &&
        p.maxSweeps > 0 &&
        p.divergenceTolerance > 0
      )
    )
      throw Error("Проверьте параметры контроля шага");
    const { H, zb, jb, profile } = geometry(p.height, p.b);
    const A = H / 2,
      R = Math.sqrt((cap * 1e-6) / (Math.PI * H)),
      fill = V / cap;
    const nz = Math.round((A / R) * nx),
      dx = (2 * R) / nx,
      dz = H / nz,
      ratio = dx / dz;
    const m = V / 1000,
      M = mb + m,
      wet = V > 0 && V < cap;
    // В пределе без воздуха используем инерцию полного сосуда.
    const shell = wet ? mb : M,
      J = mb * jb + (wet ? 0 : (m * (R * R + A * A)) / 3);
    // Сетка частиц занимает начальный слой воды, сетка давления — всю полость.
    const cols = p.particleCols,
      rows = p.particleRows,
      N = wet ? cols * rows : 0;
    if (
      ![nx, nz, cols, rows].every((v) => Number.isInteger(v) && v > 0) ||
      nz < 3
    )
      throw Error("Проверьте размеры сеток");
    const dm = N ? m / N : 0,
      cellMass = (cap * 0.001) / (nx * nz);
    // Масса частицы зависит от объёма. Пороги соответствуют заполнению
    // 50 % для ячейки жидкости и 95 % для отрыва от стенки.
    const perCell = wet ? cellMass / dm : 0;
    const x = vec(N),
      z = vec(N),
      u = vec(N),
      v = vec(N);
    let th = p.tilt * rad,
      c = Math.cos(th),
      s = Math.sin(th),
      W = p.w;
    let X = 0,
      Y = 0,
      U = 0,
      B = 0,
      t = 0,
      impulse = 0,
      waterJ = 0;
    let cx = 0,
      cz = 0,
      I = J,
      px = 0,
      pz = 0,
      L = 0,
      K = 0;
    const frames = [];
    let hit = null,
      win = false,
      tippedOver = false,
      steps = 0,
      drift = 0,
      maxDiv = 0;
    let flightSteps = 0,
      driveSteps = 0,
      peakGain = 0,
      angleDrift = 0;
    const foot = (angle) =>
      p.b * Math.cos(rad * Math.abs((((angle % 72) + 108) % 72) - 36));
    const left = foot(p.az + 36),
      right = foot(p.az);
    const vertices = profile.flatMap(([h, r]) =>
      [-1, 1].map((sign) => ({
        x: sign * (h ? r / 1000 : sign < 0 ? left : right),
        z: h / 1000 - zb,
        base: h === 0,
        arm: 0,
        y: 0,
        normal: 0,
        tangent: 0,
        target: 0,
      })),
    );
    const contacts = [];
    for (let i = 0; i < N; i++) {
      const a = (2 * ((i % cols) + 0.5)) / cols - 1,
        b = (2 * (Math.floor(i / cols) + 0.5)) / rows - 1;
      x[i] = a * R;
      z[i] = -A + A * fill * (1 + b);
      u[i] = -W * z[i] + p.spin * W * R * (1 - a * a) * b;
      v[i] = W * x[i] - p.spin * W * A * fill * a * (1 - b * b);
    }
    // Импульсы, удвоенная кинетическая энергия и момент инерции относительно ЦМ.
    function moments() {
      let sx = 0,
        sz = 0,
        su = 0,
        sv = 0,
        sl = 0,
        si = 0,
        sk = 0;
      for (let i = 0; i < N; i++) {
        const a = x[i],
          b = z[i],
          q = u[i],
          r = v[i];
        sx += a;
        sz += b;
        su += q;
        sv += r;
        sl += a * r - b * q;
        si += a * a + b * b;
        sk += q * q + r * r;
      }
      cx = (dm * sx) / M;
      cz = (dm * sz) / M;
      px = shell * U + dm * su;
      pz = shell * B + dm * sv;
      L = J * W + dm * sl - cx * pz + cz * px;
      I = J + dm * si - M * (cx * cx + cz * cz);
      K = shell * (U * U + B * B) + J * W * W + dm * sk;
    }
    moments();
    const vx = p.v * Math.cos(p.a * rad),
      vy = p.v * Math.sin(p.a * rad);
    U = c * vx + s * vy - px / M;
    B = -s * vx + c * vy - pz / M;
    for (let i = 0; i < N; i++) {
      u[i] += U;
      v[i] += B;
    }
    X = -c * cx + s * cz;
    Y = p.h - s * cx - c * cz;
    moments();
    // Два смещённых поля скоростей. На внешних гранях скорость задаёт стенка.
    const stride = nx + 2,
      len = stride * (nz + 2),
      index = (i) => new Int32Array(i);
    const gx = vec(len),
      gz = vec(len),
      wx = vec(len),
      wz = vec(len),
      oldX = vec(len),
      oldZ = vec(len);
    const occ = vec(len),
      active = index(len),
      ax = vec(len),
      az = vec(len),
      lever = vec(len),
      inverse = vec(len),
      pressure = vec(len);
    // Пока бутылка в руке, её движение задаёт видеозапись.
    // Реакцию давления принимает рука, а не свободный корпус.
    let held = false;
    const fixed = vec(len);
    const ix = index(N),
      iz = index(N),
      fx = vec(N),
      fz = vec(N),
      hx = vec(N),
      hz = vec(N);
    let count = 0;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = (j + 1) * stride + i + 1;
        ax[k] = i === 0 ? -1 : i === nx - 1 ? 1 : 0;
        az[k] = j === 0 ? -ratio : j === nz - 1 ? ratio : 0;
        lever[k] = ((i + 0.5) * dx - R) * az[k] - ((j + 0.5) * dz - A) * ax[k];
        const fluid =
          2 - Math.abs(ax[k]) + ratio * (2 * ratio - Math.abs(az[k]));
        fixed[k] = 1 / fluid;
        inverse[k] =
          1 /
          (fluid +
            cellMass * ((ax[k] ** 2 + az[k] ** 2) / shell + lever[k] ** 2 / J));
      }
    function splat(field, weight, k, a, b, value) {
      const l = (1 - a) * (1 - b),
        r = a * (1 - b),
        q = (1 - a) * b,
        d = a * b;
      field[k] += l * value;
      weight[k] += l;
      field[k + 1] += r * value;
      weight[k + 1] += r;
      field[k + stride] += q * value;
      weight[k + stride] += q;
      field[k + stride + 1] += d * value;
      weight[k + stride + 1] += d;
    }
    function interp(field, k, a, b) {
      return (
        (1 - b) * ((1 - a) * field[k] + a * field[k + 1]) +
        b * ((1 - a) * field[k + stride] + a * field[k + stride + 1])
      );
    }
    function transfer() {
      gx.fill(0);
      gz.fill(0);
      wx.fill(0);
      wz.fill(0);
      occ.fill(0);
      pressure.fill(0);
      count = 0;
      for (let i = 0; i < N; i++) {
        const a = x[i] / dx + nx / 2,
          b = z[i] / dz + nz / 2;
        const l = Math.floor(a),
          j = Math.floor(b),
          k = (j + 1) * stride + l + 1;

        const aa = clamp(a - 0.5, 0, nx - 1),
          bb = clamp(b - 0.5, 0, nz - 1);
        ix[i] = (Math.floor(bb) + 1) * stride + l + 1;
        fx[i] = a - l;
        hz[i] = bb - Math.floor(bb);
        iz[i] = (j + 1) * stride + Math.floor(aa) + 1;
        fz[i] = b - j;
        hx[i] = aa - Math.floor(aa);
        const center = (Math.floor(bb) + 1) * stride + Math.floor(aa) + 1;
        const q = hx[i],
          r = hz[i];
        occ[center] += (1 - q) * (1 - r);
        occ[center + 1] += q * (1 - r);
        occ[center + stride] += (1 - q) * r;
        occ[center + stride + 1] += q * r;
        splat(gx, wx, ix[i], fx[i], hz[i], u[i] - U + W * z[i]);
        splat(gz, wz, iz[i], hx[i], fz[i], v[i] - B - W * x[i]);
      }
      for (let k = 0; k < len; k++) {
        if (occ[k] >= 0.5 * perCell) active[count++] = k;
        if (wx[k]) gx[k] /= wx[k];
        if (wz[k]) gz[k] /= wz[k];
      }
      oldX.set(gx);
      oldZ.set(gz);
      for (let j = 1; j <= nz; j++)
        gx[j * stride + 1] = gx[j * stride + nx + 1] = 0;
      for (let i = 1; i <= nx; i++)
        gz[stride + i] = gz[(nz + 1) * stride + i] = 0;
    }
    // Выбор контактов по реальному контуру, с учётом поворота пяти опор.
    function detect() {
      contacts.length = 0;
      let depth = Infinity,
        first;
      if (Y < 0.14)
        for (const o of vertices) {
          o.y = s * o.x + c * o.z;
          o.arm = c * o.x - s * o.z;
          const gap = Y + o.y;
          if (gap < depth) {
            first = o;
            depth = gap;
          }
          if (gap > 0.00002) continue;
          o.normal = o.tangent = 0;
          const speed = s * U + c * B + o.arm * W;
          o.target = speed < -0.18 ? -p.e * speed : 0;
          contacts.push(o);
        }
      if (depth < 0) Y -= depth;
      if (!hit && contacts.length) {
        const turns = Math.round(th / (2 * Math.PI));
        hit = {
          t,
          th,
          w: W,
          angle: wrap(th),
          base: first.base,
          turns,
          firstTouchOnBottomAfterOneTurn: first.base && Math.abs(turns) === 1,
        };
      }
    }
    function table() {
      for (let i = 0; i < contacts.length; i++) {
        const o = contacts[i];
        const dn = Math.max(
          -o.normal,
          (o.target - s * U - c * B - o.arm * W) /
            (1 / shell + (o.arm * o.arm) / J),
        );
        o.normal += dn;
        U += (dn * s) / shell;
        B += (dn * c) / shell;
        W += (dn * o.arm) / J;
        const lim = p.mu * o.normal;
        const d =
          clamp(
            o.tangent -
              (c * U - s * B - o.y * W) / (1 / shell + (o.y * o.y) / J),
            -lim,
            lim,
          ) - o.tangent;
        o.tangent += d;
        U += (d * c) / shell;
        B -= (d * s) / shell;
        W -= (d * o.y) / J;
      }
    }
    // Проекция на нулевую дивергенцию. В воздухе давление равно нулю.
    // Граничный импульс одновременно меняет поступательную и угловую скорости тары.
    let totalSweeps = 0,
      pressureMisses = 0;
    function residual(u0, v0, w0) {
      let peak = 0;
      for (let n = 0; n < count; n++) {
        const k = active[n];
        const div =
          gx[k + 1] -
          gx[k] +
          ratio * (gz[k + stride] - gz[k]) +
          ax[k] * (U - u0) +
          az[k] * (B - v0) +
          lever[k] * (W - w0);
        if (
          (ax[k] || az[k]) &&
          occ[k] < 0.95 * perCell &&
          pressure[k] === 0 &&
          div > 0
        )
          continue;
        peak = Math.max(peak, Math.abs(div) / dx);
      }
      return peak;
    }
    function project(u0, v0, w0) {
      const minimum = contacts.length ? iterations * 2 : iterations;
      const sweeps = Math.max(p.maxSweeps, minimum);
      for (let pass = 0; pass < sweeps; pass++) {
        if (contacts.length) table();
        for (let n = 0; n < count; n++) {
          const k = active[pass % 2 ? n : count - 1 - n];
          const div =
            gx[k + 1] -
            gx[k] +
            ratio * (gz[k + stride] - gz[k]) +
            ax[k] * (U - u0) +
            az[k] * (B - v0) +
            lever[k] * (W - w0);
          let d = -div * (held ? fixed[k] : inverse[k]) * 1.38;
          if ((ax[k] || az[k]) && occ[k] < 0.95 * perCell)
            d = Math.max(-pressure[k], d);
          pressure[k] += d;
          if (ax[k] !== 1) gx[k + 1] += d;
          if (ax[k] !== -1) gx[k] -= d;
          if (az[k] !== ratio) gz[k + stride] += ratio * d;
          if (az[k] !== -ratio) gz[k] -= ratio * d;
          if (!held && (ax[k] || az[k])) {
            U += (ax[k] * cellMass * d) / shell;
            B += (az[k] * cellMass * d) / shell;
            W += (lever[k] * cellMass * d) / J;
          }
        }
        totalSweeps++;
        if (
          pass + 1 >= minimum &&
          ((pass + 1) % 8 === 0 || pass + 1 === sweeps)
        ) {
          const err = residual(u0, v0, w0);
          if (err <= p.divergenceTolerance || pass + 1 === sweeps) {
            maxDiv = Math.max(maxDiv, err);
            if (err > p.divergenceTolerance) pressureMisses++;
            break;
          }
        }
      }
      for (let j = 1; j <= nz; j++) {
        const d = U - u0 - (W - w0) * ((j - 0.5) * dz - A);
        gx[j * stride + 1] = gx[j * stride + nx + 1] = d;
      }
      let bottom = 0;
      for (let i = 1; i <= nx; i++) {
        const d = B - v0 + (W - w0) * ((i - 0.5) * dx - R);
        gz[stride + i] = gz[(nz + 1) * stride + i] = d;
        bottom += pressure[stride + i];
      }
      if (hit) waterJ += Math.max(0, bottom * cellMass * ratio);
    }
    // Сглаживаем только слишком близкие пары. Смещения взаимно противоположны.
    // Для поиска соседей используем ячейки размером с расстояние между
    // частицами. Размер сетки давления не влияет на радиус раздвигания.
    const distance = wet ? 1.07 * Math.sqrt((2 * R * H * fill) / N) : 0,
      d2 = distance * distance,
      bucket = Math.max(distance, (2 * R) / 96),
      pitch = Math.ceil((2 * R) / bucket) + 2,
      head = index(pitch * (Math.ceil(H / bucket) + 2)),
      next = index(N),
      margin = Math.min(0.4 * distance, (0.5 * H * fill) / rows);
    function separate(h) {
      const shift = relaxation(2 * p.separation, h) / 2;
      head.fill(-1);
      for (let i = 0; i < N; i++) {
        const k =
          (1 + Math.floor((z[i] + A) / bucket)) * pitch +
          1 +
          Math.floor((x[i] + R) / bucket);
        for (let a = -pitch; a <= pitch; a += pitch)
          for (let b = -1; b <= 1; b++) {
            for (let j = head[k + a + b]; j >= 0; j = next[j]) {
              const rx = x[i] - x[j],
                rz = z[i] - z[j],
                r2 = rx * rx + rz * rz;
              if (r2 >= d2 || r2 < 1e-20) continue;
              const w = shift * (distance / Math.sqrt(r2) - 1);
              x[i] += w * rx;
              z[i] += w * rz;
              x[j] -= w * rx;
              z[j] -= w * rz;
            }
          }
        next[i] = head[k];
        head[k] = i;
      }
    }
    function advance(h, prescribedTurn) {
      const u0 = U,
        v0 = B,
        w0 = W;
      const oldCx = X + c * cx - s * cz,
        oldCy = Y + s * cx + c * cz;
      let tx = px,
        tz = pz,
        spin = L,
        limit = K;
      if (wet) transfer();
      project(u0, v0, w0);
      for (const o of contacts) {
        const a = s * o.normal + c * o.tangent,
          b = c * o.normal - s * o.tangent;
        tx += a;
        tz += b;
        spin += (o.x - cx) * b - (o.z - cz) * a;
        impulse += o.normal;
      }
      if (hit && hit.t === t) {
        hit.J = impulse;
      }
      const turn = prescribedTurn ?? h * W,
        ct = Math.cos(turn),
        st = Math.sin(turn);
      let maxVel = 0;
      const memory = 1 - relaxation(pic, h);
      for (let i = 0; i < N; i++) {
        const a = interp(gx, ix[i], fx[i], hz[i]),
          b = interp(gz, iz[i], hx[i], fz[i]);
        const du = u[i] - u0 + w0 * z[i] - interp(oldX, ix[i], fx[i], hz[i]);
        const dv = v[i] - v0 - w0 * x[i] - interp(oldZ, iz[i], hx[i], fz[i]);
        let q = u0 - w0 * z[i] + a + memory * du,
          r = v0 + w0 * x[i] + b + memory * dv;
        const rx = a + u0 - U + (W - w0) * z[i],
          rz = b + v0 - B - (W - w0) * x[i];
        maxVel = Math.max(maxVel, Math.abs(rx), Math.abs(rz));
        x[i] = clamp(x[i] + h * rx, -R + margin, R - margin);
        z[i] = clamp(z[i] + h * rz, -A + margin, A - margin);
        u[i] = q;
        v[i] = r;
      }
      if (wet) separate(h);
      th += turn;
      c = Math.cos(th);
      s = Math.sin(th);
      const axg = -g * h * s,
        azg = -g * h * c;
      for (let i = 0; i < N; i++) {
        x[i] = clamp(x[i], -R + margin, R - margin);
        z[i] = clamp(z[i], -A + margin, A - margin);
        const a = ct * u[i] + st * v[i] + axg,
          b = ct * v[i] - st * u[i] + azg;
        u[i] = a;
        v[i] = b;
      }
      if (held) return maxVel;
      const a = ct * U + st * B + axg;
      B = ct * B - st * U + azg;
      U = a;
      const dxCM = (ct * tx + st * tz) / M,
        dzCM = (ct * tz - st * tx) / M;
      const Xc = oldCx + h * (c * dxCM - s * dzCM),
        Yc = oldCy + h * (s * dxCM + c * dzCM) - (g * h * h) / 2;
      // Устраняем ошибку переноса частиц на сетку общей поправкой движения.
      // Предел энергии применяется к внутреннему движению, не к полёту центра масс.
      const budget = limit - (tx * tx + tz * tz) / M;
      moments();
      const goalX = dxCM + axg,
        goalZ = dzCM + azg;
      const res = K - (px * px + pz * pz) / M - (L * L) / I;
      const available = budget - (spin * spin) / I;
      const scale =
        res > 1e-12 && res > available
          ? Math.sqrt(Math.max(0, available) / res)
          : 1;
      const dw = (spin - scale * L) / I,
        dU = goalX - (scale * px) / M + cz * dw,
        dB = goalZ - (scale * pz) / M - cx * dw;
      W = W * scale + dw;
      if (hit && hit.t === t) hit.after = W;
      U = U * scale + dU;
      B = B * scale + dB;
      for (let i = 0; i < N; i++) {
        u[i] = scale * u[i] + dU - dw * z[i];
        v[i] = scale * v[i] + dB + dw * x[i];
      }
      px = M * goalX;
      pz = M * goalZ;
      L = spin;
      K =
        M * (goalX * goalX + goalZ * goalZ) +
        (spin * spin) / I +
        Math.max(0, res) * scale * scale;
      X = Xc - c * cx + s * cz;
      Y = Yc - s * cx - c * cz;
      return maxVel;
    }
    function save() {
      frames.push({
        X,
        Y,
        xc: X + c * cx - s * cz,
        yc: Y + s * cx + c * cz,
        z: zb + cz,
        zw: wet ? zb + (cz * M) / m : zb,
        th,
        t,
        w: W,
        impulse,
        waterJ,
        mx: x.slice(),
        mz: z.slice(),
      });
    }
    let vmax = 0,
      last = -1;
    // Точность движения стенки и переноса воды задают независимые ограничения.
    // dt остаётся верхней границей. Нулевые скорости не сокращают шаг.
    function timeStep() {
      const spacing = wet ? Math.min(distance, dx, dz) : Math.min(dx, dz);
      // Плавное совместное ограничение не даёт скачков при смене
      // ведущего ограничения. Все три слагаемых имеют размерность с⁻².
      return (
        1 /
        Math.sqrt(
          1 / (dt * dt) +
            (W / p.turnLimit) ** 2 +
            (vmax / (p.cfl * spacing)) ** 2,
        )
      );
    }
    // Время отсчитывается от выпуска. Коэффициенты задают движение
    // в системе, где поступательная скорость корпуса при выпуске нулевая.
    // Постоянный перенос после интегрирования согласует скорость общего ЦМ
    // с параболой полёта без изменения относительных скоростей жидкости.
    function driveByHand({ D, ang, x: horizontal, y: vertical }) {
      const angle = (r) =>
        p.tilt * rad +
        p.w * D * r +
        r * r * (ang[0] + r * (ang[1] + r * ang[2]));
      const position = (ab, r) => r * r * (ab[0] + r * ab[1]);
      const velocity = (ab, r) => (r * (2 * ab[0] + 3 * r * ab[1])) / D;
      function prescribe(r) {
        th = angle(r);
        c = Math.cos(th);
        s = Math.sin(th);
        W = p.w + (r * (2 * ang[0] + r * (3 * ang[1] + 4 * r * ang[2]))) / D;
        X = position(horizontal, r);
        Y = position(vertical, r);
        const xx = velocity(horizontal, r),
          yy = velocity(vertical, r);
        U = c * xx + s * yy;
        B = -s * xx + c * yy;
      }
      held = true;
      t = -D;
      prescribe(-1);
      for (let i = 0; i < N; i++) {
        u[i] = U - W * z[i];
        v[i] = B + W * x[i];
      }
      while (t < -1e-10) {
        if (record && t - last >= 0.009) {
          moments();
          save();
          last = t;
        }
        const h = Math.min(-t, timeStep());
        if (!(h > 0) || ++steps > 90000)
          throw Error("Неустойчивый шаг разгона");
        const turn = angle((t + h) / D) - th;
        vmax = advance(h, turn);
        t += h;
        prescribe(t / D);
      }
      t = 0;
      prescribe(0);
      held = false;
      moments();
      const du = c * vx + s * vy - px / M,
        dv = -s * vx + c * vy - pz / M;
      U += du;
      B += dv;
      for (let i = 0; i < N; i++) {
        u[i] += du;
        v[i] += dv;
      }
      moments();
      X = -c * cx + s * cz;
      Y = p.h - s * cx - c * cz;
      for (const f of frames) {
        const dx = X + (c * du - s * dv) * f.t,
          dy = Y + (s * du + c * dv) * f.t;
        f.X += dx;
        f.xc += dx;
        f.Y += dy;
        f.yc += dy;
      }
      last = -1;
    }
    if (p.drive) driveByHand(p.drive);
    const releaseWater = wet ? zb + (cz * M) / m : null;
    const releaseL = L;
    driveSteps = steps;
    const releaseEnergy = K / 2 + M * g * p.h;
    let touchEnergy;
    while (t < 5 + p.observation) {
      if (!hit) {
        const energy = K / 2 + M * g * (Y + s * cx + c * cz);
        peakGain = Math.max(peakGain, energy - releaseEnergy);
        angleDrift = Math.max(angleDrift, Math.abs(L - releaseL));
        touchEnergy = energy;
        flightSteps = steps - driveSteps;
      }
      const yBeforeCorrection = Y;
      detect();
      if (hit && hit.t === t) {
        // Независимый пересчёт по скоростям корпуса и частиц до первого удара.
        const old = [cx, cz, px, pz, L, I, K];
        moments();
        angleDrift = Math.abs(L - releaseL);
        touchEnergy = K / 2 + M * g * (yBeforeCorrection + s * cx + c * cz);
        [cx, cz, px, pz, L, I, K] = old;
      }
      if (hit) {
        if (Math.abs(wrap(th)) > Math.PI / 3) tippedOver = true;
        const failed = tippedOver || !hit.firstTouchOnBottomAfterOneTurn;
        const standing =
          !failed &&
          Math.abs(wrap(th)) < rad &&
          Math.abs(Y - zb) < 0.001 &&
          Math.abs(W) < 0.25 &&
          Math.abs(s * U + c * B) < 0.03;
        if (standing) {
          const floor = !wet || zb + (cz * M) / m < zb - A + A * fill + 0.004;
          if (floor && Math.abs((s * px + c * pz) / M) < 0.06) win = true;
        }
        if (
          win ||
          (!record && failed) ||
          (failed && t >= hit.t + 1.5) ||
          t >= hit.t + p.observation
        )
          break;
      }
      if (record && (t - last >= 0.009 || hit?.t === t)) {
        save();
        last = t;
      }
      if (!hit)
        drift = Math.max(
          drift,
          Math.hypot(
            X + c * cx - s * cz - vx * t,
            Y + s * cx + c * cz - p.h - vy * t + (g * t * t) / 2,
          ),
        );
      let h = timeStep();
      if (!hit && Y < 0.16) {
        let time = h;
        for (const o of vertices) {
          const height = Y + s * o.x + c * o.z;
          const vy = s * U + c * B + (c * o.x - s * o.z) * W;
          if (vy < 0) time = Math.min(time, -height / vy);
        }
        h = Math.min(h, Math.max(1e-6, time));
      }
      if (!Number.isFinite(h) || ++steps > 90000)
        throw Error("Неустойчивый шаг");
      vmax = advance(h);
      t += h;
    }
    if (!hit) throw Error("Нет касания");
    if (record) save();
    const outcome = classifyOutcome({ hit, tippedOver, win });
    return {
      hit,
      win,
      outcome,
      releaseL,
      driveSteps,
      flightSteps,
      peakGain,
      angleDrift,
      releaseEnergy,
      touchEnergy,
      releaseWater,
      frames,
      waterJ,
      impulse,
      steps,
      drift,
      maxDiv,
      totalSweeps,
      pressureMisses,
      t,
      R,
      A,
      zb,
      nx,
      nz,
      V,
      p,
      left,
      right,
      tippedOver,
    };
  }
  // Четыре исходных азимута и четыре промежуточных в периоде пяти опор.
  function azimuths(id) {
    return Array.from(
      { length: 8 },
      (_, j) => (id * 43.07764 + 18 * (j % 4) + (j >= 4 ? 9 : 0)) % 72,
    ).sort((a, b) => a - b);
  }
  return {
    azimuths,
    simulate,
    relaxation,
    defaults,
    launch,
    fullGrams,
    emptyGrams,
    geometry,
    profile: nominal.profile,
    wrap,
    rad,
    zb: nominal.zb,
    g,
  };
})();
if (typeof module !== "undefined") module.exports = Flip;
