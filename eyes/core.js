// Ядро исправления взгляда: геометрия глаз, сглаживание по времени и перерисовка радужки.
// Все координаты в пикселях выходного холста.

// Индексы точек MediaPipe Face Landmarker (478 точек, с радужкой).
export const EYES = [
  { contour: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], iris: 468, ring: [469, 470, 471, 472], up: 159, lo: 145 },
  { contour: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466], iris: 473, ring: [474, 475, 476, 477], up: 386, lo: 374 },
];
const NP = 16;               // точек контура
const EV = NP * 2 + 4;       // на глаз: контур, центр радужки (2), радиус, раскрытие
export const VEC = EV * 2;

// Из landmarks (нормированные 0..1) в плоский вектор чисел.
export function extract(lm, W, H) {
  if (!lm || lm.length < 478) return null;
  const v = new Float32Array(VEC);
  EYES.forEach((e, k) => {
    const o = k * EV;
    e.contour.forEach((i, j) => { v[o + j * 2] = lm[i].x * W; v[o + j * 2 + 1] = lm[i].y * H; });
    const cx = lm[e.iris].x * W, cy = lm[e.iris].y * H;
    let r = 0;
    e.ring.forEach(i => { r += Math.hypot(lm[i].x * W - cx, lm[i].y * H - cy); });
    r /= 4;
    const ew = Math.hypot(v[o] - v[o + 16], v[o + 1] - v[o + 17]) || 1;
    const op = Math.hypot(lm[e.up].x * W - lm[e.lo].x * W, lm[e.up].y * H - lm[e.lo].y * H) / ew;
    v[o + NP * 2] = cx; v[o + NP * 2 + 1] = cy; v[o + NP * 2 + 2] = r; v[o + NP * 2 + 3] = op;
  });
  return v;
}

// Геометрия глаза: ось от левого (на картинке) уголка к правому.
export function eyeFrame(v, k) {
  const o = k * EV;
  let ax = v[o], ay = v[o + 1], bx = v[o + 16], by = v[o + 17];
  if (ax > bx) { [ax, bx] = [bx, ax]; [ay, by] = [by, ay]; }
  const w = Math.hypot(bx - ax, by - ay) || 1;
  const ex = (bx - ax) / w, ey = (by - ay) / w;
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  const cx = v[o + NP * 2], cy = v[o + NP * 2 + 1];
  const dx = cx - mx, dy = cy - my;
  return { o, w, ex, ey, mx, my, cx, cy, r: v[o + NP * 2 + 2], open: v[o + NP * 2 + 3], u: (dx * ex + dy * ey) / w, v: (-dx * ey + dy * ex) / w };
}

// Средний взгляд обоих глаз (u — вправо по картинке, v — вниз), в долях ширины глаза.
export function gazeOf(vec) {
  const a = eyeFrame(vec, 0), b = eyeFrame(vec, 1);
  const wa = a.open, wb = b.open, s = wa + wb || 1;
  return { u: (a.u * wa + b.u * wb) / s, v: (a.v * wa + b.v * wb) / s, open: Math.min(a.open, b.open) };
}

export const OPEN_MIN = 0.13;
export const GAIN = 2.2;   // ниже — глаз почти закрыт (моргание), не трогаем
const smooth01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Строит трек по выборкам [{t, vec|null}] после первого прохода.
export function buildTrack(samples) {
  const n = samples.length;
  const light = new Array(n).fill(null);
  // Лёгкое сглаживание геометрии (убирает дрожание точек).
  for (let i = 0; i < n; i++) {
    if (!samples[i].vec) continue;
    const acc = new Float32Array(VEC); let ws = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) {
      const s = samples[j]; if (!s.vec) continue;
      const dt = s.t - samples[i].t; if (Math.abs(dt) > 0.12) continue;
      const w = Math.exp(-(dt * dt) / (2 * 0.045 * 0.045));
      for (let q = 0; q < VEC; q++) acc[q] += s.vec[q] * w;
      ws += w;
    }
    for (let q = 0; q < VEC; q++) acc[q] /= ws;
    light[i] = acc;
  }
  const g = light.map(v => v ? gazeOf(v) : null);
  // Сильное сглаживание взгляда (~0.4 с): от него остаётся только медленное «живое» движение.
  const heavy = g.map((gi, i) => {
    if (!gi) return null;
    let su = 0, sv = 0, ws = 0;
    for (let j = i; j >= 0 && samples[i].t - samples[j].t < 1.2; j--) add(j);
    for (let j = i + 1; j < n && samples[j].t - samples[i].t < 1.2; j++) add(j);
    function add(j) {
      const gj = g[j]; if (!gj || gj.open < OPEN_MIN * 1.3) return;
      const dt = samples[j].t - samples[i].t, w = Math.exp(-(dt * dt) / (2 * 0.4 * 0.4));
      su += gj.u * w; sv += gj.v * w; ws += w;
    }
    return ws > 0 ? { u: su / ws, v: sv / ws } : { u: gi.u, v: gi.v };
  });
  return { t: samples.map(s => s.t), light, g, heavy };
}

