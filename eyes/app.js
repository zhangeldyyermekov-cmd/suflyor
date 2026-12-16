import { FaceLandmarker, FilesetResolver } from './lib/vision_bundle.mjs';
import { extract, gazeOf, buildTrack, trackAt, shiftFor, renderEyes, renderRef, refScore } from './core.js';

const $ = id => document.getElementById(id);
const v = $('src'), view = $('view'), vctx = view.getContext('2d');
const S = { str: 95, tv: 0, tu: 0, meth: 'ref' };
try { Object.assign(S, JSON.parse(localStorage.getItem('eyefix2') || '{}')); } catch (e) {}
const save = () => { try { localStorage.setItem('eyefix2', JSON.stringify(S)); } catch (e) {} };
// Когда человек смотрит в камеру, центр радужки обычно чуть выше линии уголков глаз.
const V0 = -0.075;
const params = () => ({ strength: S.str / 100, tv: V0 - S.tv * 0.01, tu: S.tu * 0.01 });

let fl = null, W = 0, H = 0, lastTs = 0, prevVec = null, showAfter = true, url = null, outBlob = null;
let cancel = false, busy = false, audio = null, ref = null;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function err(m) { const e = $('err'); e.textContent = m || ''; e.classList.toggle('hide', !m); }
const show = (id, on) => $(id).classList.toggle('hide', !on);
const ts = () => (lastTs = Math.max(lastTs + 1, performance.now()));

async function initModel() {
  const files = await FilesetResolver.forVisionTasks(new URL('./lib/wasm', import.meta.url).href);
  const opts = d => ({
    baseOptions: { modelAssetPath: new URL('./lib/face_landmarker.task', import.meta.url).href, delegate: d },
    runningMode: 'VIDEO', numFaces: 1, minFaceDetectionConfidence: 0.4, minFacePresenceConfidence: 0.4, minTrackingConfidence: 0.4,
  });
  try { fl = await FaceLandmarker.createFromOptions(files, opts('GPU')); }
  catch (e) { fl = await FaceLandmarker.createFromOptions(files, opts('CPU')); }
}
const modelReady = initModel().then(() => { $('load').textContent = 'Нейросеть готова.'; setTimeout(() => show('load', false), 1500); })
  .catch(e => { $('load').classList.add('hide'); err('Не удалось загрузить нейросеть. Проверьте интернет и обновите страницу. (' + (e && e.message || e) + ')'); });

function detect(src) {
  try {
    const r = fl.detectForVideo(src, ts());
    return r && r.faceLandmarks && r.faceLandmarks[0] ? extract(r.faceLandmarks[0], W, H) : null;
  } catch (e) { console.warn(e); return null; }
}

// ---------- настройки ----------
[['sStr', 'str', x => x + '%'], ['sV', 'tv', x => (x > 0 ? '+' : '') + x], ['sU', 'tu', x => (x > 0 ? '+' : '') + x]].forEach(([id, k, f]) => {
  const el = $(id), o = $('o' + id.slice(1));
  el.value = S[k]; o.textContent = f(S[k]);
  el.oninput = () => { S[k] = +el.value; o.textContent = f(S[k]); save(); drawPreview(); };
});
$('bReset').onclick = () => { Object.assign(S, { str: 95, tv: 0, tu: 0 }); save(); ['sStr', 'sV', 'sU'].forEach(id => { $(id).value = S[{ sStr: 'str', sV: 'tv', sU: 'tu' }[id]]; $(id).dispatchEvent(new Event('input')); }); };
const methUI = () => {
  document.querySelectorAll('#meth button').forEach(x => x.classList.toggle('on', x.dataset.m === S.meth));
  ['rV', 'rU'].forEach(id => $(id).classList.toggle('hide', S.meth === 'ref'));
  show('refBox', S.meth === 'ref');
};
document.querySelectorAll('#meth button').forEach(b => b.onclick = () => { S.meth = b.dataset.m; save(); methUI(); drawPreview(); });
methUI();
$('bRef').onclick = async () => {
  if (!prevVec) { err('На этом кадре глаза не найдены, выберите другой.'); return; }
  vctx.drawImage(v, 0, 0, W, H); grabRef(prevVec, v.currentTime, true); err(''); drawPreview();
};
document.querySelectorAll('#cmp button').forEach(b => b.onclick = () => {
  showAfter = b.dataset.v === '1';
  document.querySelectorAll('#cmp button').forEach(x => x.classList.toggle('on', x === b));
  drawPreview();
});

