// Субтитры: распознавание речи (ElevenLabs Scribe) + сверка с текстом суфлёра + вшивание в видео.
// Страница должна дать window.SUF = {blob(), setBlob(b), text()}.
(()=>{
const $=id=>document.getElementById(id);
const KEY='suflyor_el_key',PREF='suflyor_subs';
const P={style:1,lang:'auto',bgOn:false,bgA:60,noFill:true};
try{Object.assign(P,JSON.parse(localStorage.getItem(PREF)||'{}'))}catch(e){}
const saveP=()=>{try{localStorage.setItem(PREF,JSON.stringify(P))}catch(e){}};

// ---------- стили ----------
const ST={
  1:{name:'Классика',font:'800 {px}px Montserrat',size:.074,y:.80,lh:1.2,stroke:.2,chars:32},
  2:{name:'Как в Reels',font:'900 {px}px Montserrat',size:.089,y:.64,lh:1.15,stroke:.2,upper:true,hl:'#ffe14a',chars:18},
  3:{name:'Плашка',font:'700 {px}px Manrope',size:.062,y:.80,lh:1.45,box:'rgba(0,0,0,.62)',chars:40},
  4:{name:'Яркий',font:'800 {px}px Unbounded',size:.067,y:.67,lh:1.5,shadow:'hard',hlBox:'#2ee06f',hlText:'#0b2a14',chars:22},
  5:{name:'Мягкий',font:'700 {px}px Comfortaa',size:.069,y:.80,lh:1.3,shadow:'soft',hl:'#ffb3d1',chars:30}
};
const FONTS=['Montserrat:wght@800;900','Manrope:wght@700','Unbounded:wght@800','Comfortaa:wght@700'];
const lk=document.createElement('link');lk.rel='stylesheet';
lk.href='https://fonts.googleapis.com/css2?'+FONTS.map(f=>'family='+f).join('&')+'&display=block';
document.head.appendChild(lk);
const KZ='Сәлем әғқңөұүһі Ab';
function loadFonts(){return Promise.all(Object.values(ST).map(s=>document.fonts.load(s.font.replace('{px}',40),KZ).catch(()=>{})))}

// ---------- интерфейс ----------
const css=document.createElement('style');css.textContent=`
#subs .stl{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0}
#subs .stl button{min-height:64px;border-radius:12px;border:2px solid #333;background:#2a3548;color:#fff;padding:6px;font-size:17px;line-height:1.15}
#subs .stl button.on{border-color:var(--acc)}
#subs .stl small{display:block;font:600 11px system-ui;color:#bbb;margin-top:3px}
#subs input[type=password],#subs input[type=text]{width:100%;min-height:44px;border-radius:12px;border:1px solid #444;background:#0c0c10;color:#fff;padding:0 12px;font-size:16px;-webkit-user-select:text;user-select:text}
#subs .cap{display:grid;grid-template-columns:3.2em 1fr;gap:8px;align-items:start;margin:6px 0}
#subs .cap span{color:#888;font-size:13px;padding-top:10px}
#subs .cap textarea{min-height:0;height:auto;padding:8px 10px;font-size:16px;line-height:1.35}
#subs .cap textarea.fix{border-color:#7a5b00}
#subs .prog{height:10px;border-radius:5px;background:#333;overflow:hidden;margin:10px 0}#subs .prog i{display:block;height:100%;width:0;background:var(--acc)}
#subs .st{min-height:1.5em;margin:8px 0}
#subs .bad{color:#ff6b61}
`;document.head.appendChild(css);
const sec=document.createElement('section');sec.className='panel';sec.id='subs';
sec.innerHTML=`
<h1>Субтитры</h1>
<div id="sbKey">
  <p class="note">Вставьте ключ ElevenLabs (начинается на <b>sk_</b>). Он хранится только на этом телефоне.</p>
  <input type="password" id="sbKeyIn" placeholder="sk_…" autocomplete="off" autocapitalize="off" spellcheck="false">
  <div class="row"><button class="b go" id="sbKeySave">Сохранить ключ</button></div>
</div>
<h2>Стиль</h2>
<div class="stl" id="sbStl"></div>
<label class="chk"><input type="checkbox" id="sbBgOn">Фон под субтитрами</label>
<label class="r" id="sbBgR">Насколько тёмный<input type="range" id="sbBgA" min="20" max="95" step="5"><output id="sbBgO"></output></label>
<canvas id="sbPrev" style="display:block;width:60%;margin:8px auto;border-radius:12px;background:#333"></canvas>
<label class="chk"><input type="checkbox" id="sbNoFill">Убирать «э», «а», «ммм» и другие звуки-паразиты</label>
<label class="chk"><input type="checkbox" id="sbUseTxt">Сверять с текстом суфлёра (если читали по нему)</label>
<h2>Язык речи</h2>
<div class="seg" id="sbLang"><button data-l="auto">Авто</button><button data-l="kk">Қазақша</button><button data-l="ru">Русский</button><button data-l="en">English</button></div>
<p class="note">«Авто» сам понимает, где какой язык. Если говорите в основном на одном языке, выберите его: тогда другие два тоже распознаются, но точнее.</p>
<div class="row"><button class="b go" id="sbGo" style="width:100%;min-height:52px">🎙 Распознать речь</button></div>
<div class="st" id="sbSt"></div>
<div class="prog hide" id="sbProg"><i></i></div>
<div id="sbEd" class="hide">
  <h2>Проверьте текст</h2>
  <p class="note">Можно исправить любое слово. Жёлтой рамкой отмечены строки, где слова взяты из текста суфлёра.</p>
  <div id="sbCaps"></div>
  <div class="row"><button class="b go" id="sbBurn" style="width:100%;min-height:56px;font-size:18px">✨ Вшить субтитры в видео</button></div>
  <p class="note">Видео проигрывается один раз целиком, это занимает столько же времени, сколько длится ролик. Не выключайте экран и не уходите со страницы.</p>
</div>
<div class="row"><button class="b" id="sbBack">Назад</button></div>`;
document.body.appendChild(sec);

const bOpen=document.createElement('button');bOpen.className='b go';bOpen.id='bSubs';bOpen.textContent='💬 Добавить субтитры';bOpen.style.cssText='width:100%;min-height:52px;font-size:17px';
const up=document.createElement('div');up.className='row';
up.innerHTML='<button class="b" id="bUpSubs" style="width:100%;min-height:52px">🎬 Субтитры к видео из галереи</button><input type="file" id="sbFile" accept="video/*" class="hide">';
const dn=$('bDone').closest('.row');dn.parentNode.insertBefore(up,dn.nextSibling);
$('bUpSubs').onclick=()=>$('sbFile').click();
$('sbFile').onchange=e=>{const f=e.target.files&&e.target.files[0];e.target.value='';if(!f)return;
  orig=f;words=null;caps=null;useTxt=false;fromUp=true;$('sbEd').classList.add('hide');st('Видео загружено. Нажмите «Распознать речь».');
  keyUI();stlUI();sec.classList.add('on');sec.scrollTop=0;prep();loadFonts().then(preview)};
const shareB=$('bShare');shareB.parentNode.insertBefore(bOpen,shareB.nextSibling);

const st=(m,bad)=>{const e=$('sbSt');e.textContent=m||'';e.classList.toggle('bad',!!bad)};
const prog=p=>{const e=$('sbProg');if(p==null){e.classList.add('hide');return}e.classList.remove('hide');e.firstChild.style.width=Math.round(p*100)+'%'};
function keyUI(){const k=localStorage.getItem(KEY);$('sbKey').classList.toggle('hide',!!k);const n=$('sbKeyNote');if(n)n.textContent=k?'✓ Ключ ElevenLabs вставлен. Чтобы заменить, вставьте новый и нажмите «Сохранить».':'Ключ ElevenLabs ещё не вставлен.'}
function saveKey(inp){const v=$(inp).value.trim();if(!v)return false;localStorage.setItem(KEY,v);$(inp).value='';keyUI();return true}
{const d=document.querySelector('#edit details');if(d){const w=document.createElement('div');
  w.innerHTML='<h2>Ключ для субтитров</h2><p class="note" id="sbKeyNote"></p><input type="password" id="sbKeyIn2" placeholder="sk_…" autocomplete="off" autocapitalize="off" spellcheck="false" style="width:100%;min-height:44px;border-radius:12px;border:1px solid #444;background:#0c0c10;color:#fff;padding:0 12px;font-size:16px;-webkit-user-select:text;user-select:text"><div class="row"><button class="b" id="sbKeySave2">Сохранить ключ</button></div>';
  d.appendChild(w);$('sbKeySave2').onclick=()=>{if(saveKey('sbKeyIn2'))$('sbKeyNote').textContent='✓ Новый ключ сохранён.'}}}
$('sbKeySave').onclick=()=>{if(saveKey('sbKeyIn'))st('Ключ сохранён.')};
keyUI();
const SAMPLE={1:'Сәлем!',2:'ПРИВЕТ!',3:'Қазақша',4:'Бұл өте',5:'Қош келдіңіз'};
Object.entries(ST).forEach(([n,s])=>{const b=document.createElement('button');b.dataset.s=n;
  b.innerHTML=`<span style="font:${s.font.replace('{px}',20)};${s.hl?'color:'+s.hl:''}">${n}. ${SAMPLE[n]}</span><small>${s.name}</small>`;
  b.onclick=()=>{P.style=+n;saveP();stlUI()};$('sbStl').appendChild(b)});
function stlUI(){$('sbNoFill').checked=P.noFill;$('sbUseTxt').checked=useTxt;$('sbBgOn').checked=P.bgOn;$('sbBgA').value=P.bgA;$('sbBgO').textContent=P.bgA+'%';$('sbBgR').classList.toggle('hide',!P.bgOn);preview();sec.querySelectorAll('#sbStl button').forEach(b=>b.classList.toggle('on',+b.dataset.s===P.style));sec.querySelectorAll('#sbLang button').forEach(b=>b.classList.toggle('on',b.dataset.l===P.lang))}
$('sbNoFill').onchange=e=>{P.noFill=e.target.checked;saveP()};
$('sbUseTxt').onchange=e=>{useTxt=e.target.checked};
$('sbBgOn').onchange=e=>{P.bgOn=e.target.checked;saveP();stlUI()};
$('sbBgA').oninput=e=>{P.bgA=+e.target.value;saveP();stlUI()};
sec.querySelectorAll('#sbLang button').forEach(b=>b.onclick=()=>{P.lang=b.dataset.l;saveP();stlUI()});
$('sbBack').onclick=()=>sec.classList.remove('on');

// ---------- состояние ----------
let orig=null,made=new Set(),words=null,caps=null,busy=false,player=null,useTxt=true,fromUp=false;
bOpen.onclick=()=>{
  const b=SUF.blob();if(!b)return;
  if(!made.has(b)&&b!==orig){orig=b;words=null;caps=null;useTxt=true;fromUp=false;$('sbEd').classList.add('hide');st('')}
  keyUI();stlUI();sec.classList.add('on');sec.scrollTop=0;prep();loadFonts().then(preview);
};

// ---------- текст: нормализация и сверка ----------
const norm=w=>w.toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]/gu,'');
function lev(a,b){const m=a.length,n=b.length;if(!m)return n;if(!n)return m;let p=new Array(n+1),c=new Array(n+1);for(let j=0;j<=n;j++)p[j]=j;
  for(let i=1;i<=m;i++){c[0]=i;for(let j=1;j<=n;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));[p,c]=[c,p]}return p[n]}