// Состояние трека в момент времени t (линейная интерполяция между выборками).
export function trackAt(tr, t) {
  const ts = tr.t; let lo = 0, hi = ts.length - 1;
  if (hi < 0) return null;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ts[m] <= t) lo = m; else hi = m; }
  const pick = i => tr.light[i] ? { vec: tr.light[i], g: tr.g[i], h: tr.heavy[i] } : null;
  const A = pick(lo), B = pick(hi);
  if (lo === hi || !B || t <= ts[lo]) return A && Math.abs(ts[lo] - t) < 0.25 ? A : (B && Math.abs(ts[hi] - t) < 0.25 ? B : null);
  if (!A) return Math.abs(ts[hi] - t) < 0.25 ? B : null;
  if (t >= ts[hi]) return B;
  if (ts[hi] - ts[lo] > 0.5) return null;
  const k = (t - ts[lo]) / (ts[hi] - ts[lo]);
  const vec = new Float32Array(VEC);
  for (let q = 0; q < VEC; q++) vec[q] = A.vec[q] + (B.vec[q] - A.vec[q]) * k;
  const L = (a, b) => a + (b - a) * k;
  return { vec, g: { u: L(A.g.u, B.g.u), v: L(A.g.v, B.g.v), open: L(A.g.open, B.g.open) }, h: { u: L(A.h.u, B.h.u), v: L(A.h.v, B.h.v) } };
}

// Насколько сдвинуть радужку (в долях ширины глаза) по настройкам.
// p = {strength 0..1, tu, tv}  — tu/tv: поправка «куда смотреть» в долях ширины глаза.
export function shiftFor(st, p) {
  const s = p.strength;
  const uo = (1 - s) * st.h.u + s * p.tu, vo = (1 - s) * st.h.v + s * p.tv;
  const cl = (x, m) => Math.max(-m, Math.min(m, x));
  const fade = smooth01(OPEN_MIN, OPEN_MIN * 1.6, st.g.open);
  // Нейросеть занижает движения радужки примерно вдвое (проверено на тестах), поэтому усиливаем.
  const G = p.gain || GAIN;
  return { du: cl((uo - st.g.u) * G, 0.22) * fade, dv: cl((vo - st.g.v) * G, 0.12) * fade };
}

// Знаковое расстояние до многоугольника (плюс — внутри).
function sdPoly(px, py, P) {
  let d = Infinity, inside = false;
  for (let i = 0, j = NP - 1; i < NP; j = i++) {
    const xi = P[i * 2], yi = P[i * 2 + 1], xj = P[j * 2], yj = P[j * 2 + 1];
    const ex = xi - xj, ey = yi - yj, wx = px - xj, wy = py - yj;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
    const dx = wx - ex * t, dy = wy - ey * t, dd = dx * dx + dy * dy;
    if (dd < d) d = dd;
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
  }
  d = Math.sqrt(d);
  return inside ? d : -d;
}