// ---------- выбор видео ----------
$('file').onchange = e => { const f = e.target.files && e.target.files[0]; if (f) loadVideo(f); };
// Видео, только что записанное в суфлёре (передаётся через IndexedDB).
if (new URLSearchParams(location.search).has('rec')) {
  const r = indexedDB.open('suflyor', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('v');
  r.onsuccess = () => {
    const q = r.result.transaction('v').objectStore('v').get('last');
    q.onsuccess = () => { if (q.result) loadVideo(q.result); else err('Записанное видео не найдено. Выберите его из Фото.'); };
  };
}
async function loadVideo(f) {
  err(''); show('res', false); show('work', false);
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(f);
  v.src = url; v.muted = true;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('формат не поддерживается')); v.load(); });
  } catch (x) { err('Не получилось открыть это видео: ' + x.message); return; }
  // У видео, записанных в браузере, длина бывает неизвестна (Infinity): узнаём её перемоткой в конец.
  if (!isFinite(v.duration)) {
    await new Promise(res => { const t = setTimeout(res, 4000); v.ondurationchange = () => { if (isFinite(v.duration)) { clearTimeout(t); res(); } }; v.currentTime = 1e7; });
    v.ondurationchange = null;
    await seekTo(0);
  }
  if (!isFinite(v.duration) || !v.duration) { err('Не получилось узнать длину видео. Сохраните его в Фото и выберите оттуда.'); return; }
  const k = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight));
  W = Math.round(v.videoWidth * k / 2) * 2; H = Math.round(v.videoHeight * k / 2) * 2;
  view.width = W; view.height = H;
  show('edit', true);
  const d = v.duration || 0;
  const mins = Math.max(1, Math.round(d * 2.5 / 60));
  $('eta').textContent = 'Длина видео ' + fmt(d) + '. Обработка займёт примерно ' + mins + ' мин.' + (d > 300 ? ' Видео длинное: если телефон не справится, разрежьте его на части.' : '');
  $('pick').firstChild.textContent = '🎬 Выбрать другое видео';
  await modelReady;
  ref = null; $('refNote').textContent = 'Ищу кадр, где вы смотрите в камеру…';
  await autoRef();
  $('sPos').value = Math.round(Math.min(0.3, 1.5 / Math.max(d, 0.01)) * 1000);
  seekPreview();
}
// Эталон: кадр, где человек смотрит в камеру. Сохраняем картинку целиком и точки глаз.
function grabRef(vec, t, manual) {
  ref = { data: vctx.getImageData(0, 0, W, H).data.slice(), vec, t, manual };
  $('refNote').textContent = 'Эталон: кадр ' + fmt(t) + (manual ? ' (выбран вами)' : ' (выбран автоматически: здесь взгляд ближе всего к камере)') + '.';
}
async function autoRef() {
  const d = v.duration, n = Math.min(16, Math.max(6, Math.round(d * 2)));
  let best = null;
  for (let i = 0; i < n; i++) {
    const t = Math.min(d - 0.05, 0.2 + (d - 0.3) * i / (n - 1));
    await seekTo(t); vctx.drawImage(v, 0, 0, W, H);
    const vec = detect(view); if (!vec) continue;
    const sc = refScore(vec, params());
    if (!best || sc < best.sc) best = { sc, t: v.currentTime, vec };
  }
  if (best) { await seekTo(best.t); vctx.drawImage(v, 0, 0, W, H); grabRef(detect(view) || best.vec, best.t, false); }
  else $('refNote').textContent = 'Эталон не найден: глаза плохо видны. Попробуйте режим «Сдвиг зрачков».';
}
const fmt = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');

async function seekTo(t) {
  if (Math.abs(v.currentTime - t) < 0.001) return;
  await new Promise(res => { v.onseeked = res; v.currentTime = t; });
}
let seekQ = null, seeking = false;
async function seekPreview() {
  seekQ = (+$('sPos').value / 1000) * (v.duration || 0);
  if (seeking) return;
  seeking = true;
  while (seekQ !== null) {
    const t = seekQ; seekQ = null;
    await seekTo(Math.min(t, Math.max(0, v.duration - 0.05)));
    vctx.drawImage(v, 0, 0, W, H);
    prevVec = fl ? detect(view) : null;
    $('oPos').textContent = fmt(v.currentTime);
    drawPreview();
  }
  seeking = false;
}
$('sPos').oninput = seekPreview;