// казахские буквы сводим к похожим русским: распознавание часто путает именно их
const KF={'ә':'а','ғ':'г','қ':'к','ң':'н','ө':'о','ұ':'у','ү':'у','һ':'х','і':'и'};
const fold=w=>w.replace(/[әғқңөұүһі]/g,c=>KF[c]);
const sim=(a,b)=>{if(!a||!b)return 0;a=fold(a);b=fold(b);if(a===b)return 1;if(Math.min(a.length,b.length)<=3)return 0;return 1-lev(a,b)/Math.max(a.length,b.length)};
// Выравнивание распознанных слов (B) с текстом суфлёра (A). Возвращает для каждого B индекс A или -1.
function align(A,B){
  const n=A.length,m=B.length;if(!n||!m)return new Array(m).fill(-1);
  const G=-0.4,W=m+1;const D=new Float32Array((n+1)*W),T=new Uint8Array((n+1)*W);
  for(let i=1;i<=n;i++){D[i*W]=i*G;T[i*W]=1}for(let j=1;j<=m;j++){D[j]=j*G;T[j]=2}
  // начало и конец текста суфлёра можно пропускать бесплатно (записали только часть)
  for(let i=1;i<=n;i++)D[i*W]=0;
  for(let i=1;i<=n;i++)for(let j=1;j<=m;j++){
    const s=sim(A[i-1],B[j-1]),d=D[(i-1)*W+j-1]+(s>=.75?2*s:-1),u=D[(i-1)*W+j]+G,l=D[i*W+j-1]+G;
    if(d>=u&&d>=l){D[i*W+j]=d;T[i*W+j]=0}else if(u>=l){D[i*W+j]=u;T[i*W+j]=1}else{D[i*W+j]=l;T[i*W+j]=2}}
  let bi=n;for(let i=0;i<=n;i++)if(D[i*W+m]>D[bi*W+m])bi=i;
  const r=new Array(m).fill(-1),pair=new Array(m).fill(-1);let i=bi,j=m;
  while(j>0){const t=i>0?T[i*W+j]:2;if(t===0){pair[j-1]=i-1;if(sim(A[i-1],B[j-1])>=.75)r[j-1]=i-1;i--;j--}else if(t===1)i--;else j--}
  // между уверенными совпадениями: если число пропущенных слов совпадает (до 4), берём слова из текста
  let pj=-1,pi=-1;
  for(let k=0;k<=m;k++){if(k<m&&r[k]<0)continue;const ci=k<m?r[k]:(pi<0?-1:Math.min(n,pi+1+(k-pj-1)));
    const nb=k-pj-1,na=ci-pi-1;if(nb>0&&nb===na&&nb<=2&&pi>=0&&k<m)for(let q=1;q<=nb;q++){const a=fold(A[pi+q]),b=fold(B[pj+q]);if(Math.min(a.length,b.length)>=3&&1-lev(a,b)/Math.max(a.length,b.length)>=.4)r[pj+q]=pi+q}
    if(k<m){pj=k;pi=r[k]}}
  return r;
}
function fixWithScript(rec){
  const toks=(useTxt?SUF.text()||'':'').split(/\s+/).filter(t=>norm(t));
  if(!toks.length)return rec.map(w=>({...w,src:false}));
  const A=toks.map(norm),B=rec.map(w=>norm(w.t));const r=align(A,B);
  return rec.map((w,k)=>r[k]>=0?{...w,fromScript:true,t:toks[r[k]],src:norm(toks[r[k]])!==norm(w.t)||toks[r[k]]!==w.t}:{...w,src:false});
}
// звуки-паразиты: тянутые «ааа», «эээ», «ммм», «uh», «um» убираем всегда; одиночные «а», «э», «ә», «м» — только если
// они не из текста суфлёра и стоят отдельно (долгие или с паузой после), чтобы не потерять союз «а»
const FILL_ALWAYS=/^(а{2,}|и{2,}|о{2,}|у{2,}|ы{2,}|ә{2,}|э+|е?э+м*|э+м+|м{1,}|хм+|гм+|ммм*|ә{2,}|uh+|um+|u+m+|ah+|er+m*|erm|hm+|mm+|eh+)$/;
const FILL_SOLO=/^(а|ә|ы)$/;
function isFill(ws,k){const w=ws[k];if(w.fromScript)return false;const n=norm(w.t);if(!n)return false;
  if(FILL_ALWAYS.test(n))return true;
  if(FILL_SOLO.test(n)){const nx=ws[k+1];return (w.e-w.s)>.35||!nx||nx.s-w.e>.3}
  return false}
