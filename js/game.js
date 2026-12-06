/* Range Day Aim Trainer: game logic, pages, sound, saving, online sync, names, badges and medals. */
{
const $=s=>document.querySelector(s);
const store={
  get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},
  set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},
  del(k){try{localStorage.removeItem(k)}catch(e){}}
};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- configuration ---------- */
const DIFF={
  easy:{name:'Easy',r:46,count:20,time:40,pen:.5,life:{agility:0,endless:2.6},mult:1,metal:'Bronze'},
  normal:{name:'Normal',r:32,count:30,time:30,pen:1,life:{agility:2.2,endless:1.9},mult:1.5,metal:'Silver'},
  hard:{name:'Hard',r:21,count:40,time:20,pen:1.5,life:{agility:1.4,endless:1.35},mult:2,metal:'Gold'}
};
/* How targets behave for each input. A mouse has to travel to the target; a finger just lands on it,
   so on touch screens targets move faster, change direction, shrink while they wait, and
   "no-shoot" targets appear more often. drift = speed in px/s, jitter = direction changes per second,
   shrink = share of size lost over SHRINK_MS, decoy = chance a no-shoot target appears with a target. */
const TUNE={
  mouse:{easy:{drift:0,jitter:0,shrink:0,decoy:0},   normal:{drift:28,jitter:0,shrink:0,decoy:0},     hard:{drift:75,jitter:0,shrink:0,decoy:.15}},
  touch:{easy:{drift:30,jitter:.5,shrink:0,decoy:0}, normal:{drift:95,jitter:1.2,shrink:.3,decoy:.2}, hard:{drift:170,jitter:2,shrink:.45,decoy:.3}}
};
const SHRINK_MS=1600;
const MODES={
  takeout:{name:'Take-Out',blurb:'Clear every target as fast as you can. Each miss adds one more target.',glyph:'target'},
  agility:{name:'Agility',blurb:'Hit as many as you can before the clock runs out. Each miss costs time.',glyph:'clock'},
  endless:{name:'Endless',blurb:'Targets vanish faster and faster. Three misses or escapes and you are out.',glyph:'inf'}
};
const XS=[['cross','Cross'],['dotx','Dot'],['ringx','Ring']];
const XC=[['orange','#ff6b2c'],['cream','#f3e9dc'],['gold','#f2b84b'],['red','#ef4b4b'],['ink','#2a211b']];
const VIEWS=['play','setup','stats','awards','history','guide'];
const NAME_RE=/^[A-Za-z]{3,16}$/;

/* Season reset: when the admin wipes the database, they raise SEASON in config.js. Every browser then
   clears its own saved copy of the old season (claimed name, history, badges, cache, unsent results,
   a session in progress), so every player starts afresh. Settings such as theme and sound are kept. */
{const season=+((window.RANGE_CONFIG||{}).SEASON)||1;
 if((store.get('aim.season',1))!==season){
   for(const k of['aim.claim','aim.history','aim.global','aim.outbox','aim.badgeDates','aim.session'])store.del(k);
   const p=store.get('aim.prefs',null);if(p){delete p.user;store.set('aim.prefs',p)}
   store.set('aim.season',season);
 }}
let prefs=Object.assign({user:'',mode:'takeout',diff:'normal',sound:true,vol:80,xs:'cross',xc:'orange',theme:'dark'},store.get('aim.prefs',{}));
if(!MODES[prefs.mode])prefs.mode='takeout';
if(!DIFF[prefs.diff])prefs.diff='normal';
if(!XC.some(c=>c[0]===prefs.xc))prefs.xc='orange';
let hist=store.get('aim.history',[]);if(!Array.isArray(hist))hist=[];
let S=null,last=performance.now(),saveT=0,view='play';
let lbMode=MODES[prefs.lbMode]?prefs.lbMode:prefs.mode,lbDiff=DIFF[prefs.lbDiff]?prefs.lbDiff:prefs.diff;
const savePrefs=()=>store.set('aim.prefs',prefs);

/* ---------- player identity ----------
   pid    : random id for this player (public, appears in results)
   secret : random 128-bit code only this player knows. The server keeps only its SHA-256 hash and
            accepts results for a name only with the matching secret. Shown to the player as a
            recovery code so they can use their name on another device.
   claim  : the locked, unique shooter name */
const uuid=()=>{try{return crypto.randomUUID()}catch(e){return'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16)})}};
const randHex=n=>{try{return Array.from(crypto.getRandomValues(new Uint8Array(n/2)),b=>b.toString(16).padStart(2,'0')).join('')}catch(e){let s='';while(s.length<n)s+=Math.random().toString(16).slice(2);return s.slice(0,n)}};
let pid=store.get('aim.pid',null);if(!pid){pid=uuid();store.set('aim.pid',pid)}
let secret=store.get('aim.secret',null);if(!secret){secret=randHex(32);store.set('aim.secret',secret)}
let claim=store.get('aim.claim',null);
const me=()=>claim?claim.name:'';
const codeOf=s=>s.toUpperCase().match(/.{1,4}/g).join('-');

/* ---------- online results (Supabase REST API) ----------
   Finished sessions go into an "outbox" in localStorage first, then upload through the
   submit_session() database function. Failed uploads stay queued and retry on load, when the
   connection returns, and every 20 s. Each result has its own id, so a retry never counts twice. */
const CFG=window.RANGE_CONFIG||{};
const cloud={
  url:(CFG.SUPABASE_URL||'').replace(/\/+$/,''),key:CFG.SUPABASE_ANON_KEY||'',
  get enabled(){return!!(this.url&&this.key)},
  state:'idle',
  cache:Object.assign({boards:{},feed:[],top:[],champs:[],at:0},store.get('aim.global',{})),
  outbox:store.get('aim.outbox',[]),
  async req(path,opt={}){
    const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),9000);
    try{
      const r=await fetch(this.url+'/rest/v1/'+path,{...opt,signal:ctl.signal,headers:{apikey:this.key,...(this.key.startsWith('eyJ')?{Authorization:'Bearer '+this.key}:{}),'Content-Type':'application/json',...(opt.headers||{})}});
      if(!r.ok){const e=new Error('HTTP '+r.status);e.status=r.status;throw e}
      const txt=await r.text();return txt?JSON.parse(txt):null;
    }finally{clearTimeout(t)}
  },
  rpc(fn,args){return this.req('rpc/'+fn,{method:'POST',body:JSON.stringify(args)})},
  queue(rec){this.outbox.push(toRow(rec));store.set('aim.outbox',this.outbox);this.flush()},
  busy:false,
  async flush(){
    if(!this.enabled||this.busy||!this.outbox.length||!claim)return;this.busy=true;
    try{
      while(this.outbox.length){
        let res;
        try{res=await this.rpc('submit_session',{p_secret:secret,p_row:this.outbox[0]})}
        catch(e){if(e.status>=400&&e.status<500&&e.status!==408&&e.status!==429)res='invalid';else throw e}
        if(res==='rate_limited')throw new Error('rate limited');
        if(res==='unauthorised'){   // the server no longer knows this name (for example after a reset): claim again
          claim=null;store.del('aim.claim');renderName();renderRecords();renderAwards();
          toast('Please claim your shooter name again on the Setup page.');
          this.outbox=[];store.set('aim.outbox',this.outbox);break;
        }
        if(res!=='ok')console.warn('Range Day: result not accepted ('+res+')',this.outbox[0]);
        this.outbox.shift();store.set('aim.outbox',this.outbox);
      }
      this.state='ok';this.pull();
    }catch(e){this.state='error'}
    finally{this.busy=false;renderNet()}
  },
  async pull(){
    if(!this.enabled)return;
    const key=lbMode+'.'+lbDiff,order=lbMode==='takeout'?'time_ms.asc,score.desc,created_at.asc':'hits.desc,score.desc,created_at.asc';
    try{
      const [board,feed,top,champs]=await Promise.all([
        this.req(`best_runs?select=*&mode=eq.${lbMode}&diff=eq.${lbDiff}&order=${order}&limit=10`),
        this.req('sessions?select=*&order=created_at.desc&limit=30'),
        this.req('players?select=*&order=hits.desc&limit=10'),
        this.req('champions?select=*')
      ]);
      this.cache.boards[key]=board.map(fromRow);this.cache.feed=feed.map(fromRow);this.cache.top=top;
      this.cache.champs=champs.map(fromRow);this.cache.at=Date.now();
      store.set('aim.global',this.cache);this.state='ok';
    }catch(e){this.state='error'}
    renderNet();renderRecords();renderAwards();
  },
  /* download this player's own sessions, so history, badges and levels follow them across devices */
  async pullMine(){
    if(!this.enabled||!claim)return;
    try{
      const rows=await this.req(`sessions?select=*&player_id=eq.${encodeURIComponent(pid)}&order=created_at.desc&limit=300`);
      const have=new Set(hist.map(h=>h.id));let added=0;
      for(const w of rows)if(!have.has(w.id)){hist.push(fromRow(w));added++}
      if(added){hist.sort((a,b)=>a.date-b.date);if(hist.length>300)hist=hist.slice(-300);store.set('aim.history',hist);renderRecords();renderAwards()}
    }catch(e){}
  }
};
function toRow(r){return{id:r.id,player_id:pid,username:r.user,mode:r.mode,diff:r.diff,forfeit:!!r.forfeit,hits:r.hits,misses:r.misses,escaped:r.escaped||0,
  accuracy:+r.acc.toFixed(4),prec:+r.prec.toFixed(4),time_ms:r.time,avg_ms:r.avg,reaction_ms:r.rt,fastest_ms:r.fast,score:r.score,bullseyes:r.bulls,best_streak:r.streak,input:r.input||'mouse'}}