function drawPreview() {
  if (!W || busy) return;
  vctx.drawImage(v, 0, 0, W, H);
  $('badge').textContent = showAfter ? 'После' : 'До';
  if (!prevVec) { $('found').textContent = fl ? 'На этом кадре глаза не найдены. Попробуйте другой кадр.' : ''; return; }
  const g = gazeOf(prevVec);
  $('found').textContent = g.open < 0.13 ? 'Глаза на этом кадре закрыты (моргание).' : 'Глаза найдены ✓';
  if (showAfter) {
    if (S.meth === 'ref') renderRef(vctx, W, H, prevVec, ref, params(), null);
    else renderEyes(vctx, W, H, prevVec, shiftFor({ g, h: g }, params()));
  }
  drawZoom();
}
// Крупный план глаз, чтобы было видно разницу «до/после».
function drawZoom() {
  const z = $('zoom'), zc = z.getContext('2d');
  zc.fillStyle = '#000'; zc.fillRect(0, 0, z.width, z.height);
  if (!prevVec) return;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < 2; k++) for (let i = 0; i < 16; i++) { const x = prevVec[k * 36 + i * 2], y = prevVec[k * 36 + i * 2 + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = (x1 - x0) * 1.25, h = w * z.height / z.width;
  zc.imageSmoothingQuality = 'high';
  zc.drawImage(view, cx - w / 2, cy - h / 2, w, h, 0, 0, z.width, z.height);
}

// ---------- обработка ----------
function pickType() {
  const list = ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  if (!window.MediaRecorder) return null;
  return list.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
}
const rvfc = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
function onFrame(cb) {
  if (rvfc) { const h = (now, m) => { if (cb(m.mediaTime) !== false) v.requestVideoFrameCallback(h); }; v.requestVideoFrameCallback(h); }
  else { let lt = -1; const h = () => { if (v.currentTime !== lt) { lt = v.currentTime; if (cb(v.currentTime) === false) return; } requestAnimationFrame(h); }; requestAnimationFrame(h); }
}
function setProg(step, x) {
  $('status').textContent = step === 1 ? 'Шаг 1 из 2: ищу глаза на каждом кадре… ' + Math.round(x * 100) + '%' : 'Шаг 2 из 2: собираю новое видео… ' + Math.round(x * 100) + '%';
  $('bar').firstChild.style.width = ((step === 1 ? 0 : 50) + x * 50) + '%';
}
const ended = () => new Promise(res => { v.onended = res; });

$('bGo').onclick = () => {
  if (!fl) { err('Нейросеть ещё загружается, подождите несколько секунд.'); return; }
  const type = pickType();
  if (type === null) { err('Этот браузер не умеет записывать видео. Обновите iOS.'); return; }
  // Звук: направляем его из видео в запись (в динамик не идёт). Делаем на нажатие, иначе iOS не даст.
  if (!audio) {
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const node = ac.createMediaElementSource(v), dest = ac.createMediaStreamDestination();
      node.connect(dest); audio = { ac, dest };
    } catch (e) { audio = { ac: null, dest: null }; }
  }
  if (audio.ac) audio.ac.resume();
  v.muted = false;
  v.currentTime = 0;
  const p = v.play(); // разрешение на воспроизведение получено от нажатия
  run(type, p).catch(e => fail('Ошибка обработки: ' + (e && e.message || e)));
};
$('bStop').onclick = () => { cancel = true; v.pause(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && busy) { cancel = true; v.pause(); } });

const stageBack = () => $('edit').prepend($('stage'));
function fail(m) { stageBack(); busy = false; v.pause(); show('work', false); show('edit', true); show('pick', true); err(m); releaseWake(); }
let wake = null;
const releaseWake = () => { try { wake && wake.release(); } catch (e) {} wake = null; };