function dropFillers(ws){const out=[];
  ws.forEach((w,k)=>{if(!isFill(ws,k)){out.push({...w});return}
    // конец предложения у паразита («иии…») переносим на предыдущее слово
    const end=(w.t.match(/[.!?…]+$/)||[''])[0],pv=out[out.length-1];
    if(end&&pv&&!/[.!?…]$/.test(pv.t))pv.t=pv.t.replace(/[,;:—–-]+$/,'')+end});
  return out}
function group(ws,s){
  const out=[];let cur=[],len=0;
  ws.forEach((w,k)=>{const prev=ws[k-1];
    if(cur.length&&(len+1+w.t.length>s.chars||w.s-prev.e>.7||/[.!?…]$/.test(prev.t)||w.e-cur[0].s>4.5)){out.push(cur);cur=[];len=0}
    cur.push(w);len+=(len?1:0)+w.t.length});
  if(cur.length)out.push(cur);return out;
}

// ---------- распознавание ----------
async function toPCM(blob){
  const AC=window.AudioContext||window.webkitAudioContext;const ac=new AC();
  try{const buf=await ac.decodeAudioData(await blob.arrayBuffer());
    const len=Math.ceil(buf.duration*16000);const off=new OfflineAudioContext(1,len,16000);
    const s=off.createBufferSource();s.buffer=buf;s.connect(off.destination);s.start();
    const r=await off.startRendering();const f=r.getChannelData(0),o=new Int16Array(f.length);
    for(let i=0;i<f.length;i++){const v=Math.max(-1,Math.min(1,f[i]));o[i]=v<0?v*32768:v*32767}
    return new Blob([o.buffer],{type:'application/octet-stream'});
  }finally{try{ac.close()}catch(e){}}
}
function keyterms(){
  const seen=new Set(),out=[];
  (useTxt?SUF.text()||'':'').split(/\s+/).map(t=>t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'')).filter(t=>t.length>=5&&!/[<>{}\[\]\\]/.test(t))
    .sort((a,b)=>b.length-a.length).forEach(t=>{const k=t.toLowerCase();if(!seen.has(k)&&out.length<100&&t.length<=50){seen.add(k);out.push(t)}});
  return out;
}
async function scribe(file,pcm,model){
  const fd=new FormData();fd.append('model_id',model);
  if(pcm){fd.append('file',file,'audio.pcm');fd.append('file_format','pcm_s16le_16')}else fd.append('file',file,'video.'+(file.type.includes('mp4')?'mp4':'webm'));
  fd.append('timestamps_granularity','word');if(P.noFill)fd.append('no_verbatim','true');fd.append('tag_audio_events','false');
  if(P.lang!=='auto'){fd.append('language_code',P.lang);if(model==='scribe_v3')['kk','ru','en'].filter(l=>l!==P.lang).forEach(l=>fd.append('secondary_language_codes',l))}
  keyterms().forEach(t=>fd.append('keyterms',t));
  const r=await fetch('https://api.elevenlabs.io/v1/speech-to-text',{method:'POST',headers:{'xi-api-key':localStorage.getItem(KEY)},body:fd});
  if(!r.ok){let m='';try{m=JSON.stringify(await r.json())}catch(e){}const e=new Error(m);e.status=r.status;throw e}
  return r.json();
}
$('sbGo').onclick=async()=>{
  if(busy)return;if(!localStorage.getItem(KEY)){keyUI();st('Сначала вставьте ключ ElevenLabs.',true);return}
  busy=true;$('sbEd').classList.add('hide');prog(.05);
  try{
    st('Готовлю звук…');let file=null,pcm=false;
    try{file=await toPCM(orig);pcm=true}catch(e){file=orig}
    st('Распознаю речь… (обычно 10–30 секунд)');prog(.3);
    let j;
    try{j=await scribe(file,pcm,'scribe_v3')}
    catch(e){if(e.status===400||e.status===422){j=await scribe(file,pcm,'scribe_v2')}else throw e}
    const rec=(j.words||[]).filter(w=>w.type==='word'&&w.text.trim()&&w.start!=null).map(w=>({t:w.text.trim(),s:w.start,e:w.end??w.start+.3}));
    if(!rec.length){st('Речь не найдена. Проверьте, что в видео есть звук.',true);prog(null);return}
    words=fixWithScript(rec);const before=words.length;if(P.noFill)words=dropFillers(words);const dropped=before-words.length;buildCaps();prog(null);
    const n=words.filter(w=>w.src).length;
    st('Готово, слов: '+words.length+(n?', '+n+' исправлено по тексту суфлёра':'')+(dropped?', убрано звуков-паразитов: '+dropped:'')+'.');
  }catch(e){prog(null);
    if(e.status===401)st('Ключ не подошёл. Проверьте, что у ключа включён доступ Speech to Text.',true);
    else if(e.status===402||e.status===429)st('ElevenLabs отказал: закончились минуты или слишком много запросов. '+(e.message||''),true);
    else if(e.status)st('Ошибка ElevenLabs ('+e.status+'): '+(e.message||''),true);
    else st('Не удалось связаться с ElevenLabs. Проверьте интернет. ('+(e.message||e)+')',true);
  }finally{busy=false}
};
const fmt=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
function buildCaps(){
  caps=group(words,ST[P.style]);const box=$('sbCaps');box.innerHTML='';
  caps.forEach((c,ci)=>{const d=document.createElement('div');d.className='cap';
    const ta=document.createElement('textarea');ta.rows=1;ta.value=c.map(w=>w.t).join(' ');if(c.some(w=>w.src))ta.classList.add('fix');
    ta.oninput=()=>{ta.style.height='auto';ta.style.height=ta.scrollHeight+'px'};
    ta.onchange=()=>{const parts=ta.value.split(/\s+/).filter(Boolean),old=caps[ci];if(!old.length)return;
      if(parts.length===old.length){caps[ci]=old.map((w,k)=>({...w,t:parts[k]}));return}
      const s0=old[0].s,e0=old[old.length-1].e,tot=parts.reduce((a,p)=>a+p.length+1,0)||1;let t=s0;
      caps[ci]=parts.map(p=>{const dur=(e0-s0)*(p.length+1)/tot,w={t:p,s:t,e:t+dur};t+=dur;return w})};
    d.innerHTML='<span>'+fmt(c[0].s)+'</span>';d.appendChild(ta);box.appendChild(d);requestAnimationFrame(ta.oninput)});
  $('sbEd').classList.remove('hide');preview();
}
// при смене стиля перегруппировываем строки, сохраняя правки
const _stl=stlUI;stlUI=function(){_stl();if(caps){words=caps.flat();buildCaps()}};

