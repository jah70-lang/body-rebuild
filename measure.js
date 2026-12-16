/* Body Rebuild: measurements + progress photos.
   Private by design: numbers live in this phone's browser storage with the rest of the app;
   photos live in this phone's IndexedDB, re-encoded (strips GPS/EXIF), optionally AES-256 encrypted
   with a passcode. Nothing here makes a network request. */
(()=>{
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const BR=window.BR;if(!BR)return;
const S=()=>{const s=BR.state;if(!Array.isArray(s.measures))s.measures=[];return s};
const uid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const ymd=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const fmtD=s=>new Date(s+'T12:00').toLocaleDateString([], {day:'numeric',month:'short',year:'numeric'});

/* ---------- measurement sites (ACSM standard circumference sites, simplified wording) ---------- */
const SITES=[
 ['weight','Weight','kg',1,'Morning, after the toilet, before food or drink. Same scale, same spot on the floor, minimal clothes.'],
 ['waistN','Waist at belly button','cm',1,'Stand relaxed, feet together. Tape level all the way round at the belly button. Measure at the end of a normal breath out. Do not suck in. This is your main fat-loss number.'],
 ['neck','Neck','cm',1,'Just below the Adam\'s apple, tape tilted slightly down at the front. Look straight ahead, shoulders down. Needed for the body-fat estimate.'],
 ['hips','Hips','cm',1,'Feet together. Around the widest part of the buttocks, tape level.'],
 ['waistS','Waist, narrowest point','cm',0,'Narrowest point between the bottom rib and the belly button, end of a normal breath out.'],
 ['chest','Chest','cm',0,'Across the nipples, arms by your sides, end of a normal breath out.'],
 ['armL','Upper arm, left (relaxed)','cm',0,'Arm hanging loose. Halfway between the bony tip of the shoulder and the elbow point.'],
 ['armR','Upper arm, right (relaxed)','cm',0,'Same as left.'],
 ['flexL','Upper arm, left (flexed)','cm',0,'Arm out to the side at shoulder height, elbow bent 90°, squeeze. Widest point. Skip if the shoulder hurts.'],
 ['flexR','Upper arm, right (flexed)','cm',0,'Same as left.'],
 ['foreL','Forearm, left','cm',0,'Arm hanging, palm forward. Widest point just below the elbow.'],
 ['foreR','Forearm, right','cm',0,'Same as left.'],
 ['thighL','Thigh, left','cm',0,'Standing, weight on both feet. Halfway between the groin crease and the top of the kneecap.'],
 ['thighR','Thigh, right','cm',0,'Same as left.'],
 ['calfL','Calf, left','cm',0,'Standing, weight on both feet. Widest point.'],
 ['calfR','Calf, right','cm',0,'Same as left.'],
 ['rhr','Resting heart rate','bpm',0,'On waking, sitting up, count your pulse for 60 seconds (or read a watch). Falls as fitness improves.']
];
const SITE=Object.fromEntries(SITES.map(s=>[s[0],s]));
const POSES=['front','side','back'];

/* ---------- derived numbers ---------- */
function derived(v){
  const s=BR.state,h=+(s.metrics&&s.metrics.h)||0,sex=(s.diet&&s.diet.sex)||'m',o=[];
  const w=+v.weight,wn=+v.waistN,nk=+v.neck,hp=+v.hips;
  if(h&&w)o.push(['BMI',(w/((h/100)**2)).toFixed(1),'Cannot tell muscle from fat.']);
  if(h&&wn)o.push(['Waist ÷ height',(wn/h).toFixed(2),'Under 0.50 is the usual healthy target.']);
  if(wn&&hp)o.push(['Waist ÷ hips',(wn/hp).toFixed(2),'WHO flags men from 0.90.']);
  let bf=null;const I=x=>x/2.54;
  if(h&&wn&&nk&&sex!=='f'&&wn>nk)bf=86.010*Math.log10(I(wn)-I(nk))-70.041*Math.log10(I(h))+36.76;
  if(h&&wn&&nk&&hp&&sex==='f')bf=163.205*Math.log10(I(wn)+I(hp)-I(nk))-97.684*Math.log10(I(h))-78.387;
  if(bf!=null&&isFinite(bf)){o.push(['Body fat (US Navy tape method)',bf.toFixed(1)+' %','An estimate, roughly ±3–4 %. Watch the trend, not the number.']);
    if(w)o.push(['Lean mass (estimate)',(w*(1-bf/100)).toFixed(1)+' kg','Should hold or rise while weight falls.'])}
  return o;
}

/* ---------- photo storage (IndexedDB) ---------- */
let dbp;
const db=()=>dbp||(dbp=new Promise((res,rej)=>{const r=indexedDB.open('bodyrebuild',1);r.onupgradeneeded=()=>r.result.createObjectStore('photos',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}));
async function tx(mode,fn){const d=await db();return new Promise((res,rej)=>{const t=d.transaction('photos',mode),r=fn(t.objectStore('photos'));let out;if(r)r.onsuccess=()=>out=r.result;t.oncomplete=()=>res(out);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)})}
const pGet=id=>tx('readonly',s=>s.get(id)),pAll=()=>tx('readonly',s=>s.getAll()),pPut=o=>tx('readwrite',s=>s.put(o)),pDel=id=>tx('readwrite',s=>s.delete(id));

/* ---------- optional passcode lock (PBKDF2 600k → AES-GCM 256) ---------- */
const LOCK='bodyrebuild.lock';
const b64=u=>btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const lockInfo=()=>{try{return JSON.parse(localStorage.getItem(LOCK)||'null')}catch(e){return null}};
let KEY=null;
async function derive(pass,salt){const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function seal(key,buf){const iv=crypto.getRandomValues(new Uint8Array(12));return{iv,ct:await crypto.subtle.encrypt({name:'AES-GCM',iv},key,buf)}}
const open=(key,iv,ct)=>crypto.subtle.decrypt({name:'AES-GCM',iv},key,ct);
async function unlock(pass){const L=lockInfo();if(!L)return true;const k=await derive(pass,unb64(L.salt));
  try{await open(k,unb64(L.iv),unb64(L.check));KEY=k;return true}catch(e){return false}}
async function toStored(rec,blob){
  if(lockInfo()){if(!KEY)throw new Error('locked');const{iv,ct}=await seal(KEY,await blob.arrayBuffer());return Object.assign(rec,{enc:true,iv,data:ct,type:blob.type})}
  return Object.assign(rec,{enc:false,data:blob,type:blob.type})}
async function blobOf(rec){if(!rec)return null;if(!rec.enc)return rec.data;if(!KEY)return null;return new Blob([await open(KEY,rec.iv,rec.data)],{type:rec.type||'image/jpeg'})}
const urls=new Map();
async function urlOf(id){if(urls.has(id))return urls.get(id);const b=await blobOf(await pGet(id));if(!b)return null;const u=URL.createObjectURL(b);urls.set(id,u);return u}
function dropUrls(){for(const u of urls.values())URL.revokeObjectURL(u);urls.clear()}
const locked=()=>!!lockInfo()&&!KEY;

/* re-encode: strips EXIF (incl. GPS location) and shrinks to ~1600 px */
async function shrink(src){
  let w,h,draw;
  if(src instanceof HTMLVideoElement){w=src.videoWidth;h=src.videoHeight;draw=src}
  else{const bmp=await createImageBitmap(src);w=bmp.width;h=bmp.height;draw=bmp}
  const k=Math.min(1,1600/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);
  c.getContext('2d').drawImage(draw,0,0,c.width,c.height);if(draw.close)draw.close();
  return new Promise(r=>c.toBlob(r,'image/jpeg',0.85));
}

/* ---------- UI state ---------- */
let tab='new',editing=null,pending=[],trendKey='waistN';
const root=$('#measureApp');

function render(){
  if(!root)return;
  root.querySelectorAll('.mseg button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.t===tab));
  const p=$('#mPanel');
  ({new:drawNew,progress:drawProgress,photos:drawPhotos,privacy:drawPrivacy})[tab](p);
}
root&&root.querySelectorAll('.mseg button').forEach(b=>b.onclick=()=>{tab=b.dataset.t;render()});

/* ----- new check-in ----- */
function drawNew(p){
  const m=editing?S().measures.find(x=>x.id===editing):null,v=m?m.v:{};
  const last=[...S().measures].sort((a,b)=>b.date.localeCompare(a.date)).find(x=>x.id!==editing);
  const inp=s=>`<label class="field"><span>${esc(s[1])} <span class="mute small">(${s[2]})</span></span>
    <input data-k="${s[0]}" type="number" inputmode="decimal" step="0.1" value="${v[s[0]]??''}" placeholder="${last&&last.v[s[0]]!=null?'last '+last.v[s[0]]:''}">
    <details class="how"><summary>How to measure</summary><p class="small">${esc(s[4])}</p></details></label>`;
  p.innerHTML=`
  ${editing?`<p class="flagbox">Editing the check-in from ${fmtD(m.date)}. <button type="button" id="mCancel">Cancel edit</button></p>`:''}
  <div class="card mrule"><b>Measure like a pro</b>
   <ul class="small"><li>Every 2 weeks, same day, first thing in the morning, after the toilet, before food.</li>
   <li>Weigh daily or 3× a week if you like, but judge by the <b>weekly average</b>; day-to-day swings of 1–2 kg are water and food.</li>
   <li>Flexible cloth tape, snug on the skin but not pressing in. Measure each site twice; if they differ by more than 0.5 cm, do a third and use the middle one.</li>
   <li>Same person, same tape, same time. A partner measuring is more repeatable than doing it yourself.</li></ul></div>
  <label class="field"><span>Date</span><input id="mDate" type="date" value="${m?m.date:BR.today()}"></label>
  <h3>Core numbers</h3><div class="mgrid">${SITES.filter(s=>s[3]).map(inp).join('')}</div>
  <details class="card" ${SITES.some(s=>!s[3]&&v[s[0]]!=null)?'open':''}><summary><b>Full set</b> <span class="small mute">(chest, arms, legs, heart rate · do monthly)</span></summary><div class="mgrid">${SITES.filter(s=>!s[3]).map(inp).join('')}</div></details>
  <label class="field"><span>Notes</span><textarea id="mNote" rows="2" placeholder="Sleep, how you feel, anything unusual">${esc(m?m.note:'')}</textarea></label>
  <h3>Progress photos <span class="tag">Optional</span></h3>
  <p class="small mute">Same spot, same light, same clothes (underwear or shorts), phone at belly-button height about 2 m away, arms slightly out. The camera shows your last photo faintly so you can line up.</p>
  ${locked()?`<p class="flagbox">Photos are locked. Unlock them in the Photos tab first.</p>`:
  `<div class="chips2">${POSES.map(x=>`<button type="button" data-cam="${x}">📷 ${x[0].toUpperCase()+x.slice(1)}</button>`).join('')}
    <label class="howbtn" style="display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:10px;padding:0 14px;min-height:44px;cursor:pointer">Add from gallery<input type="file" id="mFile" accept="image/*" hidden></label></div>
  <div class="thumbs" id="mPend"></div>`}
  ${m&&m.photos&&m.photos.length?`<p class="small mute">${m.photos.length} photo(s) already saved with this check-in.</p>`:''}
  <button type="button" class="pri donebtn" id="mSave">${editing?'Save changes':'Save check-in'}</button>`;
  if($('#mCancel'))$('#mCancel').onclick=()=>{editing=null;clearPending();render()};
  p.querySelectorAll('[data-cam]').forEach(b=>b.onclick=()=>camera(b.dataset.cam));
  if($('#mFile'))$('#mFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
    const pose=await pickPose();if(!pose)return;addPending(pose,await shrink(f))};
  drawPending();
  $('#mSave').onclick=saveCheck;
}
function pickPose(){return new Promise(r=>{const x=prompt('Which view is this photo? Type front, side or back','front');if(!x)return r(null);const y=x.trim().toLowerCase();r(POSES.includes(y)?y:'front')})}
function addPending(pose,blob){pending.push({pose,blob,url:URL.createObjectURL(blob)});drawPending()}
function clearPending(){pending.forEach(x=>URL.revokeObjectURL(x.url));pending=[]}
function drawPending(){const el=$('#mPend');if(!el)return;
  el.innerHTML=pending.map((x,i)=>`<figure><img src="${x.url}" alt="${x.pose} photo, not saved yet"><figcaption>${x.pose} · <button type="button" data-rm="${i}">Remove</button></figcaption></figure>`).join('');
  el.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{const[x]=pending.splice(+b.dataset.rm,1);URL.revokeObjectURL(x.url);drawPending()})}
async function saveCheck(){
  const v={};root.querySelectorAll('[data-k]').forEach(i=>{const n=parseFloat(i.value);if(isFinite(n)&&n>0)v[i.dataset.k]=Math.round(n*10)/10});
  const date=$('#mDate').value||BR.today(),note=$('#mNote').value.trim();
  if(!Object.keys(v).length&&!pending.length&&!note){BR.toast('Enter at least one number or photo');return}
  const old=editing?S().measures.find(x=>x.id===editing):null;
  const rec={id:old?old.id:uid('m'),ts:Date.parse(date+'T08:00'),date,v,note,photos:old?[...(old.photos||[])]:[],edited:Date.now()};
  try{for(const x of pending){const id=uid('p');await pPut(await toStored({id,mid:rec.id,date,pose:x.pose,ts:Date.now()},x.blob));rec.photos.push(id)}}
  catch(e){BR.toast('Could not save photos: '+(e&&e.message||e));return}
  const st=S();st.measures=st.measures.filter(x=>x.id!==rec.id);st.measures.push(rec);st.measures.sort((a,b)=>a.date.localeCompare(b.date));
  const latest=st.measures[st.measures.length-1];if(latest.id===rec.id){st.metrics=st.metrics||{};if(v.weight)st.metrics.w=String(v.weight);if(v.waistN)st.metrics.wa=String(v.waistN)}
  BR.save();BR.refresh();clearPending();editing=null;tab='progress';render();BR.toast('Check-in saved on this phone');
}

/* ----- progress ----- */
function series(k){return S().measures.filter(m=>m.v[k]!=null).map(m=>({d:m.date,y:m.v[k]})).sort((a,b)=>a.d.localeCompare(b.d))}
function chart(k){
  const s=series(k);if(s.length<2)return`<p class="small mute">The chart appears after two check-ins with this number.</p>`;
  const W=340,H=170,P=30,t=s.map(p=>Date.parse(p.d)),ys=s.map(p=>p.y),x0=Math.min(...t),x1=Math.max(...t)||x0+1,y0=Math.min(...ys),y1=Math.max(...ys),pad=(y1-y0)*.15||1;
  const X=v=>P+(W-P-8)*((v-x0)/((x1-x0)||1)),Y=v=>H-22-(H-34)*((v-(y0-pad))/((y1+pad)-(y0-pad)));
  const pts=s.map((p,i)=>`${X(t[i]).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
  return`<svg viewBox="0 0 ${W} ${H}" class="mchart" role="img" aria-label="${esc(SITE[k][1])} over time, from ${s[0].y} to ${s[s.length-1].y} ${SITE[k][2]}">
   <line x1="${P}" x2="${W-8}" y1="${H-22}" y2="${H-22}" stroke="var(--line)"/>
   <text x="${P-4}" y="${Y(y1)+4}" text-anchor="end" font-size="11" fill="var(--mute)">${y1}</text><text x="${P-4}" y="${Y(y0)+4}" text-anchor="end" font-size="11" fill="var(--mute)">${y0}</text>
   <text x="${P}" y="${H-6}" font-size="11" fill="var(--mute)">${fmtD(s[0].d)}</text><text x="${W-8}" y="${H-6}" font-size="11" fill="var(--mute)" text-anchor="end">${fmtD(s[s.length-1].d)}</text>
   <polyline points="${pts}" fill="none" stroke="var(--p2)" stroke-width="2.5" stroke-linejoin="round"/>
   ${s.map((p,i)=>`<circle cx="${X(t[i]).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3.5" fill="var(--p2)"><title>${fmtD(p.d)}: ${p.y}</title></circle>`).join('')}</svg>`;
}
function weekAvg(){const s=series('weight');if(!s.length)return'';const end=Date.parse(s[s.length-1].d),a=s.filter(p=>end-Date.parse(p.d)<7*864e5),b=s.filter(p=>{const g=end-Date.parse(p.d);return g>=7*864e5&&g<14*864e5});
  const av=x=>x.reduce((t,p)=>t+p.y,0)/x.length;if(!b.length)return`<p>7-day average weight: <b>${av(a).toFixed(1)} kg</b> <span class="small mute">(${a.length} weigh-in${a.length>1?'s':''})</span></p>`;
  const d=av(a)-av(b);return`<p>7-day average weight: <b>${av(a).toFixed(1)} kg</b>, ${d<=0?'down':'up'} ${Math.abs(d).toFixed(1)} kg on the week before. <span class="small mute">Fat-loss sweet spot: about 0.25–0.5 kg a week (0.5–1 % of body weight).</span></p>`}
function drawProgress(p){
  const ms=[...S().measures].sort((a,b)=>a.date.localeCompare(b.date));
  if(!ms.length){p.innerHTML='<p class="mute">No check-ins yet. Start with weight and waist in the New check-in tab.</p>';return}
  const first=ms[0],last=ms[ms.length-1],keys=SITES.map(s=>s[0]).filter(k=>ms.some(m=>m.v[k]!=null));
  const firstOf=k=>{const m=ms.find(m=>m.v[k]!=null);return m&&m.v[k]},lastOf=k=>{const m=[...ms].reverse().find(m=>m.v[k]!=null);return m&&m.v[k]};
  if(!keys.includes(trendKey))trendKey=keys[0];
  const latestAll={};for(const m of ms)Object.assign(latestAll,m.v);
  const dv=derived(latestAll);
  p.innerHTML=`
  ${weekAvg()}
  ${dv.length?`<div class="mac">${dv.map(d=>`<div class="card"><div class="small mute">${esc(d[0])}</div><div class="big" style="font-size:28px">${d[1]}</div><p class="small" style="margin:4px 0 0">${esc(d[2])}</p></div>`).join('')}</div>`:''}
  <label class="field"><span>Chart</span><select id="mTrend">${keys.map(k=>`<option value="${k}" ${k===trendKey?'selected':''}>${esc(SITE[k][1])}</option>`).join('')}</select></label>
  ${keys.length?chart(trendKey):''}
  <h3>Start → now <span class="small mute">(${fmtD(first.date)} → ${fmtD(last.date)})</span></h3>
  <table class="stack"><thead><tr><th>Site</th><th>First</th><th>Latest</th><th>Change</th></tr></thead><tbody>
  ${keys.map(k=>{const a=firstOf(k),b=lastOf(k),d=Math.round((b-a)*10)/10;return`<tr><td data-l="Site">${esc(SITE[k][1])}</td><td data-l="First">${a} ${SITE[k][2]}</td><td data-l="Latest">${b} ${SITE[k][2]}</td><td data-l="Change">${d>0?'+':''}${d}</td></tr>`}).join('')}
  </tbody></table>
  <p class="small mute">Good recomposition looks like: waist down, weight down slowly, arms and thighs holding or up, lean-mass estimate holding.</p>
  <h3>All check-ins</h3><ul class="log">${[...ms].reverse().map(m=>`<li><span class="dot" style="background:var(--panel);color:var(--ink);font-size:12px">${(m.photos||[]).length?'📷':'✎'}</span>
   <div><b>${fmtD(m.date)}</b><div class="small">${Object.entries(m.v).map(([k,v])=>`${esc((SITE[k]||[0,k])[1])} ${v}`).join(' · ')||'<span class="mute">photos only</span>'}</div>${m.note?`<div class="small mute">${esc(m.note)}</div>`:''}</div>
   <div class="save"><button type="button" data-med="${m.id}">Edit</button><button type="button" data-mdel="${m.id}">Delete</button></div></li>`).join('')}</ul>`;
  $('#mTrend').onchange=e=>{trendKey=e.target.value;render()};
  p.querySelectorAll('[data-med]').forEach(b=>b.onclick=()=>{editing=b.dataset.med;tab='new';render();scrollTo(0,0)});
  p.querySelectorAll('[data-mdel]').forEach(b=>b.onclick=async()=>{const m=S().measures.find(x=>x.id===b.dataset.mdel);if(!m)return;
    if(!confirm(`Delete the check-in from ${fmtD(m.date)}${(m.photos||[]).length?` and its ${m.photos.length} photo(s)`:''}? This cannot be undone.`))return;
    for(const id of m.photos||[])await pDel(id).catch(()=>{});
    const st=S();st.measures=st.measures.filter(x=>x.id!==m.id);st.deleted=[...(st.deleted||[]),m.id];BR.save();dropUrls();render()});
}

/* ----- photos: gallery + compare ----- */
let cmp={pose:'front',a:null,b:null,mode:'side'};
async function drawPhotos(p){
  if(locked()){p.innerHTML=`<div class="card"><b>Photos are locked</b><p class="small mute">Enter your passcode. It never leaves this phone.</p>
    <input id="mPass" type="password" autocomplete="current-password" placeholder="Passcode"><div class="save" style="margin-top:8px"><button type="button" class="pri" id="mUnlock">Unlock</button></div></div>`;
    const go=async()=>{$('#mUnlock').textContent='Checking…';if(await unlock($('#mPass').value)){render()}else{$('#mUnlock').textContent='Wrong passcode, try again'}};
    $('#mUnlock').onclick=go;$('#mPass').onkeydown=e=>{if(e.key==='Enter')go()};return}
  p.innerHTML='<p class="mute">Loading photos…</p>';
  let all=[];try{all=(await pAll()).sort((a,b)=>a.date.localeCompare(b.date)||a.ts-b.ts)}catch(e){p.innerHTML='<p class="flagbox">This browser blocked photo storage.</p>';return}
  if(!all.length){p.innerHTML='<p class="mute">No photos yet. Add them with a check-in. Front, side and back every 2–4 weeks is enough.</p>';return}
  const of=pose=>all.filter(x=>x.pose===pose);
  if(!of(cmp.pose).length)cmp.pose=all[0].pose;
  const list=of(cmp.pose);if(!list.find(x=>x.id===cmp.a))cmp.a=list[0].id;if(!list.find(x=>x.id===cmp.b))cmp.b=list[list.length-1].id;
  const opt=sel=>list.map(x=>`<option value="${x.id}" ${x.id===sel?'selected':''}>${fmtD(x.date)}</option>`).join('');
  const[ua,ub]=await Promise.all([urlOf(cmp.a),urlOf(cmp.b)]);
  const byDate={};for(const x of all)(byDate[x.date]=byDate[x.date]||[]).push(x);
  const thumbs=await Promise.all(all.map(async x=>[x.id,await urlOf(x.id)]));const T=Object.fromEntries(thumbs);
  p.innerHTML=`
  <h3>Compare</h3>
  <div class="mgrid"><label class="field"><span>View</span><select id="cPose">${POSES.filter(x=>of(x).length).map(x=>`<option ${x===cmp.pose?'selected':''}>${x}</option>`).join('')}</select></label>
   <label class="field"><span>Before</span><select id="cA">${opt(cmp.a)}</select></label><label class="field"><span>After</span><select id="cB">${opt(cmp.b)}</select></label></div>
  <div class="seg"><button type="button" data-cm="side" aria-pressed="${cmp.mode==='side'}">Side by side</button><button type="button" data-cm="fade" aria-pressed="${cmp.mode==='fade'}">Fade</button></div>
  ${cmp.mode==='side'?`<div class="cmp2"><figure><img src="${ua}" alt="Before"><figcaption>Before</figcaption></figure><figure><img src="${ub}" alt="After"><figcaption>After</figcaption></figure></div>`:
   `<div class="fade"><img src="${ua}" alt="Before"><img id="fB" src="${ub}" alt="After" style="opacity:.5"></div><label class="field"><span>Before ⟷ After</span><input type="range" id="fR" min="0" max="100" value="50"></label>`}
  <h3>All photos</h3>
  ${Object.entries(byDate).reverse().map(([d,xs])=>`<p style="margin:14px 0 6px"><b>${fmtD(d)}</b></p><div class="thumbs">${xs.map(x=>`<figure><img src="${T[x.id]||''}" alt="${x.pose} view, ${fmtD(d)}" loading="lazy"><figcaption>${x.pose} · <button type="button" data-pdel="${x.id}">Delete</button></figcaption></figure>`).join('')}</div>`).join('')}`;
  $('#cPose').onchange=e=>{cmp.pose=e.target.value;cmp.a=cmp.b=null;render()};$('#cA').onchange=e=>{cmp.a=e.target.value;render()};$('#cB').onchange=e=>{cmp.b=e.target.value;render()};
  p.querySelectorAll('[data-cm]').forEach(b=>b.onclick=()=>{cmp.mode=b.dataset.cm;render()});
  if($('#fR'))$('#fR').oninput=e=>$('#fB').style.opacity=e.target.value/100;
  p.querySelectorAll('[data-pdel]').forEach(b=>b.onclick=async()=>{if(!confirm('Delete this photo from the phone? This cannot be undone.'))return;const id=b.dataset.pdel;await pDel(id);
    for(const m of S().measures)if(m.photos&&m.photos.includes(id)){m.photos=m.photos.filter(x=>x!==id);m.edited=Date.now()}BR.save();if(urls.has(id)){URL.revokeObjectURL(urls.get(id));urls.delete(id)}render()});
}

/* ----- privacy & backups ----- */
async function drawPrivacy(p){
  const L=lockInfo();let n=0,est='';try{n=(await pAll()).length;const e=navigator.storage&&await navigator.storage.estimate();if(e)est=` · app storage used ≈ ${(e.usage/1048576).toFixed(1)} MB`}catch(e){}
  p.innerHTML=`
  <div class="card"><b>Where your data lives</b>
   <ul class="small"><li><b>Numbers and pain log:</b> this phone's browser storage, inside this app only. Not encrypted (Android encrypts the phone itself when it has a screen lock).</li>
   <li><b>Photos:</b> a separate store inside this app, ${n} photo(s)${est}. They are re-saved on capture, which removes the hidden location (GPS) and camera details. Photos taken with the in-app camera never go to your Gallery or Google Photos.</li>
   <li><b>Network:</b> this app sends nothing anywhere. No account, no analytics, no ads, no fonts or scripts from other sites. The only connection is downloading the app's own code from its web address (that server sees your IP address, like any website, but never your data).</li>
   <li><b>Risks that remain:</b> anyone who unlocks your phone can open the app; a "Save backup" file you share goes wherever you send it; clearing Chrome's site data for this app deletes everything, so keep backups.</li></ul></div>
  <div class="card" style="margin-top:14px"><b>Photo passcode</b> <span class="tag">${L?(KEY?'On · unlocked':'On · locked'):'Off'}</span>
   <p class="small mute">Encrypts every photo on this phone with AES-256 using a passcode only you know. <b>If you forget it, the photos cannot be recovered by anyone, including me.</b> Write it down somewhere safe.</p>
   ${L&&!KEY?'<p class="small">Unlock in the Photos tab to change or remove the passcode.</p>':
   `<input id="pw1" type="password" autocomplete="new-password" placeholder="${L?'New passcode (leave empty to remove)':'Passcode, 6+ characters'}"><input id="pw2" type="password" autocomplete="new-password" placeholder="Type it again" style="margin-top:8px">
    <div class="save" style="margin-top:8px"><button type="button" class="pri" id="pwSet">${L?'Change or remove passcode':'Turn on passcode'}</button>${L?'<button type="button" id="pwLock">Lock now</button>':''}</div>`}
  </div>
  <div class="card" style="margin-top:14px"><b>Backups</b>
   <p class="small mute">Your measurements are already inside the main backup (Log → Backup and restore). Photos are big, so they get their own file. If the passcode is on, the photo backup stays encrypted.</p>
   <div class="save"><button type="button" id="phBk" ${locked()?'disabled':''}>Save photo backup file</button><label class="howbtn" style="display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:10px;padding:0 14px;min-height:44px;cursor:pointer">Load photo backup<input type="file" id="phIn" accept=".json,application/json" hidden></label></div>
   <p class="small mute">Keep backup files on your PC or a USB stick. Avoid emailing them to yourself.</p></div>
  <div class="card" style="margin-top:14px"><b>Delete</b><div class="save" style="margin-top:8px"><button type="button" id="phWipe">Delete all photos</button></div></div>`;
  const ps=$('#pwSet');if(ps)ps.onclick=async()=>{const a=$('#pw1').value,b=$('#pw2').value;if(a!==b){BR.toast('Passcodes do not match');return}
    if(a&&a.length<6){BR.toast('Use at least 6 characters');return}ps.disabled=true;ps.textContent='Working…';
    try{await rekey(a||null);BR.toast(a?'Passcode set. Photos encrypted.':'Passcode removed')}catch(e){BR.toast('Failed: '+(e&&e.message||e))}render()};
  const pl=$('#pwLock');if(pl)pl.onclick=()=>{KEY=null;dropUrls();BR.toast('Photos locked');render()};
  $('#phBk').onclick=exportPhotos;$('#phIn').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(f)await importPhotos(f)};
  $('#phWipe').onclick=async()=>{const all=await pAll();if(!all.length){BR.toast('No photos');return}
    if(!confirm(`Delete all ${all.length} photos from this phone? This cannot be undone. Make a photo backup first if you want to keep them.`))return;
    for(const x of all)await pDel(x.id);for(const m of S().measures)if(m.photos&&m.photos.length){m.photos=[];m.edited=Date.now()}BR.save();dropUrls();BR.toast('All photos deleted');render()};
}
async function rekey(pass){ // re-encrypt every photo under the new passcode (or decrypt if pass is null)
  const all=await pAll(),plain=[];for(const x of all)plain.push([x,await blobOf(x)]);
  if(plain.some(([,b])=>!b))throw new Error('unlock first');
  if(pass){const salt=crypto.getRandomValues(new Uint8Array(16)),k=await derive(pass,salt),{iv,ct}=await seal(k,new TextEncoder().encode('body-rebuild-ok'));
    localStorage.setItem(LOCK,JSON.stringify({salt:b64(salt),iv:b64(iv),check:b64(ct)}));KEY=k}
  else{localStorage.removeItem(LOCK);KEY=null}
  for(const[x,b]of plain){const r={id:x.id,mid:x.mid,date:x.date,pose:x.pose,ts:x.ts};await pPut(await toStored(r,b))}
  dropUrls();
}
async function exportPhotos(){
  const all=await pAll();if(!all.length){BR.toast('No photos to back up');return}
  const out={kind:'body-rebuild-photos',v:1,lock:lockInfo(),photos:[]};
  for(const x of all){const buf=x.enc?x.data:await x.data.arrayBuffer();out.photos.push({id:x.id,mid:x.mid,date:x.date,pose:x.pose,ts:x.ts,type:x.type,enc:!!x.enc,iv:x.enc?b64(x.iv):null,data:b64chunk(buf)})}
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(out)],{type:'application/json'}));a.download=`body-rebuild-photos-${BR.today()}.json`;
  document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1500);
}
function b64chunk(buf){const u=new Uint8Array(buf);let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode(...u.subarray(i,i+0x8000));return btoa(s)}
async function importPhotos(f){
  let o;try{o=JSON.parse(await f.text());if(o.kind!=='body-rebuild-photos')throw 0}catch(e){BR.toast('Not a photo backup file');return}
  const cur=lockInfo(),same=JSON.stringify(cur)===JSON.stringify(o.lock);let key=same?KEY:null;
  if(o.lock&&!same){const pass=prompt('This backup is locked with a passcode. Enter it:');if(!pass)return;const k=await derive(pass,unb64(o.lock.salt));
    try{await open(k,unb64(o.lock.iv),unb64(o.lock.check));key=k}catch(e){BR.toast('Wrong passcode');return}}
  if(cur&&!KEY){BR.toast('Unlock photos first');return}
  let n=0;for(const x of o.photos){let blob;const bytes=unb64(x.data);
    if(x.enc){if(!key){BR.toast('Unlock photos first');return}blob=new Blob([await open(key,unb64(x.iv),bytes)],{type:x.type||'image/jpeg'})}else blob=new Blob([bytes],{type:x.type||'image/jpeg'});
    await pPut(await toStored({id:x.id,mid:x.mid,date:x.date,pose:x.pose,ts:x.ts},blob));n++;
    const m=S().measures.find(m=>m.id===x.mid);if(m&&!(m.photos||[]).includes(x.id)){(m.photos=m.photos||[]).push(x.id)}}
  BR.save();dropUrls();BR.toast(`Loaded ${n} photos`);render();
}

/* ---------- in-app camera with ghost overlay + timer ---------- */
let stream=null,facing='environment',camPose='front';
async function camera(pose){
  camPose=pose;const m=$('#camModal');
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){fallback();return}
  m.hidden=false;$('#camT').textContent=`${pose[0].toUpperCase()+pose.slice(1)} photo`;
  const prev=(await pAll().catch(()=>[])).filter(x=>x.pose===pose).sort((a,b)=>b.date.localeCompare(a.date)||b.ts-a.ts)[0];
  const gu=prev?await urlOf(prev.id):null;const g=$('#camGhost');g.src=gu||'';g.hidden=!gu||!$('#camGhostOn').checked;
  await startStream();
}
async function startStream(){
  stopStream();try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing,width:{ideal:1920},height:{ideal:1440}},audio:false});$('#camV').srcObject=stream;await $('#camV').play()}
  catch(e){closeCam();BR.toast('Camera blocked. Using the phone camera instead.');fallback()}
}
function stopStream(){if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}}
function closeCam(){stopStream();$('#camModal').hidden=true;clearInterval(cd);$('#camCount').hidden=true}
function fallback(){const i=document.createElement('input');i.type='file';i.accept='image/*';i.capture='environment';i.onchange=async()=>{if(i.files[0])addPending(camPose,await shrink(i.files[0]))};i.click()}
let cd;
async function snap(){const v=$('#camV');if(!v.videoWidth)return;addPending(camPose,await shrink(v));closeCam();BR.toast(`${camPose} photo added. Save the check-in to keep it.`)}
if($('#camModal')){
  $('#camClose').onclick=closeCam;$('#camSnap').onclick=snap;
  $('#camFlip').onclick=()=>{facing=facing==='environment'?'user':'environment';$('#camV').style.transform=facing==='user'?'scaleX(-1)':'';startStream()};
  $('#camGhostOn').onchange=e=>{const g=$('#camGhost');g.hidden=!e.target.checked||!g.getAttribute('src')};
  $('#camTimer').onclick=()=>{let n=10;const c=$('#camCount');c.hidden=false;c.textContent=n;clearInterval(cd);cd=setInterval(()=>{n--;if(n<=0){clearInterval(cd);c.hidden=true;snap()}else c.textContent=n},1000)};
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&stream)closeCam()});
}

window.BRM={render};
render();
})();