// Перерисовывает глаза на ctx (кадр уже нарисован).
export function renderEyes(ctx, W, H, vec, sh) {
  if (Math.abs(sh.du) + Math.abs(sh.dv) < 1e-4) return;
  const fr = [eyeFrame(vec, 0), eyeFrame(vec, 1)];
  const jobs = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  fr.forEach((f, k) => {
    const sx = (sh.du * f.ex - sh.dv * f.ey) * f.w, sy = (sh.du * f.ey + sh.dv * f.ex) * f.w;
    if (Math.hypot(sx, sy) < 0.3 || f.open < OPEN_MIN || f.w < 6) return;
    const P = vec.subarray(f.o, f.o + NP * 2);
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (let i = 0; i < NP; i++) { bx0 = Math.min(bx0, P[i * 2]); bx1 = Math.max(bx1, P[i * 2]); by0 = Math.min(by0, P[i * 2 + 1]); by1 = Math.max(by1, P[i * 2 + 1]); }
    const pad = 3 + Math.ceil(f.r * 0.3 + 2 * Math.hypot(sx, sy));
    bx0 = Math.floor(Math.min(bx0, f.cx - f.r) - pad); by0 = Math.floor(Math.min(by0, f.cy - f.r) - pad);
    bx1 = Math.ceil(Math.max(bx1, f.cx + f.r) + pad); by1 = Math.ceil(Math.max(by1, f.cy + f.r) + pad);
    jobs.push({ k, f, P, sx, sy, bx0, by0, bx1, by1 });
    x0 = Math.min(x0, bx0); y0 = Math.min(y0, by0); x1 = Math.max(x1, bx1); y1 = Math.max(y1, by1);
  });
  if (!jobs.length) return;
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
  const bw = x1 - x0, bh = y1 - y0;
  if (bw <= 2 || bh <= 2 || bw * bh > 600000) return;
  const img = ctx.getImageData(x0, y0, bw, bh);
  const out = img.data, src = new Uint8ClampedArray(out);
  const mask = new Float32Array(bw * bh);

  const sample = (x, y, c) => { // билинейно из исходника, координаты холста
    x -= x0 + 0.5; y -= y0 + 0.5;
    const ix = Math.max(0, Math.min(bw - 2, Math.floor(x))), iy = Math.max(0, Math.min(bh - 2, Math.floor(y)));
    const fx = Math.max(0, Math.min(1, x - ix)), fy = Math.max(0, Math.min(1, y - iy));
    const i00 = (iy * bw + ix) * 4, i10 = i00 + 4, i01 = i00 + bw * 4, i11 = i01 + 4;
    for (let q = 0; q < 3; q++) c[q] = (src[i00 + q] * (1 - fx) + src[i10 + q] * fx) * (1 - fy) + (src[i01 + q] * (1 - fx) + src[i11 + q] * fx) * fy;
  };
  const c1 = [0, 0, 0];

  for (const J of jobs) {
    const { f, P, sx, sy } = J;
    const feather = Math.max(1, f.w * 0.06), inset = f.w * 0.005;
    const ax0 = Math.max(x0, J.bx0), ay0 = Math.max(y0, J.by0), ax1 = Math.min(x1, J.bx1), ay1 = Math.min(y1, J.by1);
    // 1) маска глазной щели
    for (let y = ay0; y < ay1; y++) for (let x = ax0; x < ax1; x++) {
      const d = sdPoly(x + 0.5, y + 0.5, P);
      mask[(y - y0) * bw + (x - x0)] = Math.max(0, Math.min(1, (d - inset) / feather + 0.5));
    }
    // 2) плавное поле сдвига: радужка переносится целиком, белок вокруг немного
    //    растягивается/сжимается, у век сдвиг сходит на нет (дыр и заплаток нет).
    const R = f.r * 1.15, S = Math.hypot(sx, sy), F = Math.max(2.2 * S, 0.7 * f.r);
    const ncx = f.cx + sx, ncy = f.cy + sy;
    for (let y = ay0; y < ay1; y++) for (let x = ax0; x < ax1; x++) {
      const mi = (y - y0) * bw + (x - x0), M = mask[mi];
      if (M <= 0) continue;
      const px = x + 0.5, py = y + 0.5;
      const w = (1 - smooth01(R, R + F, Math.hypot(px - ncx, py - ncy))) * M;
      if (w <= 0.002) continue;
      sample(px - sx * w, py - sy * w, c1);
      const i = mi * 4;
      out[i] = c1[0]; out[i + 1] = c1[1]; out[i + 2] = c1[2];
    }
  }
  ctx.putImageData(img, x0, y0);
}