async function run(type, playP) {
  busy = true; cancel = false; err('');
  show('edit', false); show('pick', false); show('work', true);
  $('work').prepend($('stage')); // холст должен быть на экране, иначе Safari может не записывать с него
  try { wake = await navigator.wakeLock.request('screen'); } catch (e) {}
  const dur = v.duration;

  // Проход 1: находим глаза. Видео играет быстрее/медленнее в зависимости от скорости телефона.
  const samples = []; let spent = 0;
  const work = document.createElement('canvas'); work.width = W; work.height = H;
  const wctx = work.getContext('2d');
  setProg(1, 0);
  await playP.catch(() => {});
  v.playbackRate = 1;
  await new Promise((res, rej) => {
    let done = false;
    const fin = () => { if (!done) { done = true; res(); } };
    v.onended = fin;
    onFrame(t => {
      if (done) return false;
      if (cancel) { done = true; rej(new Error('stop')); return false; }
      const t0 = performance.now();
      wctx.drawImage(v, 0, 0, W, H);
      samples.push({ t, vec: detect(work) });
      spent += performance.now() - t0;
      const n = samples.length;
      if (n % 10 === 0) { // ~20 проверок в секунду видео
        const ms = spent / n;
        const rate = Math.max(0.25, Math.min(2, (1000 / ms) / 20 * 0.85));
        if (Math.abs(rate - v.playbackRate) > 0.1) v.playbackRate = rate;
      }
      setProg(1, t / dur);
    });
    if (v.paused) v.play().catch(() => {});
  }).catch(e => { throw e; });
  if (cancel) return fail('Обработка отменена.');
  $('badge').textContent = 'После';
  samples.sort((a, b) => a.t - b.t);
  const found = samples.filter(s => s.vec).length;
  if (found < samples.length * 0.2) return fail('На видео почти не удалось найти глаза. Нужен крупный план лица при хорошем свете.');
  const tr = buildTrack(samples);

  // Проход 2: проигрываем в реальном времени, рисуем исправленные кадры и записываем вместе со звуком.
  v.pause(); v.playbackRate = 1;
  await seekTo(0);
  const P = params();
  const mem = {};
  const paint = t => {
    vctx.drawImage(v, 0, 0, W, H);
    const st = trackAt(tr, t);
    if (st) { if (S.meth === 'ref') renderRef(vctx, W, H, st.vec, ref, P, mem); else renderEyes(vctx, W, H, st.vec, shiftFor(st, P)); }
  };
  paint(0);
  const vs = view.captureStream ? view.captureStream(30) : null;
  if (!vs) return fail('Браузер не умеет записывать с холста. Обновите iOS.');
  const tracks = [...vs.getVideoTracks()];
  if (audio.dest) tracks.push(...audio.dest.stream.getAudioTracks());
  const chunks = [];
  let rec;
  try { rec = new MediaRecorder(new MediaStream(tracks), type ? { mimeType: type, videoBitsPerSecond: 8e6 } : undefined); }
  catch (e) { rec = new MediaRecorder(new MediaStream(tracks)); }
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise(res => { rec.onstop = res; });
  rec.start(1000);
  setProg(2, 0);
  const endP = ended();
  let stop = false;
  onFrame(t => { if (stop) return false; paint(t); setProg(2, t / dur); });
  await v.play();
  await Promise.race([endP, new Promise(res => { const iv = setInterval(() => { if (cancel) { clearInterval(iv); res(); } }, 200); endP.then(() => clearInterval(iv)); })]);
  await new Promise(r => setTimeout(r, 250));
  stop = true;
  rec.stop(); await stopped;
  v.pause(); v.muted = true;
  busy = false; releaseWake();
  if (cancel) return fail('Обработка отменена.');
  outBlob = new Blob(chunks, { type: rec.mimeType || type || 'video/mp4' });
  $('out').src = URL.createObjectURL(outBlob);
  stageBack(); show('work', false); show('res', true); show('pick', true);
  window.__eyefixDone = { size: outBlob.size, type: outBlob.type, samples: samples.length, found };
}

const fname = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return 'eyes-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.' + (outBlob.type.includes('mp4') ? 'mp4' : 'webm'); };
$('bSave').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(outBlob); a.download = fname(); document.body.appendChild(a); a.click(); a.remove(); };
$('bShare').onclick = async () => {
  // iOS предлагает «Сохранить видео» в меню «Поделиться» для mp4-файла.
  const f = new File([outBlob], fname(), { type: outBlob.type.split(';')[0] });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') $('bSave').click(); } }
  else $('bSave').click();
};
$('bAgain').onclick = () => { show('res', false); show('edit', false); $('file').value = ''; $('file').click(); };
window.__eyefix = { get blob() { return outBlob; } };