function fromRow(w){return{id:w.id,pid:w.player_id,user:w.username,mode:w.mode,diff:w.diff,forfeit:w.forfeit,hits:w.hits,misses:w.misses,escaped:w.escaped,
  acc:w.accuracy,prec:w.prec,time:w.time_ms,avg:w.avg_ms,rt:w.reaction_ms,fast:w.fastest_ms,score:w.score,bulls:w.bullseyes,streak:w.best_streak,input:w.input||'mouse',date:Date.parse(w.created_at)}}
const ago=t=>{if(!t)return'never';const s=Math.round((Date.now()-t)/1000);return s<10?'just now':s<60?s+' s ago':s<3600?Math.round(s/60)+' min ago':Math.round(s/3600)+' h ago'};
function renderNet(){
  let cls,txt;
  if(!cloud.enabled){cls='off';txt='Online scores not connected'}
  else if(cloud.outbox.length){cls='wait';txt=cloud.outbox.length+' result'+(cloud.outbox.length>1?'s':'')+' waiting to upload'}
  else if(cloud.state==='error'){cls='off';txt='Offline · showing results from '+ago(cloud.cache.at)}
  else{cls='on';txt='Live · updated '+ago(cloud.cache.at)}
  for(const e of document.querySelectorAll('.net')){e.className='net '+cls;e.textContent=txt}
  $('#foot').textContent=cloud.enabled?'Range Day · results are shared online with every player.':'Range Day · online scores are off, so results are saved on this device only.';
}
const arena=$('#arena'),tgt=$('#tgt'),dec=$('#dec'),xh=$('#xh'),ltc=$('#lt circle');
function toast(msg){const t=$('#toast');t.innerHTML=msg;t.hidden=false;t.classList.remove('show');void t.offsetWidth;t.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>t.hidden=true,3200)}

/* ---------- sound (synthesised with Web Audio, no files needed) ---------- */
let ac=null,master=null,unlocked=false;
const vol=()=>Math.max(0,Math.min(1,(prefs.vol==null?80:prefs.vol)/100));
function audio(){
  try{
    if(!ac){const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return null;ac=new AC();master=ac.createGain();master.gain.value=vol();master.connect(ac.destination)}
    if(ac.state!=='running')ac.resume().catch(()=>{});
    return ac;
  }catch(e){return null}
}
function unlock(){
  const a=audio();if(!a||unlocked)return;
  try{const s=a.createBufferSource();s.buffer=a.createBuffer(1,1,22050);s.connect(a.destination);s.start(0);unlocked=true}catch(e){}
}
['pointerdown','touchend','keydown'].forEach(ev=>document.addEventListener(ev,unlock,{capture:true,passive:true}));
function tone(f,d,type,g,f2,delay){
  const a=audio();if(!a||!prefs.sound)return;
  const t=a.currentTime+(delay||0),o=a.createOscillator(),v=a.createGain();
  o.type=type||'sine';o.frequency.setValueAtTime(f,t);if(f2)o.frequency.exponentialRampToValueAtTime(f2,t+d);
  v.gain.setValueAtTime(g,t);v.gain.exponentialRampToValueAtTime(.0001,t+d);
  o.connect(v);v.connect(master);o.start(t);o.stop(t+d+.02);
}
function noise(d,freq,g){
  const a=audio();if(!a||!prefs.sound)return;
  const n=Math.floor(a.sampleRate*d),b=a.createBuffer(1,n,a.sampleRate),c=b.getChannelData(0);
  for(let i=0;i<n;i++)c[i]=(Math.random()*2-1)*Math.pow(1-i/n,2.5);
  const s=a.createBufferSource(),f=a.createBiquadFilter(),v=a.createGain();
  s.buffer=b;f.type='lowpass';f.frequency.value=freq;v.gain.value=g;s.connect(f);f.connect(v);v.connect(master);s.start();
}
const sfx={
  shot(){noise(.14,2600,.55);tone(150,.09,'sine',.5,45)},
  hit(ring){const f=900+ring*90;tone(f,.28,'triangle',.22);tone(f*1.5,.22,'sine',.1);if(ring===10)tone(f*2,.4,'sine',.12,0,.05)},
  miss(){tone(170,.18,'sine',.35,60);noise(.1,500,.3)},
  noshoot(){tone(220,.35,'sawtooth',.12,110);tone(180,.35,'square',.06,90,.05)},
  beep(hi){tone(hi?1320:660,hi?.32:.14,'square',.08)},
  over(){[523,659,784].forEach((f,i)=>tone(f,.35,'triangle',.15,0,i*.11))},
  fanfare(){[523,659,784,1047].forEach((f,i)=>tone(f,.45,'triangle',.16,0,.35+i*.12))},
  lose(){tone(300,.5,'sawtooth',.08,90)}
};

/* ---------- pages (hash routing) ---------- */
function route(){
  let v=location.hash.slice(1);if(!VIEWS.includes(v))v='play';view=v;
  for(const k of VIEWS)$('#v-'+k).hidden=k!==v;
  document.querySelectorAll('.nav a').forEach(a=>{if(a.getAttribute('href')==='#'+v)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
  if(v!=='play'&&S&&(S.phase==='playing'||S.phase==='countdown'))pause();
  if(v==='play')place();
  if((v==='stats'||v==='history'||v==='awards')&&cloud.enabled)cloud.pull();
  window.scrollTo(0,0);
}
window.addEventListener('hashchange',route);
const go=v=>{if(location.hash!=='#'+v)location.hash=v;else route()};

/* ---------- theme & sound buttons ---------- */
function applyTheme(){
  const light=prefs.theme==='light';
  document.documentElement.classList.toggle('light',light);
  $('#themeBtn').innerHTML=(light
    ?'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/></svg>'
    :'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>')
    +`<span>${light?'Dark mode':'Light mode'}</span>`;
  $('#themeBtn').setAttribute('aria-label',light?'Switch to dark mode':'Switch to light mode');
}
function sndBtn(){
  const b=$('#sndBtn');b.setAttribute('aria-pressed',prefs.sound);
  b.innerHTML=`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/>${prefs.sound?'<path d="M17 8a5 5 0 0 1 0 8M19.5 5.5a8.5 8.5 0 0 1 0 13"/>':'<path d="M17 9l5 6M22 9l-5 6"/>'}</svg><span>Sound ${prefs.sound?'on':'off'}</span>`;
}

/* ---------- input detection ---------- */
let lastPtr=window.matchMedia&&matchMedia('(pointer: coarse)').matches?'touch':'mouse';
document.addEventListener('pointerdown',e=>{const p=e.pointerType==='mouse'?'mouse':e.pointerType?'touch':lastPtr;if(p!==lastPtr){lastPtr=p;if(view==='setup')renderSpec()}},{capture:true,passive:true});
const devIcon=i=>i==='touch'
  ?'<svg class="dev" viewBox="0 0 24 24" aria-label="Touch screen" role="img"><title>Touch screen</title><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/></svg>'
  :'<svg class="dev" viewBox="0 0 24 24" aria-label="Mouse" role="img"><title>Mouse</title><rect x="6.5" y="3" width="11" height="18" rx="5.5"/><path d="M12 7v3"/></svg>';

/* ---------- shooter name: letters only, unique, locked once claimed ---------- */
function renderName(){
  const box=$('#nameBox');
  if(claim){
    box.innerHTML=`<span class="lbl">Shooter name</span>
      <div class="locked"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg><b>${esc(claim.name)}</b><span>Locked</span></div>
      ${cloud.enabled?`<div class="recov"><span>Recovery code</span><code id="codeTxt">${'••••-'.repeat(7)}••••</code>
        <button class="sbtn" type="button" data-act="showcode" id="showBtn">Show</button><button class="sbtn" type="button" data-act="copycode" id="copyBtn">Copy</button></div>
      <p class="hint">Keep this code private. With your name and this code you can play as <b>${esc(claim.name)}</b> on another device, or after clearing your browser.</p>`
      :'<p class="hint">Your name is locked on this device.</p>'}`;
  }else{
    box.innerHTML=`<label class="lbl" for="user">Shooter name</label>
      <div class="namerow"><input class="inp" id="user" maxlength="16" pattern="[A-Za-z]{3,16}" autocomplete="nickname" autocapitalize="words" spellcheck="false" placeholder="Letters only, e.g. Shalom" value="${esc((prefs.user||'').replace(/[^A-Za-z]/g,''))}">
      <button class="btn" type="button" data-act="claim" id="claimBtn">Claim name</button></div>
      <div class="err" id="uErr" role="alert"></div>
      <p class="hint">3 to 16 letters (A–Z), no numbers, spaces or symbols. Once claimed, your name is locked and nobody else can use it.</p>
      <div class="pidline"><span>Your player ID</span><code>${esc(pid)}</code><button class="sbtn" type="button" data-act="copypid" id="pidBtn">Copy</button></div>
      <p class="hint">Played before the update on another device or browser? Send this ID to the game's admin so your old results can be moved to you.</p>
      ${cloud.enabled?`<details class="restore"><summary>Already have a name on another device?</summary>
        <div class="restore-in"><input class="inp" id="rName" maxlength="16" placeholder="Your shooter name" spellcheck="false">
        <input class="inp" id="rCode" maxlength="39" placeholder="Recovery code, e.g. 1A2B-3C4D-…" spellcheck="false" autocomplete="off">
        <button class="btn ghost" type="button" data-act="restore" id="restoreBtn">Restore my name</button><div class="err" id="rErr" role="alert"></div></div></details>`:''}`;
  }
}
function nameErr(m){const e=$('#uErr');if(e)e.textContent=m}
document.addEventListener('input',e=>{
  if(e.target.id==='user'||e.target.id==='rName'){
    const v=e.target.value,clean=v.replace(/[^A-Za-z]/g,'');
    if(v!==clean){e.target.value=clean;(e.target.id==='user'?nameErr:m=>$('#rErr').textContent=m)('Only letters A–Z are allowed: no numbers, spaces or symbols.')}
    else if(e.target.id==='user')nameErr('');
    if(e.target.id==='user'){prefs.user=clean;savePrefs()}
  }
});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='user'){e.preventDefault();act.claim()}if(e.key==='Enter'&&(e.target.id==='rCode'||e.target.id==='rName')){e.preventDefault();act.restore()}});
function setClaim(name){
  claim={name,at:Date.now()};store.set('aim.claim',claim);prefs.user=name;savePrefs();
  for(const h of hist)if(!h.pid)h.pid=pid;store.set('aim.history',hist);
  renderName();renderRecords();renderAwards();cloud.pullMine();cloud.flush();
}