// ---------- Режим «Эталон»: глаза вместе с веками берутся с кадра, где человек смотрит в камеру ----------
// ref = { data: Uint8ClampedArray (W*H*4), vec } — кадр-эталон и его точки.
// p = { strength 0..1 }, mem — состояние между кадрами (сглаживание цвета).
const EA = 0.66, EB = 0.46, EOFF = 0.03; // полуоси маски вокруг глаза (в ширинах глаза) и сдвиг вниз
export function renderRef(ctx, W, H, vec, ref, p, mem) {
  if (!ref || p.strength <= 0) return;
  const cur = [eyeFrame(vec, 0), eyeFrame(vec, 1)], rf = [eyeFrame(ref.vec, 0), eyeFrame(ref.vec, 1)];
  // поворот головы влево-вправо меняет соотношение ширин глаз; при сильном отличии от эталона ослабляем
  const yaw = Math.abs(Math.log((cur[0].w / cur[1].w) / (rf[0].w / rf[1].w)));
  const fyaw = 1 - smooth01(0.1, 0.25, yaw);
  if (fyaw <= 0) return;
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (const f of cur) {
    const R = f.w * (EA + 0.05);
    x0 = Math.min(x0, f.mx - R); x1 = Math.max(x1, f.mx + R); y0 = Math.min(y0, f.my - R); y1 = Math.max(y1, f.my + R);
  }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
  const bw = x1 - x0, bh = y1 - y0;
  if (bw < 4 || bh < 4 || bw * bh > 900000) return;
  const img = ctx.getImageData(x0, y0, bw, bh), out = img.data, rd = ref.data;
  const c = [0, 0, 0];
  const samp = (x, y) => {
    x -= 0.5; y -= 0.5;
    const ix = Math.max(0, Math.min(W - 2, Math.floor(x))), iy = Math.max(0, Math.min(H - 2, Math.floor(y)));
    const fx = Math.max(0, Math.min(1, x - ix)), fy = Math.max(0, Math.min(1, y - iy));
    const i00 = (iy * W + ix) * 4, i10 = i00 + 4, i01 = i00 + W * 4, i11 = i01 + 4;
    for (let q = 0; q < 3; q++) c[q] = (rd[i00 + q] * (1 - fx) + rd[i10 + q] * fx) * (1 - fy) + (rd[i01 + q] * (1 - fx) + rd[i11 + q] * fx) * fy;
  };
  for (let k = 0; k < 2; k++) {
    const f = cur[k], g = rf[k];
    if (f.w < 6 || g.w < 6) continue;
    // моргание: если глаз заметно прикрыт относительно эталона — показываем настоящий глаз
    const fblink = smooth01(0.55 * g.open, 0.8 * g.open, f.open);
    const s = p.strength * fyaw * fblink;
    if (s <= 0.01) continue;
    const sc = g.w / f.w;
    const R = f.w * (EA + 0.05);
    const ax0 = Math.max(x0, Math.floor(f.mx - R)), ax1 = Math.min(x1, Math.ceil(f.mx + R));
    const ay0 = Math.max(y0, Math.floor(f.my - R)), ay1 = Math.min(y1, Math.ceil(f.my + R));
    // 1) выравнивание цвета/яркости по кольцу кожи вокруг глаза
    let sc0 = 0, sc1 = 0, sc2 = 0, sr0 = 0, sr1 = 0, sr2 = 0, n = 0;
    const pass = (apply, gain) => {
      for (let y = ay0; y < ay1; y++) for (let x = ax0; x < ax1; x++) {
        const dx = x + 0.5 - f.mx, dy = y + 0.5 - f.my;
        const a = (dx * f.ex + dy * f.ey) / f.w, b = (-dx * f.ey + dy * f.ex) / f.w;
        const rr = Math.sqrt((a / EA) ** 2 + ((b - EOFF) / EB) ** 2);
        if (rr >= 1) continue;
        const qx = g.mx + (a * g.ex - b * g.ey) * g.w, qy = g.my + (a * g.ey + b * g.ex) * g.w;
        samp(qx, qy);
        const i = ((y - y0) * bw + (x - x0)) * 4;
        if (!apply) {
          if (rr > 0.7) { sc0 += out[i]; sc1 += out[i + 1]; sc2 += out[i + 2]; sr0 += c[0]; sr1 += c[1]; sr2 += c[2]; n++; }
          continue;
        }
        const wgt = (1 - smooth01(0.6, 1.0, rr)) * s;
        out[i] += (c[0] * gain[0] - out[i]) * wgt; out[i + 1] += (c[1] * gain[1] - out[i + 1]) * wgt; out[i + 2] += (c[2] * gain[2] - out[i + 2]) * wgt;
      }
    };
    pass(false);
    const cl = x => Math.max(0.7, Math.min(1.4, x));
    let gain = n > 10 ? [cl(sc0 / Math.max(1, sr0)), cl(sc1 / Math.max(1, sr1)), cl(sc2 / Math.max(1, sr2))] : [1, 1, 1];
    const key = 'g' + k;
    if (mem) { if (mem[key]) gain = gain.map((v, q) => mem[key][q] * 0.8 + v * 0.2); mem[key] = gain; }
    pass(true, gain);
    void sc;
  }
  ctx.putImageData(img, x0, y0);
}

// Насколько кадр подходит в эталоны: глаза открыты и взгляд близко к «в камеру».
export function refScore(vec, p) {
  const g = gazeOf(vec);
  return Math.abs(g.u - p.tu) + Math.abs(g.v - p.tv) * 1.5 + (g.open < 0.2 ? 1 : 0);
}
