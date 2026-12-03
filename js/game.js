/* Range Day Aim Trainer: game logic, pages, sound and saving. */
{
  const $ = s => document.querySelector(s);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch (e) { return d } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } },
    del(k) { try { localStorage.removeItem(k) } catch (e) { } }
  };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- configuration ---------- */
  const DIFF = {
    easy: { name: 'Easy', r: 46, count: 20, time: 40, pen: .5, life: { agility: 0, endless: 2.6 }, drift: 0, mult: 1 },
    normal: { name: 'Normal', r: 32, count: 30, time: 30, pen: 1, life: { agility: 2.2, endless: 1.9 }, drift: 28, mult: 1.5 },
    hard: { name: 'Hard', r: 21, count: 40, time: 20, pen: 1.5, life: { agility: 1.4, endless: 1.35 }, drift: 75, mult: 2 }
  };
  const MODES = {
    takeout: { name: 'Take-Out', blurb: 'Clear every target as fast as you can. Each miss adds one more target.' },
    agility: { name: 'Agility', blurb: 'Hit as many as you can before the clock runs out. Each miss costs time.' },
    endless: { name: 'Endless', blurb: 'Targets vanish faster and faster. Three misses or escapes and you are out.' }
  };
  const XS = [['cross', 'Cross'], ['dotx', 'Dot'], ['ringx', 'Ring']];
  const XC = [['orange', '#ff6b2c'], ['cream', '#f3e9dc'], ['gold', '#f2b84b'], ['red', '#ef4b4b'], ['ink', '#2a211b']];
  const VIEWS = ['play', 'setup', 'stats', 'history', 'guide'];

  let prefs = Object.assign({ user: '', mode: 'takeout', diff: 'normal', sound: true, vol: 80, xs: 'cross', xc: 'orange', theme: 'dark' }, store.get('aim.prefs', {}));
  if (!MODES[prefs.mode]) prefs.mode = 'takeout';
  if (!DIFF[prefs.diff]) prefs.diff = 'normal';
  if (!XC.some(c => c[0] === prefs.xc)) prefs.xc = 'orange';
  let hist = store.get('aim.history', []); if (!Array.isArray(hist)) hist = [];
  let S = null, last = performance.now(), saveT = 0, clearArm = 0, view = 'play';
  let lbMode = MODES[prefs.lbMode] ? prefs.lbMode : prefs.mode, lbDiff = DIFF[prefs.lbDiff] ? prefs.lbDiff : prefs.diff;

  /* ---------- player identity ---------- */
  const uuid = () => { try { return crypto.randomUUID() } catch (e) { return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16) }) } };
  let pid = store.get('aim.pid', null); if (!pid) { pid = uuid(); store.set('aim.pid', pid) }

  /* ---------- online results (Supabase REST API) ----------
     Finished sessions go into an "outbox" in localStorage first, then upload.
     If the upload fails (offline, server down, page closed) they stay queued and
     are retried on the next load, when the connection returns, and every 30 s.
     Each result has its own id, so a retried upload is never counted twice. */
  const CFG = window.RANGE_CONFIG || {};
  const cloud = {
    url: (CFG.SUPABASE_URL || '').replace(/\/+$/, ''), key: CFG.SUPABASE_ANON_KEY || '',
    get enabled() { return !!(this.url && this.key) },
    state: 'idle',     // idle | ok | error
    cache: store.get('aim.global', { boards: {}, feed: [], top: [], at: 0 }),
    outbox: store.get('aim.outbox', []),
    async req(path, opt = {}) {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 9000);
      try {
        const r = await fetch(this.url + '/rest/v1/' + path, { ...opt, signal: ctl.signal, headers: { apikey: this.key, ...(this.key.startsWith('eyJ') ? { Authorization: 'Bearer ' + this.key } : {}), 'Content-Type': 'application/json', ...(opt.headers || {}) } });
        if (!r.ok && r.status !== 409) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e }
        return r.status === 204 || r.status === 201 || r.status === 409 ? null : r.json();
      } finally { clearTimeout(t) }
    },
    queue(rec) { this.outbox.push(toRow(rec)); store.set('aim.outbox', this.outbox); this.flush() },
    busy: false,
    async flush() {
      if (!this.enabled || this.busy || !this.outbox.length) return; this.busy = true;
      try {
        while (this.outbox.length) {
          try { await this.req('sessions?on_conflict=id', { method: 'POST', headers: { Prefer: 'return=minimal,resolution=ignore-duplicates' }, body: JSON.stringify(this.outbox[0]) }) }
          catch (e) { if (!(e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429)) throw e }   // a result the server rejects as invalid is dropped, not retried forever
          this.outbox.shift(); store.set('aim.outbox', this.outbox);
        }
        this.state = 'ok'; this.pull();
      } catch (e) { this.state = 'error' }
      finally { this.busy = false; renderNet() }
    },
    async pull() {
      if (!this.enabled) return;
      const key = lbMode + '.' + lbDiff, order = lbMode === 'takeout' ? 'time_ms.asc,created_at.asc' : 'hits.desc,score.desc,created_at.asc';
      try {
        const [board, feed, top] = await Promise.all([
          this.req(`sessions?select=*&mode=eq.${lbMode}&diff=eq.${lbDiff}&forfeit=is.false&hits=gt.0&order=${order}&limit=10`),
          this.req('sessions?select=*&order=created_at.desc&limit=30'),
          this.req('players?select=*&order=hits.desc&limit=10')
        ]);
        this.cache.boards[key] = board.map(fromRow); this.cache.feed = feed.map(fromRow); this.cache.top = top; this.cache.at = Date.now();
        store.set('aim.global', this.cache); this.state = 'ok';
      } catch (e) { this.state = 'error' }
      renderNet(); renderRecords();
    }
  };
  function toRow(r) {
    return {
      id: r.id, player_id: pid, username: r.user, mode: r.mode, diff: r.diff, forfeit: !!r.forfeit, hits: r.hits, misses: r.misses, escaped: r.escaped || 0,
      accuracy: +r.acc.toFixed(4), prec: +r.prec.toFixed(4), time_ms: r.time, avg_ms: r.avg, reaction_ms: r.rt, fastest_ms: r.fast, score: r.score, bullseyes: r.bulls, best_streak: r.streak
    }
  }
  function fromRow(w) {
    return {
      id: w.id, pid: w.player_id, user: w.username, mode: w.mode, diff: w.diff, forfeit: w.forfeit, hits: w.hits, misses: w.misses, escaped: w.escaped,
      acc: w.accuracy, prec: w.prec, time: w.time_ms, avg: w.avg_ms, rt: w.reaction_ms, fast: w.fastest_ms, score: w.score, bulls: w.bullseyes, streak: w.best_streak, date: Date.parse(w.created_at)
    }
  }
  const ago = t => { if (!t) return 'never'; const s = Math.round((Date.now() - t) / 1000); return s < 10 ? 'just now' : s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago' };
  function renderNet() {
    let cls, txt;
    if (!cloud.enabled) { cls = 'off'; txt = 'Online scores not connected' }
    else if (cloud.outbox.length) { cls = 'wait'; txt = cloud.outbox.length + ' result' + (cloud.outbox.length > 1 ? 's' : '') + ' waiting to upload' }
    else if (cloud.state === 'error') { cls = 'off'; txt = 'Offline · showing results from ' + ago(cloud.cache.at) }
    else { cls = 'on'; txt = 'Live · updated ' + ago(cloud.cache.at) }
    for (const id of ['#netStats', '#netHist']) { const e = $(id); e.className = 'net ' + cls; e.textContent = txt }
    $('#foot').textContent = cloud.enabled ? 'Range Day · results are shared online with every player.' : 'Range Day · online scores are off, so results are saved on this device only.';
  }
  const arena = $('#arena'), tgt = $('#tgt'), xh = $('#xh'), ltc = $('#lt circle');
  const savePrefs = () => store.set('aim.prefs', prefs);

  /* ---------- sound (synthesised with Web Audio, no files needed) ---------- */
  /* Browsers only allow sound after the player interacts with the page, so the audio engine is
     created and "unlocked" on the very first click, tap or key press anywhere, and resumed on every later one. */
  let ac = null, master = null, unlocked = false;
  const vol = () => Math.max(0, Math.min(1, (prefs.vol == null ? 80 : prefs.vol) / 100));
  function audio() {
    try {
      if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ac = new AC(); master = ac.createGain(); master.gain.value = vol(); master.connect(ac.destination) }
      if (ac.state !== 'running') ac.resume().catch(() => { });
      return ac;
    } catch (e) { return null }
  }
  function unlock() {
    const a = audio(); if (!a || unlocked) return;
    try { const s = a.createBufferSource(); s.buffer = a.createBuffer(1, 1, 22050); s.connect(a.destination); s.start(0); unlocked = true } catch (e) { }
  }
  ['pointerdown', 'touchend', 'keydown'].forEach(ev => document.addEventListener(ev, unlock, { capture: true, passive: true }));
  function tone(f, d, type, g, f2, delay) {
    const a = audio(); if (!a || !prefs.sound) return;
    const t = a.currentTime + (delay || 0), o = a.createOscillator(), v = a.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(v); v.connect(master); o.start(t); o.stop(t + d + .02);
  }
  function noise(d, freq, g) {
    const a = audio(); if (!a || !prefs.sound) return;
    const n = Math.floor(a.sampleRate * d), b = a.createBuffer(1, n, a.sampleRate), c = b.getChannelData(0);
    for (let i = 0; i < n; i++)c[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.5);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), v = a.createGain();
    s.buffer = b; f.type = 'lowpass'; f.frequency.value = freq; v.gain.value = g; s.connect(f); f.connect(v); v.connect(master); s.start();
  }
  const sfx = {
    shot() { noise(.14, 2600, .55); tone(150, .09, 'sine', .5, 45) },
    hit(ring) { const f = 900 + ring * 90; tone(f, .28, 'triangle', .22); tone(f * 1.5, .22, 'sine', .1); if (ring === 10) tone(f * 2, .4, 'sine', .12, 0, .05) },
    miss() { tone(170, .18, 'sine', .35, 60); noise(.1, 500, .3) },
    beep(hi) { tone(hi ? 1320 : 660, hi ? .32 : .14, 'square', .08) },
    over() { [523, 659, 784].forEach((f, i) => tone(f, .35, 'triangle', .15, 0, i * .11)) },
    lose() { tone(300, .5, 'sawtooth', .08, 90) }
  };

  /* ---------- pages (hash routing) ---------- */
  function route() {
    let v = location.hash.slice(1); if (!VIEWS.includes(v)) v = 'play'; view = v;
    for (const k of VIEWS) $('#v-' + k).hidden = k !== v;
    document.querySelectorAll('.nav a').forEach(a => { if (a.getAttribute('href') === '#' + v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current') });
    if (v !== 'play' && S && (S.phase === 'playing' || S.phase === 'countdown')) pause();
    if (v === 'play') place();
    if ((v === 'stats' || v === 'history') && cloud.enabled) cloud.pull();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  const go = v => { if (location.hash !== '#' + v) location.hash = v; else route() };

  /* ---------- theme ---------- */
  function applyTheme() {
    document.documentElement.classList.toggle('light', prefs.theme === 'light');
    const light = prefs.theme === 'light';
    $('#themeBtn').innerHTML = (light
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>')
      + `<span>${light ? 'Dark mode' : 'Light mode'}</span>`;
    $('#themeBtn').setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
  }
  function sndBtn() {
    const b = $('#sndBtn'); b.setAttribute('aria-pressed', prefs.sound);
    b.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/>${prefs.sound ? '<path d="M17 8a5 5 0 0 1 0 8M19.5 5.5a8.5 8.5 0 0 1 0 13"/>' : '<path d="M17 9l5 6M22 9l-5 6"/>'}</svg><span>Sound ${prefs.sound ? 'on' : 'off'}</span>`;
  }

  /* ---------- setup page ---------- */
  function renderSetup() {
    $('#user').value = prefs.user;
    $('#modes').innerHTML = Object.entries(MODES).map(([k, m]) => `<label class="mode"><input type="radio" name="mode" value="${k}" ${k === prefs.mode ? 'checked' : ''}><b>${m.name}</b><span>${m.blurb}</span></label>`).join('');
    $('#diffs').innerHTML = Object.entries(DIFF).map(([k, d]) => `<label><input type="radio" name="diff" value="${k}" ${k === prefs.diff ? 'checked' : ''}>${d.name}</label>`).join('');
    $('#xStyle').innerHTML = XS.map(([k, n]) => `<label class="xo"><input type="radio" name="xs" value="${k}" ${k === prefs.xs ? 'checked' : ''}>${n}</label>`).join('');
    $('#xColor').innerHTML = XC.map(([k, c]) => `<label class="xo" title="${k}"><input type="radio" name="xc" value="${k}" aria-label="${k}" ${k === prefs.xc ? 'checked' : ''}><i class="sw" style="background:${c}"></i></label>`).join('');
    $('#vol').value = vol() * 100; $('#volOut').textContent = Math.round(vol() * 100) + '%';
    applyXh(); renderSpec();
  }
  function applyXh() {
    xh.className = 'xh ' + prefs.xs + (xh.classList.contains('on') ? ' on' : '');
    $('#pvX').className = 'xh ' + prefs.xs;
    document.documentElement.style.setProperty('--xc', (XC.find(c => c[0] === prefs.xc) || XC[0])[1]);
  }
  function specRows(m, d) {
    const rows = [];
    if (m === 'takeout') rows.push(['Targets', d.count], ['Miss penalty', '+1 target']);
    if (m === 'agility') rows.push(['Time limit', d.time + ' s'], ['Miss penalty', '−' + d.pen + ' s'], ['Target lifetime', d.life.agility ? d.life.agility + ' s, then it moves' : 'Stays until hit']);
    if (m === 'endless') rows.push(['Lives', 3], ['Miss or escape', '−1 life'], ['Target lifetime', d.life.endless + ' s, shrinking 3% per hit']);
    rows.push(['Target diameter', d.r * 2 + ' px'], ['Movement', d.drift ? (d.drift > 50 ? 'Fast drift' : 'Slow drift') : 'Static'], ['Points', 'Ring 6–10 × ' + d.mult + ' + streak']);
    return rows;
  }
  function renderSpec() {
    const d = DIFF[prefs.diff], m = prefs.mode;
    $('#spec').innerHTML = specRows(m, d).map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('');
    $('#specTitle').textContent = `${MODES[m].name} · ${d.name}`;
    $('#idleSum').textContent = `${MODES[m].name} · ${d.name}. ${MODES[m].blurb}`;
    $('#pvT').setAttribute('width', d.r * 2); $('#pvT').setAttribute('height', d.r * 2);
    renderBars();
  }
  $('#setup').addEventListener('change', e => {
    const t = e.target;
    if (t.name && t.type === 'radio') {
      prefs[t.name] = t.value; savePrefs();
      if (t.name === 'xs' || t.name === 'xc') applyXh();
      else { lbMode = prefs.lbMode = prefs.mode; lbDiff = prefs.lbDiff = prefs.diff; savePrefs(); renderSpec(); renderRecords(); cloud.pull() }
    }
  });
  $('#vol').addEventListener('input', e => { prefs.vol = +e.target.value; savePrefs(); $('#volOut').textContent = prefs.vol + '%'; if (master) master.gain.value = vol() });
  $('#vol').addEventListener('change', () => sfx.hit(9));
  $('#user').addEventListener('input', e => { prefs.user = e.target.value.trim(); $('#uErr').textContent = ''; savePrefs(); renderRecords() });
  $('#user').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); act.start() } });

  /* ---------- geometry ---------- */
  const scale = () => Math.max(.7, Math.min(1.15, Math.min(arena.clientWidth, arena.clientHeight) / 560));
  function rad() { let r = DIFF[S.diff].r * scale(); if (S.mode === 'endless') r *= Math.max(.75, 1 - S.hits * .004); return r }
  function bounds(r) {
    const W = arena.clientWidth, H = arena.clientHeight, top = window.innerWidth < 600 ? 96 : 78;
    return { x0: r + 14, x1: Math.max(r + 14, W - r - 14), y0: top + r, y1: Math.max(top + r, H * .8 - r), W, H };
  }
  function spawn() {
    const r = rad(), b = bounds(r), p = S.target; let x, y, i = 0;
    do { x = b.x0 + Math.random() * (b.x1 - b.x0); y = b.y0 + Math.random() * (b.y1 - b.y0); i++ }
    while (p && i < 30 && Math.hypot(x - p.fx * b.W, y - p.fy * b.H) < Math.max(r * 3, 130));
    const sp = DIFF[S.diff].drift * scale(), a = Math.random() * Math.PI * 2;
    S.target = { fx: x / b.W, fy: y / b.H, born: S.elapsed, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp };
    tgt.hidden = false; const f = tgt.querySelector('.face'); f.classList.remove('up'); void f.offsetWidth; f.classList.add('up');
    place();
  }
  function place() {
    if (!S || !S.target || !arena.clientWidth) return;
    const r = rad(), W = arena.clientWidth, H = arena.clientHeight, x = S.target.fx * W, y = S.target.fy * H;
    tgt.style.width = tgt.style.height = r * 2 + 'px'; tgt.style.transform = `translate(${x - r}px,${y - r}px)`;
    const L = S.life; $('#lt').style.display = L ? 'block' : 'none';
    if (L) ltc.setAttribute('stroke-dashoffset', Math.min(100, (S.elapsed - S.target.born) / L * 100));
  }
  function drift(dt) {
    const t = S.target; if (!t || (!t.vx && !t.vy)) return; const r = rad(), b = bounds(r);
    let x = t.fx * b.W + t.vx * dt / 1000, y = t.fy * b.H + t.vy * dt / 1000;
    if (x < b.x0 || x > b.x1) { t.vx *= -1; x = Math.max(b.x0, Math.min(b.x1, x)) }
    if (y < b.y0 || y > b.y1) { t.vy *= -1; y = Math.max(b.y0, Math.min(b.y1, y)) }
    t.fx = x / b.W; t.fy = y / b.H;
  }

  /* ---------- effects ---------- */
  function fx(cls, x, y, html, ms) { const e = document.createElement('div'); e.className = cls; e.style.left = x + 'px'; e.style.top = y + 'px'; if (html) e.innerHTML = html; arena.appendChild(e); setTimeout(() => e.remove(), ms); return e }
  function chips(x, y) {
    for (let i = 0; i < 9; i++) {
      const e = fx('chip', x, y, '', 650), a = Math.random() * Math.PI * 2, d = 30 + Math.random() * 50;
      e.style.setProperty('--dx', Math.cos(a) * d + 'px'); e.style.setProperty('--dy', Math.sin(a) * d + 20 + 'px'); e.style.setProperty('--r', (Math.random() * 500 - 250) + 'deg');
    }
  }
  function ghost(px, py) {
    const r = rad(), x = S.target.fx * arena.clientWidth, y = S.target.fy * arena.clientHeight, g = tgt.cloneNode(true);
    g.removeAttribute('id'); g.className = 'gtgt'; g.querySelector('.lt').remove();
    if (px != null) { const h = document.createElement('span'); h.className = 'hole'; h.style.left = (px - x + r) + 'px'; h.style.top = (py - y + r) + 'px'; g.appendChild(h) }
    arena.appendChild(g); requestAnimationFrame(() => g.querySelector('.face').className = 'face down'); setTimeout(() => g.remove(), 420);
  }
  function shake() { arena.classList.remove('shake'); void arena.offsetWidth; arena.classList.add('shake') }

  /* ---------- shooting ---------- */
  arena.addEventListener('pointerdown', e => {
    if (!S || S.phase !== 'playing' || e.button > 0 || e.target.closest('button,.card,a')) return;
    e.preventDefault();
    const b = arena.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top, r = rad();
    const tx = S.target.fx * b.width, ty = S.target.fy * b.height, d = Math.hypot(px - tx, py - ty);
    sfx.shot(); xh.classList.add('kick'); setTimeout(() => xh.classList.remove('kick'), 90);
    if (d <= r) {
      const frac = d / r, ring = 10 - Math.min(4, Math.floor(frac * 5)), rt = S.elapsed - S.target.born;
      S.hits++; S.ringSum += ring; S.precSum += 1 - frac; S.rtSum += rt; S.rtBest = S.rtBest == null ? rt : Math.min(S.rtBest, rt);
      S.streak++; S.bestStreak = Math.max(S.bestStreak, S.streak); if (ring === 10) S.bulls++;
      const pts = Math.round(ring * DIFF[S.diff].mult * (1 + Math.min(S.streak, 20) * .05)); S.score += pts;
      sfx.hit(ring); fx('hm' + (ring === 10 ? ' bull' : ''), px, py, '<i></i><i></i><i></i><i></i>', 300);
      fx('pop', px, py - r * .4, `+${pts}<small>${ring === 10 ? 'Bullseye' : ring + ' ring'} · ${(rt / 1000).toFixed(2)}s</small>`, 850);
      chips(px, py); ghost(px, py);
      if (S.mode === 'endless') S.life = Math.max(550, S.life * .97);
      if (S.mode === 'takeout' && S.hits >= S.required) { S.target = null; tgt.hidden = true; return end(false) }
      spawn();
    } else {
      S.misses++; S.streak = 0; sfx.miss(); shake(); fx('whole', px, py, '', 3000);
      let msg = 'Miss';
      if (S.mode === 'takeout') { S.required++; msg = '+1 target' }
      if (S.mode === 'agility') { S.timeLeft -= DIFF[S.diff].pen * 1000; msg = '−' + DIFF[S.diff].pen + 's' }
      if (S.mode === 'endless') { S.lives--; msg = '−1 life' }
      fx('pop bad', px, py - 18, msg, 850);
      if (S.mode === 'endless' && S.lives <= 0) return end(false);
    }
    hud(); save();
  });
  arena.addEventListener('pointermove', e => { const b = arena.getBoundingClientRect(); xh.style.transform = `translate(${e.clientX - b.left}px,${e.clientY - b.top}px)`; if (e.pointerType === 'mouse') xh.classList.add('on') });
  arena.addEventListener('pointerleave', () => xh.classList.remove('on'));
  arena.addEventListener('contextmenu', e => { if (S && S.phase === 'playing') e.preventDefault() });

  /* ---------- session flow ---------- */
  function newSession() {
    const d = DIFF[prefs.diff];
    S = {
      mode: prefs.mode, diff: prefs.diff, user: prefs.user, phase: 'countdown', cd: 3000, beep: 4, elapsed: 0, timeLeft: d.time * 1000, required: d.count, lives: 3,
      hits: 0, misses: 0, escaped: 0, score: 0, bulls: 0, streak: 0, bestStreak: 0, ringSum: 0, precSum: 0, rtSum: 0, rtBest: null,
      life: prefs.mode === 'takeout' ? 0 : d.life[prefs.mode] * 1000, target: null
    };
    tgt.hidden = true; show('ovCount'); lock(); hud(); save();
  }
  function show(id) {
    for (const o of ['ovIdle', 'ovCount', 'ovPause', 'ovOver']) $('#' + o).hidden = o !== id;
    $('#demo').style.display = (id === 'ovIdle' || id === 'ovOver') ? 'block' : 'none';
    $('#hud').hidden = !S || id === 'ovIdle' || id === 'ovOver';
    arena.classList.toggle('live', !!S && S.phase === 'playing');
  }
  function lock() { const busy = !!S && S.phase !== 'over'; $('#setup').disabled = busy; $('#lockMsg').hidden = !busy }
  function summary() {
    const acc = S.hits + S.misses ? Math.round(S.hits / (S.hits + S.misses) * 100) + '%' : '–';
    return `${MODES[S.mode].name} · ${DIFF[S.diff].name} · ${S.hits} hits, ${S.misses} misses, ${acc} accuracy, ${(S.elapsed / 1000).toFixed(1)}s on the clock.`;
  }
  /* auto = paused because the tab was hidden (which also happens during a refresh).
     On reload an auto-pause is undone, so the game carries on in the phase it was in. */
  function pause(auto) {
    if (!S || (S.phase !== 'playing' && S.phase !== 'countdown')) return;
    S.auto = auto ? S.phase : null; S.phase = 'paused'; showPause(); save();
  }
  function showPause() { $('#pTitle').textContent = S.auto ? 'Paused while you were away' : 'Paused'; $('#pSum').textContent = summary(); show('ovPause') }
  function resume() { if (!S || S.phase !== 'paused') return; if (view !== 'play') go('play'); S.auto = null; S.phase = 'countdown'; S.cd = 3000; S.beep = 4; show('ovCount'); save() }
  function restore(saved) {
    S = saved;
    if (S.phase === 'paused' && S.auto) { S.phase = S.auto; S.auto = null }   // refresh or tab switch: carry on as before
    lock(); hud();
    if (S.phase === 'over' && S.result) { $('#overCard').innerHTML = resultHTML(S.result.rec, S.result.pb); show('ovOver'); return }
    if (S.phase === 'paused') { showPause(); if (S.target) { tgt.hidden = false; place() } return }
    if (S.phase === 'countdown') { S.beep = Math.ceil(S.cd / 1000) + 1; show('ovCount'); if (S.target) { tgt.hidden = false; place() } return }
    if (S.phase === 'playing') { show('none'); $('#hud').hidden = false; arena.classList.add('live'); if (S.target) { tgt.hidden = false; place() } else spawn() }
  }
  function record(forfeit) {
    const n = S.hits + S.misses;
    return {
      id: uuid(), pid, date: Date.now(), user: S.user, mode: S.mode, diff: S.diff, forfeit, hits: S.hits, misses: S.misses, escaped: S.escaped,
      acc: n ? S.hits / n : 0, prec: S.hits ? S.precSum / S.hits : 0, time: Math.round(S.elapsed), avg: S.hits ? Math.round(S.elapsed / S.hits) : 0,
      rt: S.hits ? Math.round(S.rtSum / S.hits) : 0, fast: S.rtBest == null ? 0 : Math.round(S.rtBest), score: S.score, bulls: S.bulls, streak: S.bestStreak, required: S.required
    };
  }
  function end(forfeit) {
    if (!S || S.phase === 'over') return;
    const rec = record(forfeit), prior = bestOf(hist.filter(h => !h.forfeit && h.user === rec.user && h.mode === rec.mode && h.diff === rec.diff), rec.mode);
    const pb = !forfeit && rec.hits > 0 && better(rec, prior, rec.mode);
    S.phase = 'over'; S.target = null; S.result = { rec, pb }; tgt.hidden = true;
    hist.push(rec); if (hist.length > 300) hist = hist.slice(-300);
    store.set('aim.history', hist); save(true);   // keeps the results screen through a refresh
    cloud.queue(rec);                            // post to the shared leaderboard (queued if offline)
    forfeit ? sfx.lose() : sfx.over();
    $('#overCard').innerHTML = resultHTML(rec, pb); show('ovOver'); lock(); renderRecords();
  }
  function resultHTML(r, pb) {
    const s = v => (v / 1000).toFixed(2) + 's', pct = v => Math.round(v * 100) + '%';
    let head, sub;
    if (r.forfeit) { head = 'Forfeited'; sub = `${r.hits} hits before you stood down.` }
    else if (r.mode === 'takeout') { head = s(r.time); sub = `${r.hits} targets cleared · ${s(r.avg)} average per target` }
    else if (r.mode === 'agility') { head = r.hits + ' targets'; sub = `in ${DIFF[r.diff].time}s · ${r.hits ? s(r.avg) : '–'} average per target` }
    else { head = r.hits + ' targets'; sub = `survived ${(r.time / 1000).toFixed(1)}s` }
    const st = [['Hits', r.hits], ['Misses', r.misses], ...(r.mode !== 'takeout' ? [['Escaped', r.escaped]] : []), ['Accuracy', pct(r.acc)], ['Precision', r.hits ? pct(r.prec) : '–'],
    ['Avg reaction', r.hits ? s(r.rt) : '–'], ['Fastest', r.hits ? s(r.fast) : '–'], ['Bullseyes', r.bulls], ['Best streak', r.streak], ['Score', r.score.toLocaleString()]];
    return `<p style="margin:0">${MODES[r.mode].name} · ${DIFF[r.diff].name} · ${esc(r.user)}</p><div class="big">${head}</div><p>${sub}</p>${pb ? '<span class="badge">New personal best</span>' : ''}
  <div class="sg">${st.map(x => `<div><span>${x[0]}</span><b>${x[1]}</b></div>`).join('')}</div>
  <div class="row"><button class="btn" data-act="start">Play again</button><button class="btn ghost" data-act="change">Change setup</button><a class="btn ghost" href="#stats">See stats</a></div>`;
  }
  /* The whole session object (timers, target position, counters, phase, results) is written to
     localStorage on every shot, every phase change, every 250 ms while playing, and as the page unloads.
     On load it is put back exactly as it was, so a refresh does not change the game. */
  function save() { if (S) store.set('aim.session', S); else store.del('aim.session') }

  /* ---------- HUD ---------- */
  function hud() {
    if (!S) return; const n = S.hits + S.misses;
    $('#hMode').textContent = MODES[S.mode].name + ' · ' + DIFF[S.diff].name;
    $('#hAcc').textContent = n ? Math.round(S.hits / n * 100) + '%' : '–'; $('#hScore').textContent = S.score.toLocaleString();
    const m = $('#hMain'); m.classList.remove('warn');
    if (S.mode === 'takeout') { m.textContent = (S.elapsed / 1000).toFixed(2); $('#hSub').textContent = 'seconds'; $('#hA').innerHTML = `Left<b>${S.required - S.hits}</b>` }
    if (S.mode === 'agility') { m.textContent = Math.max(0, S.timeLeft / 1000).toFixed(1); m.classList.toggle('warn', S.timeLeft < 5000); $('#hSub').textContent = 'seconds left'; $('#hA').innerHTML = `Hits<b>${S.hits}</b>` }
    if (S.mode === 'endless') { m.textContent = S.hits; $('#hSub').textContent = (S.elapsed / 1000).toFixed(1) + 's survived'; $('#hA').innerHTML = `Streak<b>${S.streak}</b>` }
    $('#hLives').innerHTML = S.mode === 'endless' ? [0, 1, 2].map(i => `<i class="${i < S.lives ? '' : 'off'}"></i>`).join('') : '';
  }

  /* ---------- main loop ---------- */
  function loop(now) {
    const dt = Math.min(50, now - last); last = now;
    if (S) {
      if (S.phase === 'countdown') {
        S.cd -= dt; const k = Math.ceil(S.cd / 1000);
        if (k < S.beep && k > 0) { S.beep = k; sfx.beep(false); const c = $('#cdn'); c.className = 'cdn'; void c.offsetWidth; c.textContent = k }
        if (S.cd <= 0) {
          S.phase = 'playing'; sfx.beep(true); const c = $('#cdn'); c.className = 'cdn go'; void c.offsetWidth; c.textContent = 'Go';
          setTimeout(() => { if (S && S.phase === 'playing') $('#ovCount').hidden = true }, 420);
          arena.classList.add('live'); $('#hud').hidden = false;
          if (S.target) { tgt.hidden = false; place() } else spawn();
          save();
        }
      } else if (S.phase === 'playing') {
        S.elapsed += dt;
        if (S.mode === 'agility') { S.timeLeft -= dt; if (S.timeLeft <= 0) { S.timeLeft = 0; hud(); end(false) } }
        if (S.phase === 'playing') {
          drift(dt);
          if (S.life && S.target && S.elapsed - S.target.born > S.life) {
            const x = S.target.fx * arena.clientWidth, y = S.target.fy * arena.clientHeight; S.escaped++; S.streak = 0; ghost(null);
            if (S.mode === 'endless') { S.lives--; sfx.miss(); fx('pop bad', x, y, 'Escaped −1 life', 850); if (S.lives <= 0) { S.target = null; end(false) } }
            else fx('pop bad', x, y, 'Escaped', 700);
            if (S.phase === 'playing') spawn();
          }
          place(); hud();
        }
      }
      if (now - saveT > 250 && S.phase !== 'over') { saveT = now; save() }
    }
    requestAnimationFrame(loop);
  }

  /* ---------- records ---------- */
  function better(a, b, mode) { if (!b) return true; if (mode === 'takeout') return a.time < b.time; return a.hits > b.hits || (a.hits === b.hits && a.score > b.score) }
  function bestOf(list, mode) { let b = null; for (const r of list) if (r.hits > 0 && better(r, b, mode)) b = r; return b }
  const metric = r => r.forfeit ? 'Forfeit' : r.mode === 'takeout' ? (r.time / 1000).toFixed(2) + 's' : r.hits + ' hits';
  const when = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const myBest = () => bestOf(hist.filter(h => !h.forfeit && h.user === prefs.user && h.mode === prefs.mode && h.diff === prefs.diff), prefs.mode);
  function renderBars() {
    const b = myBest();
    $('#pbarWho').innerHTML = `<span>Shooter <b>${esc(prefs.user || 'not set')}</b></span><span>Mode <b>${MODES[prefs.mode].name}</b></span><span>Difficulty <b>${DIFF[prefs.diff].name}</b></span><span>Your best here <b>${b ? metric(b) : 'none yet'}</b></span>`;
    $('#specBest').textContent = b ? `Your best for this setup: ${metric(b)}` : 'No personal best for this setup yet.';
  }
  function sessTable(list, me) {
    return `<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Shooter</th><th>Mode</th><th>Difficulty</th><th class="n">Result</th><th class="n">Hits</th><th class="n">Misses</th><th class="n">Accuracy</th><th class="n">Precision</th><th class="n">Avg / target</th><th class="n">Score</th></tr></thead><tbody>${list.map(r => `<tr class="${me && r.pid === pid ? 'me' : ''}"><td>${when(r.date)}</td><td>${esc(r.user)}</td><td>${MODES[r.mode] ? MODES[r.mode].name : ''}</td><td>${DIFF[r.diff] ? DIFF[r.diff].name : ''}</td><td class="n">${metric(r)}</td><td class="n">${r.hits}</td><td class="n">${r.misses}</td><td class="n">${Math.round(r.acc * 100)}%</td><td class="n">${r.hits ? Math.round(r.prec * 100) + '%' : '–'}</td><td class="n">${r.avg ? (r.avg / 1000).toFixed(2) + 's' : '–'}</td><td class="n">${Number(r.score).toLocaleString()}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function renderRecords() {
    const u = prefs.user, mine = hist.filter(h => h.user === u && !h.forfeit), on = cloud.enabled;
    renderBars();
    $('#statsLead').textContent = on ? 'Leaderboard and top shooters include every player of this game, wherever they play.' : 'Online scores are not connected yet, so these records come from this device only.';
    $('#pbNote').textContent = u ? `Best result per mode and difficulty for ${u} on this device.` : 'Enter a username to see your bests.';
    $('#pbs').innerHTML = `<table><thead><tr><th>Mode</th>${Object.values(DIFF).map(d => `<th class="n">${d.name}</th>`).join('')}</tr></thead><tbody>${Object.entries(MODES).map(([mk, m]) => `<tr><td>${m.name}</td>${Object.keys(DIFF).map(dk => { const b = bestOf(mine.filter(h => h.mode === mk && h.diff === dk), mk); return `<td class="n">${b ? metric(b) : '–'}</td>` }).join('')}</tr>`).join('')}</tbody></table>`;
    $('#lbMode').innerHTML = Object.entries(MODES).map(([k, m]) => `<option value="${k}" ${k === lbMode ? 'selected' : ''}>${m.name}</option>`).join('');
    $('#lbDiff').innerHTML = Object.entries(DIFF).map(([k, d]) => `<option value="${k}" ${k === lbDiff ? 'selected' : ''}>${d.name}</option>`).join('');
    // leaderboard: online top 10 merged with this device's runs (so a result waiting to upload still shows)
    const local = hist.filter(h => !h.forfeit && h.hits > 0 && h.mode === lbMode && h.diff === lbDiff).map(h => ({ ...h, pid: h.pid || pid }));
    const seen = new Set(), pool = [...(on ? (cloud.cache.boards[lbMode + '.' + lbDiff] || []) : []), ...local].filter(r => !seen.has(r.id) && seen.add(r.id))
      .sort((a, b) => better(a, b, lbMode) ? -1 : 1).slice(0, 10);
    $('#lbNote').textContent = on ? 'Top 10 runs from every player.' : 'Top 10 runs on this device.';
    $('#lb').innerHTML = pool.length
      ? `<table><thead><tr><th>#</th><th>Shooter</th><th class="n">Result</th><th class="n">Acc</th></tr></thead><tbody>${pool.map((r, i) => `<tr class="${r.pid === pid ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.user)}${r.pid === pid ? '<span class="who-tag">you</span>' : ''}</td><td class="n">${metric(r)}</td><td class="n">${Math.round(r.acc * 100)}%</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">No runs yet for this setup. Be the first on the board.</div>';
    // top shooters (online only)
    const top = on ? cloud.cache.top || [] : [];
    $('#topNote').textContent = on ? 'Players ranked by total targets hit.' : 'Connect online scores to rank every player.';
    $('#top').innerHTML = top.length
      ? `<table><thead><tr><th>#</th><th>Shooter</th><th class="n">Hits</th><th class="n">Acc</th><th class="n">Sessions</th></tr></thead><tbody>${top.map((p, i) => `<tr class="${p.player_id === pid ? 'me' : ''}"><td>${i + 1}</td><td>${esc(p.username)}${p.player_id === pid ? '<span class="who-tag">you</span>' : ''}</td><td class="n">${Number(p.hits).toLocaleString()}</td><td class="n">${p.shots > 0 ? Math.round(p.hits / p.shots * 100) + '%' : '–'}</td><td class="n">${p.sessions}</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">${on ? 'No players yet.' : 'Not available offline-only. See README to connect.'}</div>`;
    const H = hist.reduce((a, h) => (a.hits += h.hits, a.shots += h.hits + h.misses, a.bulls += h.bulls, a.time += h.time, a), { hits: 0, shots: 0, bulls: 0, time: 0 });
    $('#tot').innerHTML = [['Sessions', hist.length], ['Targets hit', H.hits.toLocaleString()], ['Accuracy', H.shots ? Math.round(H.hits / H.shots * 100) + '%' : '–'], ['Bullseyes', H.bulls], ['Shots fired', H.shots.toLocaleString()], ['Time on range', Math.round(H.time / 60000) + ' min']]
      .map(x => `<div><span>${x[0]}</span><b>${x[1]}</b></div>`).join('');
    // live feed (everyone) and own history (this device)
    const feed = on ? cloud.cache.feed || [] : [];
    $('#feedNote').textContent = on ? 'The 30 latest sessions from all players. Rows in gold are yours.' : 'Connect online scores to see everyone\'s sessions here.';
    $('#feed').innerHTML = feed.length ? sessTable(feed, true) : `<div class="empty">${on ? 'No sessions posted yet.' : 'Online scores are off.'}</div>`;
    const rec = hist.slice(-30).reverse();
    $('#hist').innerHTML = rec.length ? sessTable(rec, false) : '<div class="empty">No sessions yet. Your results will appear here after your first run.</div>';
    $('#clrBtn').hidden = !hist.length;
  }
  $('#lbMode').addEventListener('change', e => { lbMode = prefs.lbMode = e.target.value; savePrefs(); renderRecords(); cloud.pull() });
  $('#lbDiff').addEventListener('change', e => { lbDiff = prefs.lbDiff = e.target.value; savePrefs(); renderRecords(); cloud.pull() });

  /* ---------- guide page ---------- */
  function renderGuide() {
    $('#gModes').innerHTML = Object.values(MODES).map(m => `<p><b>${m.name}</b>: ${m.blurb}</p>`).join('');
    const ks = Object.keys(DIFF), row = (l, f) => `<tr><td>${l}</td>${ks.map(k => `<td class="n">${f(DIFF[k])}</td>`).join('')}</tr>`;
    $('#gDiff').innerHTML = `<table><thead><tr><th></th>${ks.map(k => `<th class="n">${DIFF[k].name}</th>`).join('')}</tr></thead><tbody>
    ${row('Target diameter', d => d.r * 2 + ' px')}${row('Take-Out targets', d => d.count)}${row('Agility time', d => d.time + ' s')}
    ${row('Agility miss', d => '−' + d.pen + ' s')}${row('Target lifetime', d => d.life.agility ? d.life.agility + ' s' : 'none')}
    ${row('Movement', d => d.drift ? (d.drift > 50 ? 'fast' : 'slow') : 'static')}${row('Points ×', d => d.mult)}</tbody></table>`;
  }

  /* ---------- actions ---------- */
  const act = {
    start() {
      const u = (prefs.user || $('#user').value).trim();
      if (!u) { go('setup'); $('#uErr').textContent = 'Enter a username to start.'; setTimeout(() => $('#user').focus(), 50); return }
      prefs.user = u; savePrefs(); audio(); go('play'); newSession();
    },
    pause() { S && S.phase === 'paused' ? resume() : pause() },
    resume,
    restart() { if (!S) return; prefs.mode = S.mode; prefs.diff = S.diff; savePrefs(); renderSetup(); go('play'); newSession() },
    forfeit() { if (S && S.phase !== 'over') end(true) },
    change() { S = null; save(); show('ovIdle'); lock(); go('setup') },
    sound() { prefs.sound = !prefs.sound; savePrefs(); sndBtn(); if (prefs.sound) sfx.beep(true) },
    testsnd() { if (!prefs.sound) { prefs.sound = true; savePrefs(); sndBtn() } sfx.shot(); setTimeout(() => sfx.hit(10), 140) },
    sync() { cloud.flush(); cloud.pull() },
    theme() { prefs.theme = prefs.theme === 'light' ? 'dark' : 'light'; savePrefs(); applyTheme() },
    clear() {
      const b = $('#clrBtn');
      if (Date.now() - clearArm < 3000) { hist = []; store.set('aim.history', hist); renderRecords(); b.textContent = 'Clear history'; clearArm = 0 }
      else { clearArm = Date.now(); b.textContent = 'Tap again to confirm'; setTimeout(() => { b.textContent = 'Clear history' }, 3000) }
    }
  };
  document.addEventListener('click', e => { const a = e.target.closest('[data-act]'); if (a && act[a.dataset.act]) { e.preventDefault(); act[a.dataset.act]() } });
  document.addEventListener('keydown', e => {
    if (e.target.matches('input,select') || e.repeat) return; const k = e.key.toLowerCase();
    if (k === 'escape' || k === 'p') { if (S && S.phase !== 'over') { e.preventDefault(); act.pause() } }
    else if (k === 'r') { if (S) { e.preventDefault(); act.restart() } }
    else if (k === 'enter' || k === ' ') { if ((!S || S.phase === 'over') && !e.target.closest('button,a') && (view === 'play' || view === 'setup')) { e.preventDefault(); act.start() } }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(true); save() } else if (cloud.enabled) { cloud.flush(); cloud.pull() } });
  window.addEventListener('pagehide', () => save());
  window.addEventListener('beforeunload', () => save());
  window.addEventListener('online', () => cloud.flush());
  window.addEventListener('resize', () => place());

  /* ---------- start-up ---------- */
  applyTheme(); sndBtn(); renderSetup(); renderGuide(); renderRecords();
  const saved = store.get('aim.session', null);
  if (saved && MODES[saved.mode] && DIFF[saved.diff] && ['countdown', 'playing', 'paused', 'over'].includes(saved.phase)) restore(saved);
  else { S = null; show('ovIdle') }
  route(); renderNet();
  cloud.flush(); cloud.pull();
  setInterval(() => { if (!cloud.enabled || document.hidden) return; cloud.flush(); if (view === 'stats' || view === 'history') cloud.pull(); else renderNet() }, 20000);
  requestAnimationFrame(loop);
}