// ---------- рисование ----------
function rr(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath()}
function drawCap(ctx,W,H,cap,t,s){
  const px=Math.round(Math.min(W,H)*s.size);ctx.font=s.font.replace('{px}',px);ctx.textBaseline='middle';ctx.textAlign='left';
  const txt=cap.map(w=>s.upper?w.t.toUpperCase():w.t),wd=txt.map(x=>ctx.measureText(x).width),sp=ctx.measureText(' ').width,maxW=W*.86;
  const lines=[];let L=[],lw=0;txt.forEach((x,k)=>{const add=(L.length?sp:0)+wd[k];if(L.length&&lw+add>maxW){lines.push([L,lw]);L=[];lw=0}lw+=(L.length?sp:0)+wd[k];L.push(k)});if(L.length)lines.push([L,lw]);
  let cur=-1;cap.forEach((w,k)=>{if(t>=w.s-.05)cur=k});
  const lh=px*s.lh,y0=H*s.y-lines.length*lh/2;
  lines.forEach(([ks,w],li)=>{let x=(W-w)/2;const y=y0+lh*(li+.5);
    const bx=P.bgOn?'rgba(0,0,0,'+P.bgA/100+')':s.box;if(bx){ctx.fillStyle=bx;const p=px*.4;rr(ctx,x-p,y-lh*.47,w+2*p,lh*.94,px*.35);ctx.fill()}
    ks.forEach(k=>{const on=k===cur&&(s.hl||s.hlBox);
      if(on&&s.hlBox){ctx.fillStyle=s.hlBox;const p=px*.25;rr(ctx,x-p,y-px*.66,wd[k]+2*p,px*1.32,px*.25);ctx.fill()}
      if(s.stroke){ctx.lineJoin='round';ctx.lineWidth=px*s.stroke;ctx.strokeStyle='#000';ctx.strokeText(txt[k],x,y)}
      if(s.shadow&&!(on&&s.hlBox)){ctx.shadowColor=s.shadow==='hard'?'#000':'rgba(0,0,0,.9)';ctx.shadowBlur=s.shadow==='hard'?0:px*.2;ctx.shadowOffsetY=s.shadow==='hard'?px*.1:px*.07}
      ctx.fillStyle=on?(s.hlBox?s.hlText:s.hl):'#fff';ctx.fillText(txt[k],x,y);
      ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetY=0;
      x+=wd[k]+sp})});
}
function capAt(t){
  for(let i=0;i<caps.length;i++){const c=caps[i];if(!c.length)continue;const nx=caps[i+1]&&caps[i+1][0];
    let end=c[c.length-1].e+.4;if(nx){if(nx.s-end<.6)end=nx.s;end=Math.min(end,nx.s)}
    if(t>=c[0].s-.1&&t<end)return c}
  return null;
}
function preview(){const c=$('sbPrev');if(!c)return;const v=player,ok=v&&v.readyState>=2&&v.videoWidth;
  const W=ok?v.videoWidth:540,H=ok?v.videoHeight:960,k=540/Math.max(W,H);c.width=Math.round(W*k);c.height=Math.round(H*k);const x=c.getContext('2d');
  if(ok)x.drawImage(v,0,0,c.width,c.height);else{const g=x.createLinearGradient(0,0,0,c.height);g.addColorStop(0,'#6f8fb0');g.addColorStop(1,'#1b2230');x.fillStyle=g;x.fillRect(0,0,c.width,c.height)}
  const cap=caps&&caps[0]&&caps[0].length?caps[0]:'Сәлеметсіз бе! Бүгін мен сізге айтамын'.split(' ').map((t,i)=>({t,s:i*.3,e:i*.3+.3}));
  drawCap(x,c.width,c.height,cap,cap[Math.min(1,cap.length-1)].s,ST[P.style])}