/* ---------- setup page ---------- */
function renderSetup(){
  renderName();
  $('#modes').innerHTML=Object.entries(MODES).map(([k,m])=>`<label class="mode"><input type="radio" name="mode" value="${k}" ${k===prefs.mode?'checked':''}><b>${m.name}</b><span>${m.blurb}</span></label>`).join('');
  $('#diffs').innerHTML=Object.entries(DIFF).map(([k,d])=>`<label><input type="radio" name="diff" value="${k}" ${k===prefs.diff?'checked':''}>${d.name}</label>`).join('');
  $('#xStyle').innerHTML=XS.map(([k,n])=>`<label class="xo"><input type="radio" name="xs" value="${k}" ${k===prefs.xs?'checked':''}>${n}</label>`).join('');
  $('#xColor').innerHTML=XC.map(([k,c])=>`<label class="xo" title="${k}"><input type="radio" name="xc" value="${k}" aria-label="${k}" ${k===prefs.xc?'checked':''}><i class="sw" style="background:${c}"></i></label>`).join('');
  $('#vol').value=vol()*100;$('#volOut').textContent=Math.round(vol()*100)+'%';
  applyXh();renderSpec();
}
function applyXh(){
  xh.className='xh '+prefs.xs+(xh.classList.contains('on')?' on':'');
  $('#pvX').className='xh '+prefs.xs;
  document.documentElement.style.setProperty('--xc',(XC.find(c=>c[0]===prefs.xc)||XC[0])[1]);
}
const moveText=t=>!t.drift?'Static':t.jitter?(t.drift>120?'Fast, changes direction':t.drift>60?'Drifts, changes direction':'Slow, wanders'):(t.drift>50?'Fast drift':'Slow drift');
function specRows(m,d,dk,inp){
  const t=TUNE[inp][dk],rows=[];
  if(m==='takeout')rows.push(['Targets',d.count],['Miss penalty','+1 target']);
  if(m==='agility')rows.push(['Time limit',d.time+' s'],['Miss penalty','−'+d.pen+' s'],['Target lifetime',d.life.agility?d.life.agility+' s, then it moves':'Stays until hit']);
  if(m==='endless')rows.push(['Lives',3],['Miss or escape','−1 life'],['Target lifetime',d.life.endless+' s, shrinking 3% per hit']);
  rows.push(['Target diameter',d.r*2+' px'],['Movement',moveText(t)]);
  if(t.shrink)rows.push(['Shrinks while waiting','to '+Math.round((1-t.shrink)*100)+'% in 1.6 s']);
  rows.push(['No-shoot targets',t.decoy?Math.round(t.decoy*100)+'% of targets':'None'],['Points','Ring 6–10 × '+d.mult+' + streak']);
  return rows;
}
function renderSpec(){
  const d=DIFF[prefs.diff],m=prefs.mode;
  $('#spec').innerHTML=specRows(m,d,prefs.diff,lastPtr).map(r=>`<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('');
  $('#specTitle').textContent=`${MODES[m].name} · ${d.name}`;
  $('#specDev').innerHTML=`${devIcon(lastPtr)} Rules for ${lastPtr==='touch'?'touch screens':'mouse and trackpad'}`;
  $('#idleSum').textContent=`${MODES[m].name} · ${d.name}. ${MODES[m].blurb}`;
  $('#pvT').setAttribute('width',d.r*2);$('#pvT').setAttribute('height',d.r*2);
  renderBars();
}
$('#setup').addEventListener('change',e=>{
  const t=e.target;
  if(t.name&&t.type==='radio'){
    prefs[t.name]=t.value;savePrefs();
    if(t.name==='xs'||t.name==='xc')applyXh();
    else{lbMode=prefs.lbMode=prefs.mode;lbDiff=prefs.lbDiff=prefs.diff;savePrefs();renderSpec();renderRecords();cloud.pull()}
  }
});
$('#vol').addEventListener('input',e=>{prefs.vol=+e.target.value;savePrefs();$('#volOut').textContent=prefs.vol+'%';if(master)master.gain.value=vol()});
$('#vol').addEventListener('change',()=>sfx.hit(9));

/* ---------- geometry ---------- */
const tune=()=>TUNE[S.input||'mouse'][S.diff];
const scale=()=>Math.max(.7,Math.min(1.15,Math.min(arena.clientWidth,arena.clientHeight)/560));
function baseRad(){let r=DIFF[S.diff].r*scale();if(S.mode==='endless')r*=Math.max(.75,1-S.hits*.004);return r}
function rad(){const sh=tune().shrink;if(!sh||!S.target)return baseRad();return baseRad()*(1-sh*Math.min(1,(S.elapsed-S.target.born)/SHRINK_MS))}
function bounds(r){
  // keep targets below the HUD bar, whose height varies (it wraps onto more lines on phones)
  const W=arena.clientWidth,H=arena.clientHeight,hb=$('#hud'),top=Math.max(70,(hb&&!hb.hidden?hb.offsetHeight:0)+8);
  return{x0:r+14,x1:Math.max(r+14,W-r-14),y0:top+r,y1:Math.max(top+r,H*.8-r),W,H};
}
function pickSpot(r,b,avoid,minD){
  let x,y,i=0;
  do{x=b.x0+Math.random()*(b.x1-b.x0);y=b.y0+Math.random()*(b.y1-b.y0);i++}
  while(i<40&&avoid.some(p=>p&&Math.hypot(x-p.fx*b.W,y-p.fy*b.H)<minD));
  return[x,y];
}
function mover(x,y,b){const sp=tune().drift*scale(),a=Math.random()*Math.PI*2;return{fx:x/b.W,fy:y/b.H,born:S.elapsed,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp}}
function spawn(){
  const r=baseRad(),b=bounds(r),[x,y]=pickSpot(r,b,[S.target,S.decoy],Math.max(r*3,130));
  S.target=mover(x,y,b);
  if(Math.random()<tune().decoy){const[dx,dy]=pickSpot(r,b,[S.target],Math.max(r*3.2,140));S.decoy=mover(dx,dy,b);flip(dec)}else S.decoy=null;
  dec.hidden=!S.decoy;tgt.hidden=false;flip(tgt);place();
}
function flip(el){el.hidden=false;const f=el.querySelector('.face');f.classList.remove('up');void f.offsetWidth;f.classList.add('up')}
function put(el,o,r){const W=arena.clientWidth,H=arena.clientHeight;el.style.width=el.style.height=r*2+'px';el.style.transform=`translate(${o.fx*W-r}px,${o.fy*H-r}px)`}
function place(){
  if(!S||!arena.clientWidth)return;
  if(S.target){put(tgt,S.target,rad());const L=S.life;$('#lt').style.display=L?'block':'none';if(L)ltc.setAttribute('stroke-dashoffset',Math.min(100,(S.elapsed-S.target.born)/L*100))}
  if(S.decoy){dec.hidden=false;put(dec,S.decoy,baseRad())}else dec.hidden=true;
}
function move(o,dt){
  if(!o||(!o.vx&&!o.vy))return;const t=tune(),r=baseRad(),b=bounds(r);
  if(t.jitter&&Math.random()<t.jitter*dt/1000){const sp=Math.hypot(o.vx,o.vy),a=Math.random()*Math.PI*2;o.vx=Math.cos(a)*sp;o.vy=Math.sin(a)*sp}
  let x=o.fx*b.W+o.vx*dt/1000,y=o.fy*b.H+o.vy*dt/1000;
  if(x<b.x0||x>b.x1){o.vx*=-1;x=Math.max(b.x0,Math.min(b.x1,x))}
  if(y<b.y0||y>b.y1){o.vy*=-1;y=Math.max(b.y0,Math.min(b.y1,y))}
  o.fx=x/b.W;o.fy=y/b.H;
}

/* ---------- effects ---------- */
function fx(cls,x,y,html,ms){const e=document.createElement('div');e.className=cls;e.style.left=x+'px';e.style.top=y+'px';if(html)e.innerHTML=html;arena.appendChild(e);setTimeout(()=>e.remove(),ms);return e}
function chips(x,y){
  for(let i=0;i<9;i++){
    const e=fx('chip',x,y,'',650),a=Math.random()*Math.PI*2,d=30+Math.random()*50;
    e.style.setProperty('--dx',Math.cos(a)*d+'px');e.style.setProperty('--dy',Math.sin(a)*d+20+'px');e.style.setProperty('--r',(Math.random()*500-250)+'deg');
  }
}
function ghost(el,o,r,px,py){
  const x=o.fx*arena.clientWidth,y=o.fy*arena.clientHeight,g=el.cloneNode(true);
  g.removeAttribute('id');g.className='gtgt';const l=g.querySelector('.lt');if(l)l.remove();
  if(px!=null){const h=document.createElement('span');h.className='hole';h.style.left=(px-x+r)+'px';h.style.top=(py-y+r)+'px';g.appendChild(h)}
  arena.appendChild(g);requestAnimationFrame(()=>g.querySelector('.face').className='face down');setTimeout(()=>g.remove(),420);
}
function shake(){arena.classList.remove('shake');void arena.offsetWidth;arena.classList.add('shake')}

/* ---------- shooting ---------- */
arena.addEventListener('pointerdown',e=>{
  if(!S||S.phase!=='playing'||e.button>0||e.target.closest('button,.card,a'))return;
  e.preventDefault();
  // a session started with a mouse switches to touch rules for good if the screen is touched
  if(e.pointerType&&e.pointerType!=='mouse'&&S.input!=='touch'){S.input='touch';toast('Touch screen detected: touch rules are on for this session.')}
  const b=arena.getBoundingClientRect(),px=e.clientX-b.left,py=e.clientY-b.top,r=rad();
  const d=Math.hypot(px-S.target.fx*b.width,py-S.target.fy*b.height);
  const dd=S.decoy?Math.hypot(px-S.decoy.fx*b.width,py-S.decoy.fy*b.height):Infinity;
  sfx.shot();xh.classList.add('kick');setTimeout(()=>xh.classList.remove('kick'),90);
  if(d<=r){
    const frac=d/r,ring=10-Math.min(4,Math.floor(frac*5)),rt=S.elapsed-S.target.born;
    S.hits++;S.ringSum+=ring;S.precSum+=1-frac;S.rtSum+=rt;S.rtBest=S.rtBest==null?rt:Math.min(S.rtBest,rt);
    S.streak++;S.bestStreak=Math.max(S.bestStreak,S.streak);if(ring===10)S.bulls++;
    const pts=Math.round(ring*DIFF[S.diff].mult*(1+Math.min(S.streak,20)*.05));S.score+=pts;
    sfx.hit(ring);fx('hm'+(ring===10?' bull':''),px,py,'<i></i><i></i><i></i><i></i>',300);
    fx('pop',px,py-r*.4,`+${pts}<small>${ring===10?'Bullseye':ring+' ring'} · ${(rt/1000).toFixed(2)}s</small>`,850);
    chips(px,py);ghost(tgt,S.target,r,px,py);
    if(S.decoy){ghost(dec,S.decoy,baseRad(),null);S.decoy=null}
    if(S.mode==='endless')S.life=Math.max(550,S.life*.97);
    if(S.mode==='takeout'&&S.hits>=S.required){S.target=null;tgt.hidden=true;dec.hidden=true;return end(false)}
    spawn();
  }else if(dd<=baseRad()){
    // hit a no-shoot target: a heavier penalty than a plain miss
    S.misses++;S.noshoot=(S.noshoot||0)+1;S.streak=0;sfx.noshoot();shake();
    ghost(dec,S.decoy,baseRad(),px,py);S.decoy=null;dec.hidden=true;
    let msg='No-shoot!';
    if(S.mode==='takeout'){S.required+=2;msg='No-shoot! +2 targets'}
    if(S.mode==='agility'){S.timeLeft-=DIFF[S.diff].pen*2000;msg=`No-shoot! −${DIFF[S.diff].pen*2}s`}
    if(S.mode==='endless'){S.lives--;msg='No-shoot! −1 life'}
    fx('pop bad',px,py-18,msg,1000);
    if(S.mode==='endless'&&S.lives<=0)return end(false);
  }else{
    S.misses++;S.streak=0;sfx.miss();shake();fx('whole',px,py,'',3000);
    let msg='Miss';
    if(S.mode==='takeout'){S.required++;msg='+1 target'}
    if(S.mode==='agility'){S.timeLeft-=DIFF[S.diff].pen*1000;msg='−'+DIFF[S.diff].pen+'s'}
    if(S.mode==='endless'){S.lives--;msg='−1 life'}
    fx('pop bad',px,py-18,msg,850);
    if(S.mode==='endless'&&S.lives<=0)return end(false);
  }
  hud();save();
});
arena.addEventListener('pointermove',e=>{const b=arena.getBoundingClientRect();xh.style.transform=`translate(${e.clientX-b.left}px,${e.clientY-b.top}px)`;if(e.pointerType==='mouse')xh.classList.add('on')});
arena.addEventListener('pointerleave',()=>xh.classList.remove('on'));
arena.addEventListener('contextmenu',e=>{if(S&&S.phase==='playing')e.preventDefault()});

/* ---------- session flow ---------- */
function newSession(){
  const d=DIFF[prefs.diff];
  S={mode:prefs.mode,diff:prefs.diff,user:me(),input:lastPtr,phase:'countdown',cd:3000,beep:4,elapsed:0,timeLeft:d.time*1000,required:d.count,lives:3,
     hits:0,misses:0,escaped:0,noshoot:0,score:0,bulls:0,streak:0,bestStreak:0,ringSum:0,precSum:0,rtSum:0,rtBest:null,
     life:prefs.mode==='takeout'?0:d.life[prefs.mode]*1000,target:null,decoy:null};
  tgt.hidden=true;dec.hidden=true;show('ovCount');lock();hud();save();
}
function show(id){
  for(const o of['ovIdle','ovCount','ovPause','ovOver'])$('#'+o).hidden=o!==id;
  $('#demo').style.display=(id==='ovIdle'||id==='ovOver')?'block':'none';
  $('#hud').hidden=!S||id==='ovIdle'||id==='ovOver';
  arena.classList.toggle('live',!!S&&S.phase==='playing');
}
function lock(){const busy=!!S&&S.phase!=='over';$('#setup').disabled=busy;$('#lockMsg').hidden=!busy}
function summary(){
  const acc=S.hits+S.misses?Math.round(S.hits/(S.hits+S.misses)*100)+'%':'–';
  return `${MODES[S.mode].name} · ${DIFF[S.diff].name} · ${S.hits} hits, ${S.misses} misses, ${acc} accuracy, ${(S.elapsed/1000).toFixed(1)}s on the clock.`;
}
/* auto = paused because the tab was hidden (which also happens during a refresh). On reload an
   auto-pause is undone, so the game carries on in the phase it was in. */
function pause(auto){
  if(!S||(S.phase!=='playing'&&S.phase!=='countdown'))return;
  S.auto=auto?S.phase:null;S.phase='paused';showPause();save();
}
function showPause(){$('#pTitle').textContent=S.auto?'Paused while you were away':'Paused';$('#pSum').textContent=summary();show('ovPause')}
function resume(){if(!S||S.phase!=='paused')return;if(view!=='play')go('play');S.auto=null;S.phase='countdown';S.cd=3000;S.beep=4;show('ovCount');save()}
function restore(saved){
  S=saved;S.input=S.input||'mouse';
  if(S.phase==='paused'&&S.auto){S.phase=S.auto;S.auto=null}
  lock();hud();
  if(S.phase==='over'&&S.result){$('#overCard').innerHTML=resultHTML(S.result.rec,S.result.pb,S.result.extra);show('ovOver');return}
  if(S.target){tgt.hidden=false;place()}
  if(S.phase==='paused'){showPause();return}
  if(S.phase==='countdown'){S.beep=Math.ceil(S.cd/1000)+1;show('ovCount');return}
  if(S.phase==='playing'){show('none');$('#hud').hidden=false;arena.classList.add('live');if(!S.target)spawn()}
}
function record(forfeit){
  const n=S.hits+S.misses;
  return{id:uuid(),pid,date:Date.now(),user:S.user,mode:S.mode,diff:S.diff,input:S.input,forfeit,hits:S.hits,misses:S.misses,escaped:S.escaped,noshoot:S.noshoot||0,
    acc:n?S.hits/n:0,prec:S.hits?S.precSum/S.hits:0,time:Math.round(S.elapsed),avg:S.hits?Math.round(S.elapsed/S.hits):0,
    rt:S.hits?Math.round(S.rtSum/S.hits):0,fast:S.rtBest==null?0:Math.round(S.rtBest),score:S.score,bulls:S.bulls,streak:S.bestStreak,required:S.required};
}
function end(forfeit){
  if(!S||S.phase==='over')return;
  const rec=record(forfeit);
  const prior=bestOf(mine().filter(h=>!h.forfeit&&h.mode===rec.mode&&h.diff===rec.diff),rec.mode);
  const pb=!forfeit&&rec.hits>0&&better(rec,prior,rec.mode);
  const before=earnedSet(),xp0=xpOf(mine());
  const champ=champOf(rec.mode,rec.diff);
  hist.push(rec);if(hist.length>300)hist=hist.slice(-300);store.set('aim.history',hist);
  const after=earnedSet(),xp1=xpOf(mine());
  const fresh=[...after].filter(id=>!before.has(id));stampBadges(fresh);
  const extra={badges:fresh,xp:rec.score,lvl0:levelOf(xp0),lvl1:levelOf(xp1),
    champ:!forfeit&&rec.hits>0&&(!champ||better(rec,champ,rec.mode))};
  S.phase='over';S.target=null;S.decoy=null;S.result={rec,pb,extra};tgt.hidden=true;dec.hidden=true;save();
  cloud.queue(rec);
  forfeit?sfx.lose():(extra.champ||fresh.length||extra.lvl1>extra.lvl0?sfx.fanfare():sfx.over());
  $('#overCard').innerHTML=resultHTML(rec,pb,extra);show('ovOver');lock();renderRecords();renderAwards();
}
function resultHTML(r,pb,x){
  x=x||{badges:[]};
  const s=v=>(v/1000).toFixed(2)+'s',pct=v=>Math.round(v*100)+'%';
  let head,sub;
  if(r.forfeit){head='Forfeited';sub=`${r.hits} hits before you stood down.`}
  else if(r.mode==='takeout'){head=s(r.time);sub=`${r.hits} targets cleared · ${s(r.avg)} average per target`}
  else if(r.mode==='agility'){head=r.hits+' targets';sub=`in ${DIFF[r.diff].time}s · ${r.hits?s(r.avg):'–'} average per target`}
  else{head=r.hits+' targets';sub=`survived ${(r.time/1000).toFixed(1)}s`}
  const st=[['Hits',r.hits],['Misses',r.misses],...(r.noshoot?[['No-shoot hits',r.noshoot]]:[]),...(r.mode!=='takeout'?[['Escaped',r.escaped]]:[]),['Accuracy',pct(r.acc)],['Precision',r.hits?pct(r.prec):'–'],
    ['Avg reaction',r.hits?s(r.rt):'–'],['Fastest',r.hits?s(r.fast):'–'],['Bullseyes',r.bulls],['Best streak',r.streak],['Score',r.score.toLocaleString()]];
  const L=x.lvl1?LEVELS(x.lvl1):null;
  const unl=[
    x.champ?`<div class="unl champ">${medalSVG(r.mode,r.diff,46)}<div><b>New ${DIFF[r.diff].metal} champion of ${MODES[r.mode].name} · ${DIFF[r.diff].name}!</b><span>Your name now sits in the Hall of Champions${cloud.enabled?' (once this result uploads)':''}.</span></div></div>`:'',
    x.lvl1>x.lvl0?`<div class="unl"><span class="lvchip big">${x.lvl1}</span><div><b>Level up! Level ${x.lvl1} · ${L.title}</b><span>+${x.xp.toLocaleString()} XP from this session.</span></div></div>`:'',
    ...(x.badges||[]).map(id=>{const B=BADGES.find(b=>b.id===id);return B?`<div class="unl">${badgeSVG(B,false,40)}<div><b>Badge unlocked: ${B.name}</b><span>${B.desc}</span></div></div>`:''})
  ].join('');
  return `<p style="margin:0">${MODES[r.mode].name} · ${DIFF[r.diff].name} · ${esc(r.user)} ${devIcon(r.input)}</p><div class="big">${head}</div><p>${sub}</p>${pb?'<span class="badge">New personal best</span>':''}
  ${unl?`<div class="unls">${unl}</div>`:''}
  <div class="sg">${st.map(v=>`<div><span>${v[0]}</span><b>${v[1]}</b></div>`).join('')}</div>
  <div class="row"><button class="btn" data-act="start">Play again</button><button class="btn ghost" data-act="change">Change setup</button><a class="btn ghost" href="#awards">Awards</a><a class="btn ghost" href="#stats">Stats</a></div>`;
}
function save(){if(S)store.set('aim.session',S);else store.del('aim.session')}

/* ---------- HUD ---------- */
function hud(){
  if(!S)return;const n=S.hits+S.misses;
  $('#hMode').innerHTML=esc(MODES[S.mode].name+' · '+DIFF[S.diff].name)+' '+devIcon(S.input);
  $('#hAcc').textContent=n?Math.round(S.hits/n*100)+'%':'–';$('#hScore').textContent=S.score.toLocaleString();
  const m=$('#hMain');m.classList.remove('warn');
  if(S.mode==='takeout'){m.textContent=(S.elapsed/1000).toFixed(2);$('#hSub').textContent='seconds';$('#hA').innerHTML=`Left<b>${S.required-S.hits}</b>`}
  if(S.mode==='agility'){m.textContent=Math.max(0,S.timeLeft/1000).toFixed(1);m.classList.toggle('warn',S.timeLeft<5000);$('#hSub').textContent='seconds left';$('#hA').innerHTML=`Hits<b>${S.hits}</b>`}
  if(S.mode==='endless'){m.textContent=S.hits;$('#hSub').textContent=(S.elapsed/1000).toFixed(1)+'s survived';$('#hA').innerHTML=`Streak<b>${S.streak}</b>`}
  $('#hLives').innerHTML=S.mode==='endless'?[0,1,2].map(i=>`<i class="${i<S.lives?'':'off'}"></i>`).join(''):'';
}

/* ---------- main loop ---------- */
function loop(now){
  const dt=Math.min(50,now-last);last=now;
  if(S){
    if(S.phase==='countdown'){
      S.cd-=dt;const k=Math.ceil(S.cd/1000);
      if(k<S.beep&&k>0){S.beep=k;sfx.beep(false);const c=$('#cdn');c.className='cdn';void c.offsetWidth;c.textContent=k}
      if(S.cd<=0){
        S.phase='playing';sfx.beep(true);const c=$('#cdn');c.className='cdn go';void c.offsetWidth;c.textContent='Go';
        setTimeout(()=>{if(S&&S.phase==='playing')$('#ovCount').hidden=true},420);
        arena.classList.add('live');$('#hud').hidden=false;
        if(S.target){tgt.hidden=false;place()}else spawn();
        save();
      }
    }else if(S.phase==='playing'){
      S.elapsed+=dt;
      if(S.mode==='agility'){S.timeLeft-=dt;if(S.timeLeft<=0){S.timeLeft=0;hud();end(false)}}
      if(S.phase==='playing'){
        move(S.target,dt);move(S.decoy,dt);
        if(S.life&&S.target&&S.elapsed-S.target.born>S.life){
          const x=S.target.fx*arena.clientWidth,y=S.target.fy*arena.clientHeight;S.escaped++;S.streak=0;ghost(tgt,S.target,rad(),null);
          if(S.decoy){ghost(dec,S.decoy,baseRad(),null);S.decoy=null}
          if(S.mode==='endless'){S.lives--;sfx.miss();fx('pop bad',x,y,'Escaped −1 life',850);if(S.lives<=0){S.target=null;end(false)}}
          else fx('pop bad',x,y,'Escaped',700);
          if(S.phase==='playing')spawn();
        }
        place();hud();
      }
    }
    if(now-saveT>250&&S.phase!=='over'){saveT=now;save()}
  }
  requestAnimationFrame(loop);
}

/* ---------- records ---------- */
function better(a,b,mode){if(!b)return true;if(mode==='takeout')return a.time<b.time||(a.time===b.time&&a.score>b.score);return a.hits>b.hits||(a.hits===b.hits&&a.score>b.score)}
function bestOf(list,mode){let b=null;for(const r of list)if(r.hits>0&&!r.forfeit&&better(r,b,mode))b=r;return b}
/* one entry per player: keep each player's best run only */
function bestPerPlayer(list,mode){const m=new Map();for(const r of list){const k=r.pid||('name:'+r.user);if(r.hits>0&&!r.forfeit&&better(r,m.get(k),mode))m.set(k,r)}return[...m.values()].sort((a,b)=>better(a,b,mode)?-1:1)}
const metric=r=>r.forfeit?'Forfeit':r.mode==='takeout'?(r.time/1000).toFixed(2)+'s':r.hits+' hits';
const when=t=>new Date(t).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const mine=()=>hist.filter(h=>h.pid===pid||(!h.pid&&claim&&h.user===claim.name));
const myBest=()=>bestOf(mine().filter(h=>h.mode===prefs.mode&&h.diff===prefs.diff),prefs.mode);
function champOf(mode,diff){
  if(cloud.enabled)return(cloud.cache.champs||[]).find(c=>c.mode===mode&&c.diff===diff)||null;
  return bestOf(hist.filter(h=>h.mode===mode&&h.diff===diff),mode);
}
const isChamp=r=>{const c=champOf(r.mode,r.diff);return!!c&&(c.pid===r.pid||(!c.pid&&c.user===r.user))};
const miniMedal=(diff,mode)=>`<span class="mini-medal ${diff}" title="${DIFF[diff].metal} champion · ${MODES[mode].name} ${DIFF[diff].name}" aria-label="${DIFF[diff].metal} champion"></span>`;
function renderBars(){
  const b=myBest(),xp=xpOf(mine()),lv=levelOf(xp);
  $('#pbarWho').innerHTML=`<span>Shooter <b>${esc(me()||'not claimed')}</b>${me()?` <span class="lvchip" title="Level ${lv} · ${LEVELS(lv).title}">${lv}</span>`:''}</span><span>Mode <b>${MODES[prefs.mode].name}</b></span><span>Difficulty <b>${DIFF[prefs.diff].name}</b></span><span>Your best here <b>${b?metric(b):'none yet'}</b></span>`;
  $('#specBest').textContent=b?`Your best for this setup: ${metric(b)}`:'No personal best for this setup yet.';
}
function sessTable(list,mark){
  return `<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Shooter</th><th>Mode</th><th>Difficulty</th><th class="n">Result</th><th class="n">Hits</th><th class="n">Misses</th><th class="n">Accuracy</th><th class="n">Precision</th><th class="n">Avg / target</th><th class="n">Score</th></tr></thead><tbody>${
    list.map(r=>`<tr class="${mark&&r.pid===pid?'me':''}"><td>${when(r.date)}</td><td>${esc(r.user)} ${devIcon(r.input)}</td><td>${MODES[r.mode]?MODES[r.mode].name:''}</td><td>${DIFF[r.diff]?DIFF[r.diff].name:''}</td><td class="n">${metric(r)}</td><td class="n">${r.hits}</td><td class="n">${r.misses}</td><td class="n">${Math.round(r.acc*100)}%</td><td class="n">${r.hits?Math.round(r.prec*100)+'%':'–'}</td><td class="n">${r.avg?(r.avg/1000).toFixed(2)+'s':'–'}</td><td class="n">${Number(r.score).toLocaleString()}</td></tr>`).join('')}</tbody></table></div>`;
}
function renderRecords(){
  const u=me(),my=mine(),on=cloud.enabled;
  renderBars();
  $('#statsLead').textContent=on?'Leaderboard and top shooters include every player, wherever they play. Each player appears once, with their best run.':'Online scores are not connected, so these records come from this device only.';
  $('#pbNote').textContent=u?`Best result per mode and difficulty for ${u}.`:'Claim a shooter name to track your bests.';
  $('#pbs').innerHTML=`<table><thead><tr><th>Mode</th>${Object.values(DIFF).map(d=>`<th class="n">${d.name}</th>`).join('')}</tr></thead><tbody>${
    Object.entries(MODES).map(([mk,m])=>`<tr><td>${m.name}</td>${Object.keys(DIFF).map(dk=>{const b=bestOf(my.filter(h=>h.mode===mk&&h.diff===dk),mk);return`<td class="n">${b?metric(b):'–'}</td>`}).join('')}</tr>`).join('')}</tbody></table>`;
  $('#lbMode').innerHTML=Object.entries(MODES).map(([k,m])=>`<option value="${k}" ${k===lbMode?'selected':''}>${m.name}</option>`).join('');
  $('#lbDiff').innerHTML=Object.entries(DIFF).map(([k,d])=>`<option value="${k}" ${k===lbDiff?'selected':''}>${d.name}</option>`).join('');
  // online best-per-player board, merged with my own local best (so a result waiting to upload still shows)
  const localMine=my.filter(h=>h.mode===lbMode&&h.diff===lbDiff).map(h=>({...h,pid}));
  const src=on?[...(cloud.cache.boards[lbMode+'.'+lbDiff]||[]),...localMine]:hist.filter(h=>h.mode===lbMode&&h.diff===lbDiff);
  const pool=bestPerPlayer(src,lbMode).slice(0,10);
  $('#lbNote').textContent=on?'Top 10 players. Each player shows once, with their best run.':'Top 10 players on this device, best run each.';
  $('#lb').innerHTML=pool.length
    ?`<table><thead><tr><th>#</th><th>Shooter</th><th class="n">Result</th><th class="n">Acc</th></tr></thead><tbody>${pool.map((r,i)=>`<tr class="${r.pid===pid?'me':''}"><td>${i+1}</td><td>${i===0&&isChamp(r)?miniMedal(lbDiff,lbMode):''}${esc(r.user)} ${devIcon(r.input)}${r.pid===pid?'<span class="who-tag">you</span>':''}</td><td class="n">${metric(r)}</td><td class="n">${Math.round(r.acc*100)}%</td></tr>`).join('')}</tbody></table>`
    :'<div class="empty">No runs yet for this setup. Be the first on the board.</div>';
  const top=on?cloud.cache.top||[]:[];
  $('#topNote').textContent=on?'Players ranked by total targets hit, with their level.':'Connect online scores to rank every player.';
  $('#top').innerHTML=top.length
    ?`<table><thead><tr><th>#</th><th>Shooter</th><th class="n">Level</th><th class="n">Hits</th><th class="n">Acc</th></tr></thead><tbody>${top.map((p,i)=>{const lv=levelOf(+p.xp||0);const medals=(cloud.cache.champs||[]).filter(c=>c.pid===p.player_id);return`<tr class="${p.player_id===pid?'me':''}"><td>${i+1}</td><td>${esc(p.username)}${medals.map(c=>miniMedal(c.diff,c.mode)).join('')}${p.player_id===pid?'<span class="who-tag">you</span>':''}</td><td class="n"><span class="lvchip" title="${LEVELS(lv).title}">${lv}</span></td><td class="n">${Number(p.hits).toLocaleString()}</td><td class="n">${p.shots>0?Math.round(p.hits/p.shots*100)+'%':'–'}</td></tr>`}).join('')}</tbody></table>`
    :`<div class="empty">${on?'No players yet.':'Not available while online scores are off.'}</div>`;
  const H=my.reduce((a,h)=>(a.hits+=h.hits,a.shots+=h.hits+h.misses,a.bulls+=h.bulls,a.time+=h.time,a),{hits:0,shots:0,bulls:0,time:0});
  $('#tot').innerHTML=[['Sessions',my.length],['Targets hit',H.hits.toLocaleString()],['Accuracy',H.shots?Math.round(H.hits/H.shots*100)+'%':'–'],['Bullseyes',H.bulls],['Shots fired',H.shots.toLocaleString()],['Time on range',Math.round(H.time/60000)+' min']]
    .map(x=>`<div><span>${x[0]}</span><b>${x[1]}</b></div>`).join('');
  const feed=on?cloud.cache.feed||[]:[];
  $('#feedNote').textContent=on?'The 30 latest sessions from all players. Rows in gold are yours.':'Connect online scores to see everyone\'s sessions here.';
  $('#feed').innerHTML=feed.length?sessTable(feed,true):`<div class="empty">${on?'No sessions posted yet.':'Online scores are off.'}</div>`;
  const rec=my.slice(-30).reverse();
  $('#hist').innerHTML=rec.length?sessTable(rec,false):'<div class="empty">No sessions yet. Your results will appear here after your first run.</div>';
}
$('#lbMode').addEventListener('change',e=>{lbMode=prefs.lbMode=e.target.value;savePrefs();renderRecords();cloud.pull()});
$('#lbDiff').addEventListener('change',e=>{lbDiff=prefs.lbDiff=e.target.value;savePrefs();renderRecords();cloud.pull()});

/* ---------- levels ----------
   XP = total points scored. Level L needs 250 × L × (L − 1) XP: 500 for level 2, 1,500 for 3, 3,000 for 4 … */
const xpOf=list=>list.reduce((a,h)=>a+(+h.score||0),0);
const levelOf=xp=>Math.max(1,Math.floor((1+Math.sqrt(1+4*xp/250))/2));
const xpFor=L=>250*L*(L-1);
const TITLES=[[1,'Recruit'],[3,'Cadet'],[5,'Marksman'],[8,'Sharpshooter'],[11,'Expert'],[15,'Elite'],[20,'Legend']];
const LEVELS=L=>{let t=TITLES[0][1];for(const[l,n]of TITLES)if(L>=l)t=n;return{title:t}};

/* ---------- badges ----------
   Each badge has a tier (bronze, silver, gold), an icon and a progress counter. Badges are worked out
   from the player's own history, so they follow the player to any device where they restore their name. */
const GLYPH={
  target:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1.2" class="fill"/>',
  flame:'<path d="M12 3c.6 3.4 5 5.4 5 10a5 5 0 0 1-10 0c0-2.6 1.6-3.8 2.4-6 .9 1.4 1.6 2.3 2.6 3 .4-2.4.3-4.6 0-7z"/>',
  bolt:'<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>',
  shield:'<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  cross:'<circle cx="12" cy="12" r="6.5"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  clock:'<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M10 2.5h4"/>',
  inf:'<path d="M7 9a3 3 0 1 0 0 6c2.5 0 7.5-6 10-6a3 3 0 1 1 0 6c-2.5 0-7.5-6-10-6z"/>',
  star:'<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  stack:'<rect x="4" y="4.5" width="16" height="4" rx="1"/><rect x="4" y="10.5" width="16" height="4" rx="1"/><rect x="4" y="16.5" width="16" height="3.5" rx="1"/>',
  trophy:'<path d="M8 4h8v4a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 12v4M9 20h6M10 16h4"/>',
  compass:'<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  skull:'<path d="M12 3a7 7 0 0 0-7 7c0 2.4 1.2 4 2.5 5v3h9v-3c1.3-1 2.5-2.6 2.5-5a7 7 0 0 0-7-7z"/><circle cx="9.5" cy="10.5" r="1.5" class="fill"/><circle cx="14.5" cy="10.5" r="1.5" class="fill"/><path d="M10 18v2M14 18v2"/>'
};
const done=c=>c.done,maxOf=(c,f)=>c.done.reduce((a,r)=>Math.max(a,f(r)||0),0),sumOf=(c,f)=>c.all.reduce((a,r)=>a+(f(r)||0),0),countOf=(c,f)=>c.done.filter(f).length;
const BADGES=[
  {id:'first',name:'First Shot',desc:'Finish your first session.',tier:'bronze',glyph:'target',goal:1,cur:c=>done(c).length},
  {id:'bull',name:'Bullseye',desc:'Hit the centre ring.',tier:'bronze',glyph:'cross',goal:1,cur:c=>sumOf(c,r=>r.bulls)},
  {id:'allround',name:'All-Rounder',desc:'Finish a session in every mode.',tier:'bronze',glyph:'compass',goal:3,cur:c=>new Set(done(c).map(r=>r.mode)).size},
  {id:'streak10',name:'Hot Streak',desc:'Hit 10 targets in a row.',tier:'bronze',glyph:'flame',goal:10,cur:c=>maxOf(c,r=>r.streak)},
  {id:'cent',name:'Centurion',desc:'Hit 100 targets in total.',tier:'bronze',glyph:'stack',goal:100,cur:c=>sumOf(c,r=>r.hits)},
  {id:'regular',name:'Regular',desc:'Finish 10 sessions.',tier:'bronze',glyph:'stack',goal:10,cur:c=>done(c).length},
  {id:'agile30',name:'Agile',desc:'Hit 30 targets in one Agility session.',tier:'bronze',glyph:'clock',goal:30,cur:c=>maxOf(c,r=>r.mode==='agility'?r.hits:0)},
  {id:'bull5',name:'Bull Run',desc:'Hit 5 bullseyes in one session.',tier:'silver',glyph:'cross',goal:5,cur:c=>maxOf(c,r=>r.bulls)},
  {id:'streak25',name:'On Fire',desc:'Hit 25 targets in a row.',tier:'silver',glyph:'flame',goal:25,cur:c=>maxOf(c,r=>r.streak)},
  {id:'flawless',name:'Flawless',desc:'Finish a session of 20+ hits without a single miss.',tier:'silver',glyph:'shield',goal:1,cur:c=>countOf(c,r=>r.hits>=20&&r.misses===0)},
  {id:'quick',name:'Quick Draw',desc:'Hit a target within 0.35 s of it appearing.',tier:'silver',glyph:'bolt',goal:1,cur:c=>countOf(c,r=>r.hits>0&&r.fast>0&&r.fast<350)},
  {id:'survivor',name:'Survivor',desc:'Hit 25 targets in one Endless session.',tier:'silver',glyph:'inf',goal:25,cur:c=>maxOf(c,r=>r.mode==='endless'?r.hits:0)},
  {id:'score1k',name:'High Scorer',desc:'Score 1,000 points in one session.',tier:'silver',glyph:'star',goal:1000,cur:c=>maxOf(c,r=>r.score)},
  {id:'k1',name:'Thousand Club',desc:'Hit 1,000 targets in total.',tier:'silver',glyph:'stack',goal:1000,cur:c=>sumOf(c,r=>r.hits)},
  {id:'veteran',name:'Veteran',desc:'Finish 50 sessions.',tier:'silver',glyph:'trophy',goal:50,cur:c=>done(c).length},
  {id:'bull15',name:'Dead Centre',desc:'Hit 15 bullseyes in one session.',tier:'gold',glyph:'cross',goal:15,cur:c=>maxOf(c,r=>r.bulls)},
  {id:'streak50',name:'Unstoppable',desc:'Hit 50 targets in a row.',tier:'gold',glyph:'flame',goal:50,cur:c=>maxOf(c,r=>r.streak)},
  {id:'sharp',name:'Sharpshooter',desc:'Average 80%+ precision over a session of 20+ hits.',tier:'gold',glyph:'target',goal:1,cur:c=>countOf(c,r=>r.hits>=20&&r.prec>=.8)},
  {id:'speed',name:'Speed Demon',desc:'Average 0.6 s or less per target in Take-Out on Normal or Hard.',tier:'gold',glyph:'bolt',goal:1,cur:c=>countOf(c,r=>r.mode==='takeout'&&r.diff!=='easy'&&r.hits>=20&&r.avg<=600)},
  {id:'agile50',name:'Lightning Reflexes',desc:'Hit 50 targets in one Agility session.',tier:'gold',glyph:'clock',goal:50,cur:c=>maxOf(c,r=>r.mode==='agility'?r.hits:0)},
  {id:'ironwill',name:'Iron Will',desc:'Hit 75 targets in one Endless session.',tier:'gold',glyph:'inf',goal:75,cur:c=>maxOf(c,r=>r.mode==='endless'?r.hits:0)},
  {id:'hardcore',name:'Hardcore',desc:'Finish a Hard session in every mode.',tier:'gold',glyph:'skull',goal:3,cur:c=>new Set(done(c).filter(r=>r.diff==='hard').map(r=>r.mode)).size},
  {id:'k5',name:'Range Master',desc:'Hit 5,000 targets in total.',tier:'gold',glyph:'trophy',goal:5000,cur:c=>sumOf(c,r=>r.hits)}
];
const ctxOf=()=>{const all=mine();return{all,done:all.filter(r=>!r.forfeit)}};
const earnedSet=()=>{const c=ctxOf();return new Set(BADGES.filter(b=>b.cur(c)>=b.goal).map(b=>b.id))};
function stampBadges(ids){const d=store.get('aim.badgeDates',{});for(const id of ids)if(!d[id])d[id]=Date.now();store.set('aim.badgeDates',d)}
const TIER={bronze:['#f0b07a','#b06a33','#5e3416'],silver:['#f7f8fa','#a9b0b8','#59606a'],gold:['#ffe594','#dba21c','#7a5100']};
let gid=0;
function badgeSVG(b,locked,size){
  const id='bg'+(++gid),t=TIER[b.tier];
  return `<svg class="bsvg${locked?' locked':''}" width="${size}" height="${size*72/64}" viewBox="0 0 64 72" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t[0]}"/><stop offset=".55" stop-color="${t[1]}"/><stop offset="1" stop-color="${t[2]}"/></linearGradient></defs>
    <polygon points="32,3 59,18.5 59,53.5 32,69 5,53.5 5,18.5" fill="url(#${id})" stroke="${t[2]}" stroke-width="2"/>
    <polygon points="32,10 53,22 53,50 32,62 11,50 11,22" fill="none" stroke="${t[0]}" stroke-opacity=".7" stroke-width="1.5"/>
    <g transform="translate(18 22) scale(1.17)" fill="none" stroke="${t[2]}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="glyph">${GLYPH[b.glyph]}</g>
    ${locked?'<g transform="translate(40 46)"><circle r="10" fill="#2a211b" stroke="#a99785" stroke-width="1.5"/><rect x="-4.5" y="-1.5" width="9" height="7" rx="1.5" fill="#a99785"/><path d="M-2.8 -1.5v-2.2a2.8 2.8 0 0 1 5.6 0v2.2" fill="none" stroke="#a99785" stroke-width="1.6"/></g>':''}
  </svg>`;
}
/* Champion medals: bronze for Easy, silver for Normal, gold for Hard; the mode's symbol is struck in the middle.
   Hard (gold) adds a laurel wreath, three stars and a moving shine; Normal (silver) a ring of studs. */
const METAL={easy:['#f2b98a','#c07a43','#6e3d18'],normal:['#ffffff','#b8bec6','#5f666f'],hard:['#fff0b0','#e3ab22','#7f5200']};
const RIBBON={easy:['#7a4a2a','#efe3cf'],normal:['#2e3540','#d8dde3'],hard:['#ff6b2c','#f2b84b']};
function medalSVG(mode,diff,size){
  const id='md'+(++gid),m=METAL[diff],rb=RIBBON[diff],hard=diff==='hard',cx=60,cy=96;
  let extra='';
  if(hard){
    for(let s=-1;s<=1;s+=2)for(let i=0;i<7;i++){const a=s<0?110+i*18:70-i*18,rd=a*Math.PI/180,x=cx+47*Math.cos(rd),y=cy+47*Math.sin(rd);
      extra+=`<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="7.5" ry="3.4" transform="rotate(${(a+90).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="${i%2?m[1]:m[0]}" stroke="${m[2]}" stroke-width=".8"/>`}
    extra+=[-16,0,16].map((dx,i)=>`<path transform="translate(${cx+dx-6} ${42-(i===1?6:0)}) scale(.5)" d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="${m[0]}" stroke="${m[2]}" stroke-width="1.5"/>`).join('');
  }
  const studs=diff==='normal'?Array.from({length:16},(_,i)=>{const a=i/16*Math.PI*2;return`<circle cx="${(cx+33*Math.cos(a)).toFixed(1)}" cy="${(cy+33*Math.sin(a)).toFixed(1)}" r="1.8" fill="${m[0]}" stroke="${m[2]}" stroke-width=".6"/>`}).join(''):'';
  return `<svg class="medal ${diff}" width="${size}" height="${size*1.25}" viewBox="0 0 120 150" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${m[0]}"/><stop offset=".5" stop-color="${m[1]}"/><stop offset="1" stop-color="${m[2]}"/></linearGradient>
      <radialGradient id="${id}r" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="${m[0]}"/><stop offset=".7" stop-color="${m[1]}"/><stop offset="1" stop-color="${m[2]}"/></radialGradient>
      ${hard?`<linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="${id}c"><circle cx="${cx}" cy="${cy}" r="40"/></clipPath>`:''}</defs>
    <path d="M30 0h24l14 58-12 6z" fill="${rb[0]}"/><path d="M38 0h6l14 60-5 2z" fill="${rb[1]}"/>
    <path d="M90 0H66L52 58l12 6z" fill="${rb[0]}"/><path d="M82 0h-6L62 60l5 2z" fill="${rb[1]}"/>
    ${extra}
    <circle cx="${cx}" cy="${cy}" r="40" fill="url(#${id})" stroke="${m[2]}" stroke-width="2"/>
    <circle cx="${cx}" cy="${cy}" r="31" fill="url(#${id}r)" stroke="${m[2]}" stroke-width="1.5"/>
    ${studs}
    <g transform="translate(${cx-21} ${cy-21}) scale(1.75)" fill="none" stroke="${m[2]}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="glyph">${GLYPH[MODES[mode].glyph]}</g>
    ${hard?`<g clip-path="url(#${id}c)"><rect class="shine" x="-40" y="50" width="34" height="100" fill="url(#${id}s)" transform="rotate(20 60 96)"/></g>`:''}
  </svg>`;
}
function renderAwards(){
  const my=mine(),xp=xpOf(my),lv=levelOf(xp),L=LEVELS(lv),lo=xpFor(lv),hi=xpFor(lv+1),pc=Math.min(100,Math.round((xp-lo)/(hi-lo)*100));
  const next=TITLES.find(t=>t[0]>lv);
  $('#lvl').innerHTML=me()
    ?`<div class="lvbig">${lv}</div><div class="lvinfo"><b>${esc(me())} · ${L.title}</b><span>${xp.toLocaleString()} XP · ${(hi-xp).toLocaleString()} XP to level ${lv+1}${next?` · ${next[1]} at level ${next[0]}`:''}</span><div class="bar"><i style="width:${pc}%"></i></div></div>`
    :'<p class="empty">Claim a shooter name on the Setup page to start earning XP, levels and badges.</p>';
  // Hall of Champions
  $('#hall').innerHTML=Object.entries(MODES).map(([mk,m])=>`<div class="champ-col panel"><h3>${m.name} champions</h3><p class="note">${mk==='takeout'?'Fastest clear':'Most targets hit'} on each difficulty.</p>
    ${['hard','normal','easy'].map(dk=>{const c=champOf(mk,dk),you=c&&c.pid===pid;return`<div class="champ ${dk}${c?'':' empty-c'}${you?' you':''}">
      ${medalSVG(mk,dk,62)}<div class="cinfo"><span class="ctier">${DIFF[dk].metal} · ${DIFF[dk].name}</span>
      ${c?`<b>${esc(c.user)}${you?'<span class="who-tag">you</span>':''}</b><span>${metric(c)} · ${Math.round(c.acc*100)}% accuracy ${devIcon(c.input)}</span>`:'<b class="muted">Unclaimed</b><span>Be the first to take it.</span>'}</div></div>`}).join('')}</div>`).join('');
  $('#hallNote').textContent=cloud.enabled?'The single best player in each mode and difficulty, across every player online.':'Champions on this device (connect online scores for a global Hall of Champions).';
  // badges
  const c=ctxOf(),dates=store.get('aim.badgeDates',{});let got=0;
  $('#badges').innerHTML=BADGES.map(b=>{const cur=Math.min(b.goal,b.cur(c)),ok=cur>=b.goal;if(ok)got++;
    return `<div class="bcard ${b.tier}${ok?'':' lockedc'}">${badgeSVG(b,!ok,54)}<div><b>${b.name}</b><span>${b.desc}</span>
      ${ok?`<em>Earned${dates[b.id]?' '+new Date(dates[b.id]).toLocaleDateString([],{day:'numeric',month:'short'}):''}</em>`:`<div class="bar sm"><i style="width:${Math.round(cur/b.goal*100)}%"></i></div><em>${cur.toLocaleString()} / ${b.goal.toLocaleString()}</em>`}</div></div>`}).join('');
  $('#badgeCount').textContent=`${got} of ${BADGES.length} earned`;
}

/* ---------- guide page ---------- */
function renderGuide(){
  $('#gModes').innerHTML=Object.values(MODES).map(m=>`<p><b>${m.name}</b>: ${m.blurb}</p>`).join('');
  const ks=Object.keys(DIFF),row=(l,f)=>`<tr><td>${l}</td>${ks.map(k=>`<td class="n">${f(DIFF[k],k)}</td>`).join('')}</tr>`;
  $('#gDiff').innerHTML=`<table><thead><tr><th></th>${ks.map(k=>`<th class="n">${DIFF[k].name}</th>`).join('')}</tr></thead><tbody>
    ${row('Target diameter',d=>d.r*2+' px')}${row('Take-Out targets',d=>d.count)}${row('Agility time',d=>d.time+' s')}
    ${row('Agility miss',d=>'−'+d.pen+' s')}${row('Target lifetime',d=>d.life.agility?d.life.agility+' s':'none')}
    ${row('Movement, mouse',(d,k)=>moveText(TUNE.mouse[k]).toLowerCase())}${row('Movement, touch',(d,k)=>moveText(TUNE.touch[k]).toLowerCase())}
    ${row('Shrinks, touch',(d,k)=>TUNE.touch[k].shrink?'to '+Math.round((1-TUNE.touch[k].shrink)*100)+'%':'no')}
    ${row('No-shoot, mouse',(d,k)=>TUNE.mouse[k].decoy?Math.round(TUNE.mouse[k].decoy*100)+'%':'none')}${row('No-shoot, touch',(d,k)=>TUNE.touch[k].decoy?Math.round(TUNE.touch[k].decoy*100)+'%':'none')}
    ${row('Points ×',d=>d.mult)}${row('Champion medal',d=>d.metal)}</tbody></table>`;
}

/* ---------- actions ---------- */
const act={
  start(){
    if(!claim){go('setup');setTimeout(()=>{nameErr('Claim a shooter name first, then start your session.');const u=$('#user');if(u)u.focus()},60);return}
    audio();go('play');newSession();
  },
  async claim(){
    const u=$('#user'),b=$('#claimBtn');if(!u)return;
    const name=u.value.trim();
    if(!NAME_RE.test(name)){nameErr(name.length<3?'Your name needs at least 3 letters.':'Only letters A–Z are allowed: no numbers, spaces or symbols.');u.focus();return}
    if(!cloud.enabled){setClaim(name);toast(`Name locked: <b>${esc(name)}</b>`);return}
    b.disabled=true;b.textContent='Checking…';nameErr('');
    let res;
    try{res=await cloud.rpc('claim_username',{p_player_id:pid,p_username:name,p_secret:secret})}
    catch(e){res='offline'}
    b.disabled=false;b.textContent='Claim name';
    if(res==='ok'){setClaim(name);toast(`Name claimed and locked: <b>${esc(name)}</b>`)}
    else if(res==='taken'){nameErr(`"${name}" is already taken. Please choose another name. If it's your name from before the update, copy your player ID below and send it to the game's admin.`);u.select()}
    else if(res==='invalid')nameErr('Only letters A–Z are allowed (3 to 16 letters).');
    else if(res==='locked')nameErr('This device already holds a different name. Use "Already have a name?" below to restore it.');
    else nameErr('Could not reach the server to check the name. Check your connection and try again.');
  },
  async restore(){
    const n=($('#rName').value||'').trim(),code=($('#rCode').value||'').replace(/[^0-9a-f]/gi,'').toLowerCase(),e=$('#rErr'),b=$('#restoreBtn');
    if(!NAME_RE.test(n)){e.textContent='Enter your shooter name (letters only).';return}
    if(code.length!==32){e.textContent='Enter the full recovery code: 8 groups of 4 characters.';return}
    b.disabled=true;e.textContent='';
    let res;try{res=await cloud.rpc('restore_player',{p_username:n,p_secret:code})}catch(x){res='offline'}
    b.disabled=false;
    if(res==='offline'){e.textContent='Could not reach the server. Try again.';return}
    if(!res||!res.player_id){e.textContent='That name and recovery code do not match.';return}
    pid=res.player_id;secret=code;store.set('aim.pid',pid);store.set('aim.secret',secret);
    cloud.outbox=cloud.outbox.filter(r=>r.player_id===pid);store.set('aim.outbox',cloud.outbox);
    setClaim(res.username);toast(`Welcome back, <b>${esc(res.username)}</b>! Your history is loading.`);
  },
  showcode(){const t=$('#codeTxt'),b=$('#showBtn');const shown=b.textContent==='Hide';t.textContent=shown?'••••-'.repeat(7)+'••••':codeOf(secret);b.textContent=shown?'Show':'Hide'},
  copycode(){const b=$('#copyBtn');
    (navigator.clipboard?navigator.clipboard.writeText(codeOf(secret)):Promise.reject()).then(()=>{b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1600)})
    .catch(()=>{act.showcode();const r=document.createRange();r.selectNodeContents($('#codeTxt'));const s=getSelection();s.removeAllRanges();s.addRange(r);b.textContent='Press Ctrl+C'})},
  copypid(){const b=$('#pidBtn');
    (navigator.clipboard?navigator.clipboard.writeText(pid):Promise.reject()).then(()=>{b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1600)})
    .catch(()=>{const r=document.createRange();r.selectNodeContents(document.querySelector('.pidline code'));const sel=getSelection();sel.removeAllRanges();sel.addRange(r);b.textContent='Selected: copy it'})},
  pause(){S&&S.phase==='paused'?resume():pause()},
  resume,
  restart(){if(!S)return;prefs.mode=S.mode;prefs.diff=S.diff;savePrefs();renderSetup();go('play');newSession()},
  forfeit(){if(S&&S.phase!=='over')end(true)},
  change(){S=null;save();show('ovIdle');lock();go('setup')},
  sound(){prefs.sound=!prefs.sound;savePrefs();sndBtn();if(prefs.sound)sfx.beep(true)},
  testsnd(){if(!prefs.sound){prefs.sound=true;savePrefs();sndBtn()}sfx.shot();setTimeout(()=>sfx.hit(10),140)},
  sync(){cloud.flush();cloud.pull();cloud.pullMine()},
  theme(){prefs.theme=prefs.theme==='light'?'dark':'light';savePrefs();applyTheme()}
};
document.addEventListener('click',e=>{const a=e.target.closest('[data-act]');if(a&&act[a.dataset.act]){e.preventDefault();act[a.dataset.act]()}});
document.addEventListener('keydown',e=>{
  if(e.target.matches('input,select,textarea')||e.repeat)return;const k=e.key.toLowerCase();
  if(k==='escape'||k==='p'){if(S&&S.phase!=='over'){e.preventDefault();act.pause()}}
  else if(k==='r'){if(S){e.preventDefault();act.restart()}}
  else if(k==='enter'||k===' '){if((!S||S.phase==='over')&&!e.target.closest('button,a,summary')&&(view==='play'||view==='setup')){e.preventDefault();act.start()}}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden){pause(true);save()}else if(cloud.enabled){cloud.flush();cloud.pull()}});
window.addEventListener('pagehide',()=>save());
window.addEventListener('beforeunload',()=>save());
window.addEventListener('online',()=>cloud.flush());
window.addEventListener('resize',()=>place());

/* ---------- start-up ---------- */
applyTheme();sndBtn();renderSetup();renderGuide();renderRecords();renderAwards();
stampBadges([...earnedSet()]);
const saved=store.get('aim.session',null);
if(saved&&MODES[saved.mode]&&DIFF[saved.diff]&&['countdown','playing','paused','over'].includes(saved.phase))restore(saved);
else{S=null;show('ovIdle')}
route();renderNet();
cloud.flush();cloud.pull();cloud.pullMine();
setInterval(()=>{if(!cloud.enabled||document.hidden)return;cloud.flush();if(view==='stats'||view==='history'||view==='awards')cloud.pull();else renderNet()},20000);
requestAnimationFrame(loop);
}