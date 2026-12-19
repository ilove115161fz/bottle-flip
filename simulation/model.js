// Бутылка и вода движутся в вертикальной плоскости. В формулах используются единицы СИ.
// В полёте метод Ритца описывает течение тремя полями скорости без сжатия жидкости.
// Материальные точки переносят массу и позволяют восстановить свободную поверхность.
// В момент первого контакта со столом переходим к семи продольным полосам по умолчанию.
// Полоса — часть сечения, в которой вода после удара движется вдоль оси бутылки.
// Порция — непрерывный отрезок воды в полосе. При столкновении порции сливаются.
// Через дно и крышку вода передаёт корпусу импульс и меняет его вращение.
// Объём задаётся в мл, размеры профиля в мм, углы выпуска в градусах.
"use strict";
const Flip = (() => {
  const g = 9.81,
    rad = Math.PI / 180;
  // Порог стойки проверяем одновременно для корпуса и жидкости, без выдержки по времени.
  const STAND = {
    tilt: rad,
    heightErr: 0.001,
    spin: 0.25,
    speed: 0.03,
    waterGap: 0.001,
    waterSpeed: 0.05,
  };
  const CONTACT = {
    searchHeight: 0.133, // м, выше этой отметки ни одна вершина не достигает стола
    tableGap: 2e-6, // м
    waterGap: 1e-8, // м, допуск для объединения порций
    minBounceSpeed: 0.18, // м/с, подавление дребезга
    impulseTolerance: 1e-8, // Н·с
    iterations: 32,
    bisections: 16,
    tippingAngle: Math.PI / 3,
  };
  const TIME = {
    failureReplay: 0.85,
    landingLimit: 3,
    safetyLimit: 5,
    frameInterval: 0.006,
    epsilon: 1e-9,
  };
  const MAX_ATTEMPTS = 6,
    MAX_ENERGY_GAIN = 0.1;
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
    dt: 0.002,
    nx: 7,
    eps: 0.002,
  };
  const vec = (n) => new Float64Array(n),
    clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
  // Обращаем цифры индекса в заданном основании для равномерного покрытия интервала.
  function halton(index, base) {
    let value = 0,
      weight = 1;
    while (index) {
      weight /= base;
      value += weight * (index % base);
      index = Math.floor(index / base);
    }
    return value;
  }
  // Один индекс Холтона задаёт одинаковые условия для всех объёмов.
  function sample(i, mean = launch, scale = 1) {
    const r = (b, w) => scale * w * (2 * halton(i, b) - 1);
    return {
      w: mean.w + r(2, 4),
      v: mean.v + r(3, 0.4),
      a: mean.a + r(5, 6),
      h: mean.h + r(7, 0.1),
      tilt: mean.tilt + r(11, 12),
      az: 72 * halton(i, 13),
    };
  }
  const N = 6;
  // Разложение Холецкого на месте экономит выделение памяти на каждом шаге.
  function factor(M) {
    for (let i = 0; i < N; i++)
      for (let j = 0; j <= i; j++) {
        let a = M[i * N + j];
        for (let k = 0; k < j; k++) a -= M[i * N + k] * M[j * N + k];
        M[i * N + j] = i === j ? Math.sqrt(a) : a / M[j * N + j];
      }
  }
  // Прямой и обратный ход по уже построенному треугольному множителю.
  function solve(M, v) {
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < i; j++) v[i] -= M[i * N + j] * v[j];
      v[i] /= M[i * N + i];
    }
    for (let i = N - 1; i >= 0; i--) {
      for (let j = i + 1; j < N; j++) v[i] -= M[j * N + i] * v[j];
      v[i] /= M[i * N + i];
    }
  }
  // Рост энергии более чем на 10 % после удара указывает на ошибку дискретизации.
  // При нём или срыве интегрирования заново считаем тот же бросок с половинным
  // шагом. Всего не более шести попыток, включая исходный шаг.
  function simulate(V, launchOptions = {}, opt = {}, record = true) {
    const dt = opt.dt || launchOptions.dt || defaults.dt;
    for (let retry = 0; retry < MAX_ATTEMPTS; retry++) {
      const lastAttempt = retry === MAX_ATTEMPTS - 1;
      try {
        const result = integrate(
          V,
          launchOptions,
          { ...opt, dt: dt / 2 ** retry },
          record,
        );
        if (result.maxE > MAX_ENERGY_GAIN && !lastAttempt) continue;
        result.retry = retry;
        result.outcome = classifyOutcome(result);
        return result;
      } catch (err) {
        if (lastAttempt) throw err;
      }
    }
  }
  function classifyOutcome({ hit, tippedOver, win }) {
    if (Math.abs(hit.turns) !== 1) return "wrong_turns";
    if (!hit.base) return "not_on_bottom";
    if (tippedOver) return "tipped";
    return win ? "success" : "unstable";
  }

  // Обозначения в формулах:
  // q — две компоненты скорости корпуса, угловая скорость, три коэффициента течения.
  // H, A, R — высота, полувысота и радиус расчётной полости, zb — высота её центра.
  // f — доля заполнения, M — полная масса, mb и m — массы корпуса и воды.
  // m0, J0 — масса и инерция жёсткой части (при полном заполнении включают воду).
  // lanes — полосы с порциями, ends — порции, касающиеся дна или крышки.
  // X, Y, th — координаты центра корпуса и угол. S, I — моменты массы относительно него.
  // nx, nz — число элементов поперёк и вдоль слоя воды, dm — масса одного элемента.
  // B — базис скоростей, Q — матрица инерции, rhs — правая часть системы.

  function integrate(V, launchOptions, opt, record) {
    // ── Подготовка ──
    const params = { ...launch, ...defaults, ...launchOptions, ...opt },
      { cap, e, mu, b: footRadius, spin, dt, nx, eps } = params;
    if (!(V >= 0 && V <= cap && dt > 0 && nx >= 2))
      throw Error("Некорректные параметры");
    const { H, zb, jb, profile } = geometry(params.height, footRadius),
      A = H / 2,
      mb = params.mb,
      Jb = mb * jb;
    const f = V / cap,
      m = V / 1000,
      M = mb + m,
      R = Math.sqrt((cap * 1e-6) / (Math.PI * H)),
      aspect = R / A;
    const wet = V > 0 && V < cap,
      nz = Math.ceil(Math.max(1.65, (f * A) / R) * nx),
      n = wet ? nx * nz : 0;
    const dm = n ? m / n : 0,
      m0 = n ? mb : M,
      J0 = n ? Jb : Jb + (m * (R * R + A * A)) / 3;
    const mx = vec(n),
      mz = vec(n),
      B = vec(2 * N),
      Q = vec(N * N),
      rhs = vec(N),
      q = vec(N);
    const frames = [];
    let X = 0,
      Y = 0,
      t = 0,
      th = params.tilt * rad,
      c = Math.cos(th),
      s = Math.sin(th),
      hit = null,
      win = false;
    let maxDrift = 0,
      impulse = 0,
      settledAt = null,
      tippedOver = false;
    const hcm = (-m * A * (1 - f)) / M;
    for (let i = 0; i < n; i++) {
      mx[i] = R * ((2 * (i % nx) + 1) / nx - 1);
      mz[i] = A * ((f * (2 * Math.floor(i / nx) + 1)) / nz - 1);
    }
    // Знак течения выбран так, что положительное вращение увлекает воду справа к дну.
    q[2] = params.w;
    q[3] = -spin * params.w * R;
    X = s * hcm;
    Y = params.h - c * hcm;
    const vx = params.v * Math.cos(params.a * rad),
      vy = params.v * Math.sin(params.a * rad);
    // ── Полёт ──
    function basis(x, z) {
      const u = x / R,
        v = z / A,
        d = 1 - u * u,
        h = 1 - v * v;
      B[0] = 1;
      B[1] = 0;
      B[2] = -z;
      B[3] = -aspect * d * v;
      B[4] = (aspect * d * (1 - 3 * v * v)) / 2;
      B[5] = -aspect * d * v * u;
      B[6] = 0;
      B[7] = 1;
      B[8] = x;
      B[9] = u * h;
      B[10] = u * h * v;
      B[11] = ((3 * u * u - 1) * h) / 2;
    }
    let du = 0,
      dv = 0;
    for (let i = 0; i < n; i++) {
      basis(mx[i], mz[i]);
      du += dm * B[3] * q[3];
      dv += dm * B[9] * q[3];
    }
    q[0] = c * vx + s * vy + params.w * hcm - du / M;
    q[1] = -s * vx + c * vy - dv / M;
    // Ограничиваем деформацию за подшаг, чтобы точки не пересекли стенку.
    function move(dt) {
      const sub = Math.max(
        1,
        Math.ceil(
          (dt * (Math.abs(q[3]) + 2 * Math.abs(q[4]) + 2 * Math.abs(q[5]))) /
            (0.28 * A),
        ),
      );
      if (sub > 1000 || !Number.isFinite(sub)) throw Error("Нестабильный шаг");
      const step = dt / sub;
      for (let i = 0; i < n; i++) {
        let x = mx[i],
          z = mz[i];
        for (let j = 0; j < sub; j++) {
          basis(x, z);
          const a = B[3] * q[3] + B[4] * q[4] + B[5] * q[5],
            d = B[9] * q[3] + B[10] * q[4] + B[11] * q[5];
          basis(x + 0.5 * step * a, z + 0.5 * step * d);
          x += step * (B[3] * q[3] + B[4] * q[4] + B[5] * q[5]);
          z += step * (B[9] * q[3] + B[10] * q[4] + B[11] * q[5]);
        }
        mx[i] = x;
        mz[i] = z;
      }
    }
    // Проекция Даламбера учитывает перенос ускорения из лабораторной системы в оси корпуса.
    function accel() {
      Q.fill(0);
      rhs.fill(0);
      Q[0] = Q[7] = m0;
      Q[14] = J0;
      Q[21] = Q[28] = Q[35] = n ? eps * m : 1;
      const w = q[2],
        a = q[3],
        d = q[4],
        l = q[5];
      for (let i = 0; i < n; i++) {
        const x = mx[i],
          z = mz[i],
          u = x / R,
          v = z / A,
          D = 1 - u * u,
          F = 1 - v * v;
        basis(x, z);
        const U = B[3] * a + B[4] * d + B[5] * l,
          W = B[9] * a + B[10] * d + B[11] * l;
        const ux =
          (aspect *
            (2 * u * v * a -
              u * (1 - 3 * v * v) * d +
              (3 * u * u - 1) * v * l)) /
          R;
        const uz = (-aspect * D * (a + 3 * v * d + u * l)) / A,
          wx = (F * (a + v * d + 3 * u * l)) / R;
        const ax = dm * (w * w * x + 2 * w * W - ux * U - uz * W);
        const az = dm * (w * w * z - 2 * w * U - wx * U + ux * W);
        for (let j = 0; j < N; j++) {
          const bx = B[j],
            bz = B[j + N];
          rhs[j] += bx * ax + bz * az;
          for (let h = 0; h <= j; h++)
            Q[j * N + h] += dm * (bx * B[h] + bz * B[h + N]);
        }
      }
      factor(Q);
      solve(Q, rhs);
    }
    function snapshot() {
      let x = 0,
        z = 0;
      if (bulk) {
        z = S;
      } else
        for (let i = 0; i < n; i++) {
          x += dm * mx[i];
          z += dm * mz[i];
        }
      const xc = X + (c * x - s * z) / M,
        yc = Y + (s * x + c * z) / M;
      if (!hit)
        maxDrift = Math.max(
          maxDrift,
          Math.hypot(xc - vx * t, yc - params.h - vy * t + 0.5 * g * t * t),
        );
      frames.push({
        t,
        X,
        Y,
        th,
        w: q[2],
        xc,
        yc,
        z: zb + z / M,
        zw: wet ? zb + z / m : zb,
        mx: bulk ? null : mx.slice(),
        mz: bulk ? null : mz.slice(),
        impulse,
        waterJ,
        lanes: bulk ? lanes.map((l) => l.map((a) => [a.z, a.size])) : null,
      });
    }
    // ── Первый контакт ──
    const foot = (angle) =>
      footRadius * Math.cos(rad * Math.abs((((angle % 72) + 108) % 72) - 36));
    const left = foot(params.az + 36),
      right = foot(params.az);
    const vertices = [];
    for (const [z, r] of profile)
      for (const side of [-1, 1]) {
        const x = z ? side * r * 0.001 : side === 1 ? right : -left;
        vertices.push([x, z * 0.001 - zb, z]);
      }
    const contacts = vertices.map(() => ({ jn: vec(N), jt: vec(N) })),
      active = [];
    // ── Переход к полосам ──
    const lanes = [],
      ends = [],
      cloud = [];
    let bulk = false,
      remap = 0,
      shift = 0,
      vx0 = 0,
      vz0 = 0,
      W = 0,
      S = 0,
      I = 0,
      det = 0;
    function inertia() {
      S = 0;
      I = J0;
      for (const lane of lanes)
        for (const a of lane) {
          S += a.mass * a.z;
          I += a.mass * (a.z * a.z + (a.size * a.size) / 12);
        }
      det = M * I - S * S;
    }
    function remesh() {
      const old = energy();
      let px = mb * q[0],
        pz = mb * q[1],
        L = Jb * q[2],
        cmx = 0,
        cmz = 0;
      for (let i = 0; i < n; i++) {
        const x = mx[i],
          z = mz[i];
        basis(x, z);
        let a = 0,
          d = 0;
        for (let j = 0; j < N; j++) {
          a += B[j] * q[j];
          d += B[6 + j] * q[j];
        }
        cloud.push({ x, z, a, d, mass: dm, size: (H * f) / nz });
        px += dm * a;
        pz += dm * d;
        L += dm * (x * d - z * a);
        cmx += dm * x;
        cmz += dm * z;
      }
      cloud.sort((a, b) => a.x - b.x);
      let Lz = 0,
        uz = 0;
      for (let j = 0; j < nx; j++) {
        const lane = cloud
          .slice(j * nz, (j + 1) * nz)
          .sort((a, b) => a.z - b.z);
        lanes.push(lane);
        const size = lane[0].size,
          parts = [];
        // Изотоническая регрессия сохраняет порядок порций и минимизирует сдвиг их центров.
        for (let l = 0; l < nz; l++) {
          const a = lane[l];
          a.x = ((2 * j + 1) / nx - 1) * R;
          let mean = a.z - size * (l + 0.5),
            count = 1;
          while (parts.length && parts.at(-1).mean > mean) {
            const last = parts.pop();
            mean =
              (last.mean * last.count + mean * count) / (last.count + count);
            count += last.count;
          }
          parts.push({ mean, count });
        }
        let l = 0;
        for (const part of parts)
          for (let i = 0; i < part.count; i++) {
            const a = lane[l];
            a.z = clamp(part.mean, -A, A - H * f) + size * (l + 0.5);
            l++;
            Lz += dm * a.x * a.d;
            uz += dm * a.d;
          }
      }
      inertia();
      // После переноса сохраняем момент относительно общего центра масс.
      // Стол фиксирует высоту, поэтому компенсируем только горизонтальный сдвиг.
      // Ограничиваем энергию относительного движения, если перенос её увеличил.
      const spinCM = L - (cmx * pz - cmz * px) / M;
      L = spinCM - (S * px) / M;
      X += (c * cmx - s * (cmz - S)) / M;
      shift = (s * cmx + c * (cmz - S)) / M;
      vx0 = (I * px + S * (L - Lz)) / det;
      W = (M * (L - Lz) + S * px) / det;
      vz0 = (pz - uz) / mb;
      let en = mb * (vx0 * vx0 + vz0 * vz0) + Jb * W * W;
      for (const a of cloud)
        en += dm * ((vx0 - W * a.z) ** 2 + a.d * a.d + (W * a.size) ** 2 / 12);
      const Jcm =
        I - (S * S) / M + cloud.reduce((r, a) => r + dm * a.x * a.x, 0);
      const ws = spinCM / Jcm;
      const minK = (px * px + pz * pz) / M + ws * spinCM;
      const oldK = 2 * (old - M * g * Y - g * (s * cmx + c * cmz));
      if (en > oldK && en > minK) {
        const scale = Math.sqrt(Math.max(0, (oldK - minK) / (en - minK)));
        const vs = (px + S * ws) / M;
        vx0 = vs + scale * (vx0 - vs);
        vz0 = pz / M + scale * (vz0 - pz / M);
        W = ws + scale * (W - ws);
        for (const a of cloud) {
          const u = pz / M + ws * a.x;
          a.d = u + scale * (a.d - u);
        }
      }
      remap = (bulkEnergy() - old) / old;
    }
    // ── Удар и посадка ──
    function settle() {
      // При слиянии сохраняем осевой импульс. После коррекции координат восстанавливаем вращение.
      const px = M * vx0 - S * W,
        L = I * W - S * vx0;
      ends.length = 0;
      for (const lane of lanes) {
        let count = 0;
        for (let j = 0; j < lane.length; j++) {
          let a = lane[j];
          lane[count++] = a;
          while (count > 1) {
            const d = lane[count - 2],
              gap = a.z - d.z - (a.size + d.size) / 2;
            if (
              gap > CONTACT.waterGap ||
              (gap > -CONTACT.waterGap && a.d > d.d)
            )
              break;
            const total = d.mass + a.mass;
            d.z = (d.z * d.mass + a.z * a.mass) / total;
            d.d = (d.d * d.mass + a.d * a.mass) / total;
            d.size += a.size;
            d.mass = total;
            count--;
            a = d;
          }
        }
        lane.length = count;
        for (let j = 0; j < lane.length; j++) {
          const a = lane[j],
            lo = j
              ? lane[j - 1].z + (lane[j - 1].size + a.size) / 2
              : -A + a.size / 2;
          a.z = Math.max(lo, a.z);
        }
        for (let j = lane.length - 1; j >= 0; j--) {
          const a = lane[j],
            hi =
              j === lane.length - 1
                ? A - a.size / 2
                : lane[j + 1].z - (lane[j + 1].size + a.size) / 2;
          a.z = Math.min(hi, a.z);
          if (Math.abs(a.z) + a.size / 2 >= A - CONTACT.waterGap) {
            a.dir = a.z < 0 ? 1 : -1;
            a.imp = 0;
            ends.push(a);
          }
        }
      }
      inertia();
      vx0 = (I * px + S * L) / det;
      W = (M * L + S * px) / det;
    }
    function bulkEnergy() {
      let E = m0 * (vx0 * vx0 + vz0 * vz0) + J0 * W * W;
      for (const lane of lanes)
        for (const a of lane)
          E +=
            a.mass *
            ((vx0 - W * a.z) ** 2 + a.d * a.d + (W * a.size) ** 2 / 12);
      return 0.5 * E + M * g * Y + g * c * S;
    }
    function drift(h) {
      // В свободно падающей системе импульс постоянен, но центр корпуса смещается относительно него.
      const px = M * vx0 - S * W;
      let pz = m0 * vz0,
        L = I * W - S * vx0;
      for (const lane of lanes)
        for (const a of lane) {
          pz += a.mass * a.d;
          L += a.mass * a.x * a.d;
        }
      const da = h * W,
        ct = Math.cos(da),
        st = Math.sin(da);
      X += h * (c * vx0 - s * vz0);
      Y += h * (s * vx0 + c * vz0) - 0.5 * g * h * h;
      th += da;
      c = Math.cos(th);
      s = Math.sin(th);
      L += h * (vz0 * px - vx0 * pz);
      for (const lane of lanes)
        for (const a of lane) {
          const vel = vx0 - W * a.z;
          a.z += h * (a.d - vz0 - W * a.x) + 0.5 * h * h * W * W * a.z;
          a.d = ct * a.d - st * vel;
          L -= a.mass * a.x * a.d;
        }
      vz0 = ct * vz0 - st * vx0;
      inertia();
      const rotatedPx = ct * px + st * pz;
      vx0 = (I * rotatedPx + S * L) / det - h * g * s;
      W = (M * L + S * rotatedPx) / det;
      vz0 -= h * g * c;
      for (const lane of lanes) for (const a of lane) a.d -= h * g * c;
    }
    function response(out, x, z, r) {
      out[0] = (I * x + S * r) / det;
      out[1] = z / m0;
      out[2] = (S * x + M * r) / det;
      return x * out[0] + z * out[1] + r * out[2];
    }
    let waterJ = 0;
    function contact() {
      const first = !hit;
      let depth = Infinity,
        index = -1;
      active.length = 0;
      if (Y < CONTACT.searchHeight)
        for (let i = 0; i < vertices.length; i++) {
          const v = vertices[i],
            x = v[0],
            z = v[1],
            y = s * x + c * z,
            gap = Y + y;
          if (gap < depth) {
            depth = gap;
            index = i;
          }
          if (gap > CONTACT.tableGap) continue;
          const o = contacts[i];
          o.x = c * x - s * z;
          o.y = y;
          o.pn = o.pt = 0;
          active.push(o);
        }
      if (first) {
        if (depth > 0) return;
        hit = {
          t,
          th,
          w: q[2],
          angle: wrap(th),
          base: vertices[index][2] === 0,
          turns: Math.round(th / (2 * Math.PI)),
          vy: s * q[0] + c * q[1],
        };
        hit.firstTouchOnBottomAfterOneTurn =
          hit.base && Math.abs(hit.turns) === 1;
        if (!record && !hit.firstTouchOnBottomAfterOneTurn) return;
        if (record) snapshot();
        if (wet) remesh();
        else {
          vx0 = q[0];
          vz0 = q[1];
          W = q[2];
          inertia();
        }
        bulk = true;
      }
      if (depth < 0) Y -= depth;
      settle();
      for (const o of active) {
        const normal = s * vx0 + c * vz0 + o.x * W;
        o.target = normal < -CONTACT.minBounceSpeed ? -e * normal : 0;
        o.kn = response(o.jn, s, c, o.x);
        o.kt = response(o.jt, c, -s, -o.y);
      }
      for (const a of ends)
        a.inv = 1 / (1 / a.mass + 1 / m0 + (M * a.x * a.x) / det);
      // Стол может только толкать. Касательная составляющая ограничена трением
      // Кулона. На торцах сосуда передаём только нормальный импульс.
      for (let j = 0; j < CONTACT.iterations; j++) {
        let change = 0;
        for (const o of active) {
          const d = Math.max(
            -o.pn,
            (o.target - (s * vx0 + c * vz0 + o.x * W)) / o.kn,
          );
          o.pn += d;
          vx0 += o.jn[0] * d;
          vz0 += o.jn[1] * d;
          W += o.jn[2] * d;
          const l =
            clamp(
              o.pt - (c * vx0 - s * vz0 - o.y * W) / o.kt,
              -mu * o.pn,
              mu * o.pn,
            ) - o.pt;
          o.pt += l;
          vx0 += o.jt[0] * l;
          vz0 += o.jt[1] * l;
          W += o.jt[2] * l;
          change += Math.abs(l) + Math.abs(d);
        }
        for (const a of ends) {
          const deltaImpulse = Math.max(
            -a.imp,
            a.dir * (vz0 + W * a.x - a.d) * a.inv,
          );
          a.imp += deltaImpulse;
          change += Math.abs(deltaImpulse);
          const d = a.dir * deltaImpulse;
          a.d += d / a.mass;
          vz0 -= d / m0;
          vx0 -= (S * a.x * d) / det;
          W -= (M * a.x * d) / det;
        }
        if (change < CONTACT.impulseTolerance) break;
      }
      for (const o of active) impulse += o.pn;
      for (const a of ends) if (a.dir === 1) waterJ += a.imp;
      if (first) {
        hit.J = impulse;
        hit.after = W;
        hit.postVy = s * vx0 + c * vz0;
      }
      q[0] = vx0;
      q[1] = vz0;
      q[2] = W;
    }
    function isStanding() {
      const steady =
        Math.abs(wrap(th)) < STAND.tilt &&
        Math.abs(Y - zb) < STAND.heightErr &&
        Math.abs(W) < STAND.spin &&
        Math.abs(s * vx0 + c * vz0) < STAND.speed;
      if (!steady || !wet) return steady;
      return lanes.every((lane) => {
        if (lane.length !== 1) return false;
        const [portion] = lane;
        const lowerEdge = portion.z - portion.size / 2;
        const axialSpeed = portion.d - vz0 - W * portion.x;
        return (
          lowerEdge < -A + STAND.waterGap &&
          Math.abs(axialSpeed) < STAND.waterSpeed
        );
      });
    }
    const tx = vec(n),
      tz = vec(n),
      prev = vec(N);
    const energy = () => {
      let sum =
        m0 * (q[0] ** 2 + q[1] ** 2) +
        J0 * q[2] ** 2 +
        eps * m * (q[3] ** 2 + q[4] ** 2 + q[5] ** 2);
      for (let i = 0; i < n; i++) {
        basis(mx[i], mz[i]);
        let a = 0,
          b = 0;
        for (let j = 0; j < N; j++) {
          a += B[j] * q[j];
          b += B[j + 6] * q[j];
        }
        sum += dm * (a * a + b * b);
      }
      return (
        sum / 2 +
        M * g * Y +
        dm * g * mx.reduce((r, x, i) => r + s * x + c * mz[i], 0)
      );
    };
    const E0 = energy();
    let error = 0,
      maxE = 0;
    // ── Интегрирование по времени ──
    // Сила тяжести одинаково ускоряет корпус и воду, её добавляем в лабораторной системе.
    let stepIndex = 0;
    if (record) snapshot();
    while (!hit || t < hit.t + TIME.landingLimit - TIME.epsilon) {
      if (t > TIME.safetyLimit || !Number.isFinite(Y + th))
        throw Error("Расчёт не сошёлся");
      const h = hit ? Math.min(dt, hit.t + TIME.landingLimit - t) : dt;
      if (bulk) {
        drift(h);
        t += h;
      } else {
        const oldX = X,
          oldY = Y,
          oldT = th;
        const Xv = c * q[0] - s * q[1],
          Yv = s * q[0] + c * q[1],
          w0 = q[2];
        prev.set(q);
        tx.set(mx);
        tz.set(mz);
        accel();
        const cx = Math.cos(th + 0.5 * h * w0),
          sx = Math.sin(th + 0.5 * h * w0);
        const vxh = Xv + 0.5 * h * (c * rhs[0] - s * rhs[1]),
          vyh = Yv + 0.5 * h * (s * rhs[0] + c * rhs[1] - g);
        move(0.5 * h);
        q[0] = cx * vxh + sx * vyh;
        q[1] = -sx * vxh + cx * vyh;
        for (let i = 2; i < N; i++) q[i] += 0.5 * h * rhs[i];
        accel();
        mx.set(tx);
        mz.set(tz);
        move(h);
        X += h * vxh;
        Y += h * vyh;
        th += h * q[2];
        t += h;
        c = Math.cos(th);
        s = Math.sin(th);
        const vx1 = Xv + h * (cx * rhs[0] - sx * rhs[1]),
          vy1 = Yv + h * (sx * rhs[0] + cx * rhs[1] - g);
        q[0] = c * vx1 + s * vy1;
        q[1] = -s * vx1 + c * vy1;
        for (let i = 2; i < N; i++) q[i] = prev[i] + h * rhs[i];
        // Уточняем момент удара внутри шага, иначе бросок будет зависеть от глубины проникновения в стол.
        if (Y < CONTACT.searchHeight) {
          const gap = (u) => {
            const a = oldT + u * (th - oldT),
              sa = Math.sin(a),
              ca = Math.cos(a);
            let bottom = 0;
            for (const pt of vertices)
              bottom = Math.min(bottom, sa * pt[0] + ca * pt[1]);
            return oldY + u * (Y - oldY) + bottom;
          };
          if (gap(1) <= 0) {
            let lo = 0,
              hi = 1;
            for (let i = 0; i < CONTACT.bisections; i++) {
              const mid = (lo + hi) / 2;
              if (gap(mid) > 0) lo = mid;
              else hi = mid;
            }
            X = oldX + hi * (X - oldX);
            Y = oldY + hi * (Y - oldY);
            th = oldT + hi * (th - oldT);
            s = Math.sin(th);
            c = Math.cos(th);
            t -= h * (1 - hi);
            for (let i = 0; i < N; i++) q[i] = prev[i] + hi * (q[i] - prev[i]);
            for (let i = 0; i < n; i++) {
              mx[i] = tx[i] + hi * (mx[i] - tx[i]);
              mz[i] = tz[i] + hi * (mz[i] - tz[i]);
            }
          }
        }
      }
      contact();
      if (hit) {
        if (!record && !hit.firstTouchOnBottomAfterOneTurn) break;
        if (Math.abs(wrap(th)) > CONTACT.tippingAngle) tippedOver = true;
        if (!record && tippedOver) break;
        // Успех фиксируем при наступлении стойки, а не по истечении заданного времени.
        if (!tippedOver && hit.firstTouchOnBottomAfterOneTurn && isStanding()) {
          win = true;
          settledAt = t;
        }
      }
      if (bulk) maxE = Math.max(maxE, (bulkEnergy() - E0) / E0);
      const stop =
        win ||
        (hit &&
          (((!hit.firstTouchOnBottomAfterOneTurn || tippedOver) &&
            t >= hit.t + TIME.failureReplay) ||
            t >= hit.t + TIME.landingLimit - TIME.epsilon));
      if (record) {
        const E = bulk ? 0 : energy();
        if (!hit) error = Math.max(error, Math.abs(E - E0) / E0);
        if (
          ++stepIndex % Math.max(1, Math.round(TIME.frameInterval / dt)) ===
            0 ||
          (hit && t === hit.t) ||
          stop
        )
          snapshot();
      }
      if (stop) break;
    }
    return {
      win,
      hit,
      remap,
      shift,
      waterJ,
      frames,
      t,
      maxDrift,
      error,
      maxE,
      impulse,
      settledAt,
      tippedOver,
      R,
      A,
      zb,
      nx,
      nz,
      V,
      p: params,
      left,
      right,
    };
  }
  return {
    simulate,
    defaults,
    fullGrams,
    emptyGrams,
    launch,
    geometry,
    profile: nominal.profile,
    sample,
    wrap,
    rad,
    zb: nominal.zb,
    g,
  };
})();
if (typeof module !== "undefined") module.exports = Flip;