document.fonts.ready.then(()=>preview());
// отрисовка одного кадра для проверки (используется тестами)
window.SUBS_drawFrame=(ctx,W,H,t)=>{const c=capAt(t);if(c)drawCap(ctx,W,H,c,t,ST[P.style])};

// ---------- вшивание ----------
function prep(){
  if(player){player.remove();player=null}
  if(!orig)return;
  player=document.createElement('video');player.playsInline=true;player.setAttribute('playsinline','');player.preload='auto';
  player.style.cssText='position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none';
  player.src=URL.createObjectURL(orig);player.onloadeddata=()=>{if(player.currentTime<.5)player.currentTime=Math.min(1,(player.duration||2)/2)};player.onseeked=()=>preview();document.body.appendChild(player);player.load();
}
function pickType(){const l=['video/mp4;codecs=avc1,mp4a','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];
  return l.find(t=>MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(t))||''}
$('sbBurn').onclick=()=>{
  if(busy||!caps)return;const v=player;if(!v||v.readyState<1||!v.videoWidth){st('Видео ещё загружается, нажмите через секунду.',true);prep();return}
  busy=true;$('sbBurn').disabled=true;
  sec.querySelectorAll('#sbCaps textarea').forEach(t=>t.onchange&&t.onchange());
  const s=ST[P.style];let W=v.videoWidth,H=v.videoHeight;const k=Math.min(1,1920/Math.max(W,H));W=Math.round(W*k/2)*2;H=Math.round(H*k/2)*2;
  const cv=document.createElement('canvas');cv.width=W;cv.height=H;cv.style.cssText=player.style.cssText;document.body.appendChild(cv);const ctx=cv.getContext('2d');
  const AC=window.AudioContext||window.webkitAudioContext;const ac=new AC();ac.resume();
  let tracks=[cv.captureStream(30).getVideoTracks()[0]];
  try{const src=ac.createMediaElementSource(v),dst=ac.createMediaStreamDestination();src.connect(dst);tracks=tracks.concat(dst.stream.getAudioTracks())}catch(e){}
  const type=pickType();let rec;
  try{rec=new MediaRecorder(new MediaStream(tracks),type?{mimeType:type,videoBitsPerSecond:8e6}:undefined)}catch(e){rec=new MediaRecorder(new MediaStream(tracks))}
  const chunks=[];rec.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data)};
  const last=caps.length?caps[caps.length-1].slice(-1)[0].e:0;
  const dur=()=>isFinite(v.duration)&&v.duration>0?v.duration:Math.max(last+1,1);
  let run=true;
  const paint=()=>{if(!run)return;if(v.readyState>=2){ctx.drawImage(v,0,0,W,H);const c=capAt(v.currentTime);if(c)drawCap(ctx,W,H,c,v.currentTime,s)}
    prog(Math.min(1,v.currentTime/dur()));requestAnimationFrame(paint)};
  const done=()=>{if(!run)return;setTimeout(()=>{run=false;try{rec.stop()}catch(e){}},250)};
  rec.onstop=()=>{const out=new Blob(chunks,{type:rec.mimeType||type||'video/mp4'});cv.remove();try{ac.close()}catch(e){}
    busy=false;$('sbBurn').disabled=false;prog(null);made.add(out);SUF.setBlob(out);prep();
    st('Готово! Субтитры вшиты. Сохраните видео на следующем экране.');sec.classList.remove('on');$('edit').classList.remove('on');$('done').classList.add('on')};
  v.onended=done;
  v.currentTime=0;st('Вшиваю субтитры… Не выключайте экран.');
  rec.start(1000);paint();
  const p=v.play();if(p&&p.catch)p.catch(e=>{run=false;try{rec.stop()}catch(_){}st('Телефон не дал проиграть видео: '+e.message,true)});
};
})();
