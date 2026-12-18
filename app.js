/* ตารางเวรแพทย์นอกเวลาราชการ — Frontend (GitHub Pages) */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const VERSION = CFG.APP_VERSION || 'v1.0.0';
  const DEMO = !CFG.API_URL;
  const AUTH_KEY = 'roster_auth_v1';
  const TH_M = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const TH_D = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const ROLE_TH = { admin: 'ผู้ดูแลระบบ', editor: 'ผู้จัดตารางเวร', viewer: 'ผู้ดูตารางเวร' };

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n || 0).toLocaleString('th-TH');

  const S = { auth: null, settings: null, months: [], cur: null, dirty: false, page: 'roster' };

  // ===================== API =====================
  async function api(action, payload = {}) {
    if (DEMO) return demoApi(action, payload);
    const body = JSON.stringify(Object.assign({ action, token: S.auth && S.auth.token }, payload));
    const res = await fetch(CFG.API_URL, { method: 'POST', body, redirect: 'follow' });
    const j = await res.json();
    if (!j.ok) {
      if (j.code === 'AUTH') { logout(true); }
      throw new Error(j.error || 'เกิดข้อผิดพลาด');
    }
    return j.data;
  }

  // ----- โหมดทดลอง: เก็บใน localStorage -----
  const DEMO_KEY = 'roster_demo_v1';
  function demoDb() {
    let db = null;
    try { db = JSON.parse(localStorage.getItem(DEMO_KEY)); } catch (e) { }
    if (!db) {
      db = { settings: DEFAULT_SETTINGS(), months: {}, users: [{ email: 'demo@gmail.com', name: 'ผู้ทดลองใช้', role: 'admin', active: true }] };
      const seed = JSON.parse(JSON.stringify(DEMO_SEED));
      seed.updatedAt = Date.now(); seed.updatedBy = 'demo@gmail.com';
      db.months[seed.month] = seed;
    }
    return db;
  }
  function demoSave(db) { try { localStorage.setItem(DEMO_KEY, JSON.stringify(db)); } catch (e) { } }
  async function demoApi(action, p) {
    const db = demoDb();
    const user = db.users[0];
    switch (action) {
      case 'init': return { settings: db.settings, user, months: Object.values(db.months).map(m => ({ month: m.month, updatedAt: m.updatedAt, updatedBy: m.updatedBy })) };
      case 'getMonth': return db.months[p.month] || null;
      case 'saveMonth': { const old = db.months[p.data.month] || {}; const d = Object.assign({}, p.data, { autopsy: old.autopsy || [], updatedAt: Date.now(), updatedBy: user.email }); db.months[d.month] = d; demoSave(db); return d; }
      case 'saveAutopsy': { const m = db.months[p.month]; if (!m) throw new Error('ยังไม่มีตารางเวรเดือนนี้'); m.autopsy = p.autopsy || []; demoSave(db); return m.autopsy; }
      case 'saveSettings': db.settings = p.settings; demoSave(db); return db.settings;
      case 'listUsers': return db.users;
      case 'saveUsers': db.users = p.users; demoSave(db); return db.users;
      case 'logout': return true;
      case 'logExport': return true;
    }
    return null;
  }

  // ===================== UI helpers =====================
  let toastT;
  function toast(msg, ms = 2600) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }
  function busy(on) { $('busy').classList.toggle('hidden', !on); }
  async function run(fn) { busy(true); try { return await fn(); } catch (e) { toast('⚠ ' + e.message, 4000); } finally { busy(false); } }
  const can = (...roles) => S.auth && roles.includes(S.auth.user.role);

  // ===================== LOGIN =====================
  function showLogin() {
    $('app').classList.add('hidden'); $('login').classList.remove('hidden');
    $('stepEmail').classList.remove('hidden'); $('stepOtp').classList.add('hidden');
    $('lver').textContent = VERSION; $('lmsg').textContent = '';
    $('email').value = localStorage.getItem('roster_last_email') || '';
  }
  function lmsg(t, cls) { const m = $('lmsg'); m.textContent = t; m.className = 'msg ' + (cls || ''); }

  $('btnOtp').onclick = async () => {
    const email = $('email').value.trim().toLowerCase();
    if (!email) return lmsg('กรุณากรอกอีเมล', 'err');
    $('btnOtp').disabled = true; lmsg('กำลังส่งรหัส…');
    try {
      await api('requestOtp', { email });
      localStorage.setItem('roster_last_email', email);
      $('otpTo').textContent = email;
      $('stepEmail').classList.add('hidden'); $('stepOtp').classList.remove('hidden');
      lmsg('ส่งรหัสแล้ว กรุณาตรวจสอบกล่องจดหมาย (และโฟลเดอร์สแปม)', 'ok'); $('otp').value = ''; $('otp').focus();
    } catch (e) { lmsg(e.message, 'err'); } finally { $('btnOtp').disabled = false; }
  };
  $('btnVerify').onclick = async () => {
    const code = $('otp').value.trim();
    if (!/^\d{6}$/.test(code)) return lmsg('กรุณากรอกรหัส 6 หลัก', 'err');
    $('btnVerify').disabled = true; lmsg('กำลังตรวจสอบ…');
    try {
      const r = await api('verifyOtp', { email: $('otpTo').textContent, code });
      S.auth = r; localStorage.setItem(AUTH_KEY, JSON.stringify(r));
      await start();
    } catch (e) { lmsg(e.message, 'err'); } finally { $('btnVerify').disabled = false; }
  };
  $('otp').addEventListener('keydown', e => { if (e.key === 'Enter') $('btnVerify').click(); });
  $('email').addEventListener('keydown', e => { if (e.key === 'Enter') $('btnOtp').click(); });
  $('btnBack').onclick = () => { $('stepOtp').classList.add('hidden'); $('stepEmail').classList.remove('hidden'); lmsg(''); };

  function logout(expired) {
    if (!expired && S.auth && !DEMO) api('logout').catch(() => { });
    localStorage.removeItem(AUTH_KEY); S.auth = null; S.dirty = false;
    showLogin(); if (expired) lmsg('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'err');
  }
  $('btnLogout').onclick = () => { if (S.dirty && !confirm('ยังไม่ได้บันทึกตาราง ต้องการออกจากระบบหรือไม่?')) return; logout(); };

  // ===================== START =====================
  async function boot() {
    $('sver').textContent = 'เวอร์ชัน ' + VERSION;
    if (DEMO) { S.auth = { token: 'demo', user: { email: 'demo@gmail.com', name: 'ผู้ทดลองใช้', role: 'admin' } }; $('demoTag').classList.remove('hidden'); return start(); }
    try { S.auth = JSON.parse(localStorage.getItem(AUTH_KEY)); } catch (e) { }
    if (!S.auth || !S.auth.token || S.auth.expiresAt < Date.now()) { localStorage.removeItem(AUTH_KEY); S.auth = null; return showLogin(); }
    start();
  }

  async function start() {
    await run(async () => {
      const r = await api('init');
      S.settings = normSettings(r.settings); S.months = r.months || []; S.auth.user = r.user || S.auth.user;
      $('login').classList.add('hidden'); $('app').classList.remove('hidden');
      $('whoName').textContent = S.auth.user.name || S.auth.user.email;
      $('whoRole').textContent = ROLE_TH[S.auth.user.role] || S.auth.user.role;
      document.querySelectorAll('[data-role]').forEach(a => a.classList.toggle('hidden', !can(a.dataset.role)));
      document.querySelectorAll('.ed').forEach(b => b.classList.toggle('hidden', !can('admin', 'editor')));
      fillMonthSelects();
      await loadMonth($('mSel').value);
      go(location.hash.slice(1) || 'day');
    });
  }

  // ===================== NAV =====================
  const TITLES = { pool: 'แพทย์ประจำเดือน', day: 'เวรในเวลา (A–S)', roster: 'เวรนอกเวลา (T–Z)', summary: 'สรุปค่าตอบแทน', settings: 'ตั้งค่า', users: 'ผู้ใช้งาน', help: 'วิธีใช้' };
  function go(p) {
    if (!TITLES[p] || (['settings', 'users'].includes(p) && !can('admin'))) p = 'day';
    S.page = p; location.hash = p;
    document.querySelectorAll('.page').forEach(x => x.classList.add('hidden'));
    $('p-' + p).classList.remove('hidden');
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.p === p));
    $('ptitle').textContent = TITLES[p];
    closeSide();
    document.querySelector('.top .mon').classList.toggle('hidden', !['pool', 'day', 'roster'].includes(p));
    if (p === 'pool') drawPool();
    if (p === 'day') drawDay();
    if (p === 'summary') { $('sMon').value = $('mSel').value; renderSummary(); }
    if (p === 'settings') renderSettings();
    if (p === 'users') loadUsers();
  }
  $('nav').onclick = e => { const a = e.target.closest('a'); if (a) go(a.dataset.p); };
  $('burger').onclick = () => { $('side').classList.add('open'); $('ovl').classList.add('open'); };
  $('ovl').onclick = closeSide;
  function closeSide() { $('side').classList.remove('open'); $('ovl').classList.remove('open'); }

  // ===================== MONTH =====================
  const ymNow = () => { const d = new Date(); return { y: d.getFullYear() + 543, m: d.getMonth() + 1 }; };
  const key = (y, m) => y + '-' + String(m).padStart(2, '0');
  const label = k => { const [y, m] = k.split('-').map(Number); return TH_M[m - 1] + ' ' + y; };
  const nDays = k => { const [y, m] = k.split('-').map(Number); return new Date(y - 543, m, 0).getDate(); };
  const wday = (k, d) => { const [y, m] = k.split('-').map(Number); return new Date(y - 543, m - 1, d).getDay(); };

  function fillMonthSelects() {
    const n = ymNow(), set = new Set(S.months.map(x => x.month));
    for (let i = -6; i <= 12; i++) { const t = new Date(n.y - 543, n.m - 1 + i, 1); set.add(key(t.getFullYear() + 543, t.getMonth() + 1)); }
    const arr = [...set].sort();
    const saved = new Set(S.months.map(x => x.month));
    const opts = arr.map(k => `<option value="${k}">${label(k)}${saved.has(k) ? ' ✓' : ''}</option>`).join('');
    $('mSel').innerHTML = opts; $('sMon').innerHTML = opts;
    const nx = new Date(n.y - 543, n.m, 1); // เดือนถัดไป
    const def = key(nx.getFullYear() + 543, nx.getMonth() + 1);
    $('mSel').value = (S.cur && S.cur.month) || def;
  }

  function autoHolidays(k) {
    const [y, m] = k.split('-').map(Number), ad = y - 543, mm = String(m).padStart(2, '0');
    const list = (S.settings.holidays || []).map(s => s.split('|')[0].trim());
    const out = [];
    for (let d = 1; d <= nDays(k); d++) {
      const dd = String(d).padStart(2, '0');
      const w = wday(k, d);
      if (w === 0 || w === 6 || list.includes(mm + '-' + dd) || list.includes(ad + '-' + mm + '-' + dd)) out.push(d);
    }
    return out;
  }

  async function loadMonth(k) {
    const d = await api('getMonth', { month: k });
    let pool = null;
    if (!d) pool = await prevPool(k);
    S.cur = d || { month: k, days: {}, holidays: autoHolidays(k), note: '', isNew: true };
    normMonth(S.cur, pool);
    S.prevNight = await prevMonthNight(k);
    S.dirty = false;
    renderAll();
  }
  // เวรดึกเช้ามืดวันที่ 1 = เวรดึกที่บันทึกไว้ในวันสุดท้ายของเดือนก่อน
  async function prevMonthNight(k) {
    const [y, m] = k.split('-').map(Number), pk = m === 1 ? key(y - 1, 12) : key(y, m - 1);
    if (!S.months.some(x => x.month === pk)) return null;
    try {
      const pm = await api('getMonth', { month: pk }); if (!pm || !pm.days) return null;
      const last = pm.days[nDays(pk)] || {}, out = {};
      nightShifts().forEach(s => { if (last[s.key]) out[s.key] = last[s.key]; });
      return out;
    } catch (e) { return null; }
  }
  const nightShifts = () => activeShifts().filter(s => WordExport.isNight(s));
  function drawFirstNight() {
    const box = $('firstNight'); if (!S.cur) return;
    const ns = nightShifts(); if (!ns.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const k = S.cur.month, [y, m] = k.split('-').map(Number), pk = m === 1 ? key(y - 1, 12) : key(y, m - 1);
    const auto = S.prevNight, manual = S.cur.days[0] || {}, N = poolNames(), ed = can('admin', 'editor') && !auto;
    $('fnTitle').textContent = `เวรดึก 00.30-08.30 ของวันที่ 1 (ต่อจากเวรบ่ายวันที่ ${nDays(pk)} ${label(pk)}) — ใช้ในไฟล์ Word`;
    $('fnBody').innerHTML = ns.map(s => {
      const v = (auto ? auto[s.key] : manual[s.key]) || '', list = v && !N.includes(v) ? N.concat([v]) : N;
      return `<label>${esc([s.sub || s.group, s.label].filter(Boolean).join(' '))} <select data-k="${s.key}" class="msel" ${ed ? '' : 'disabled'}><option value=""></option>${list.map(n => `<option${n === v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
    }).join('') + `<span class="hint">${auto ? 'ดึงจากตารางเดือนก่อนอัตโนมัติ' : 'ยังไม่มีข้อมูลเดือนก่อนในระบบ — กรอกเอง'}</span>`;
  }
  $('fnBody').onchange = e => {
    const s = e.target.closest('select'); if (!s) return;
    S.cur.days[0] = S.cur.days[0] || {};
    if (s.value) S.cur.days[0][s.dataset.k] = s.value; else delete S.cur.days[0][s.dataset.k];
    if (!Object.keys(S.cur.days[0]).length) delete S.cur.days[0];
    markDirty();
  };
  async function prevPool(k) {
    const prev = S.months.map(x => x.month).filter(x => x < k).sort().pop();
    if (!prev) return null;
    try { const pm = await api('getMonth', { month: prev }); if (pm && pm.pool && pm.pool.length) return pm.pool.map(p => ({ name: p.name, on: p.on !== false, color: p.color || '' })); } catch (e) { }
    return null;
  }
  function normMonth(m, pool) {
    m.days = m.days || {}; m.dayDays = m.dayDays || {}; m.leave = m.leave || {}; m.autopsy = m.autopsy || [];
    if (!m.pool || !m.pool.length) m.pool = pool || S.settings.doctors.map(n => ({ name: n, on: true }));
    const seen = new Set(m.pool.map(p => p.name));
    [m.days, m.dayDays].forEach(o => Object.values(o).forEach(r => Object.values(r).forEach(n => { if (n && !seen.has(n)) { seen.add(n); m.pool.push({ name: n, on: true }); } })));
    Object.keys(m.leave).forEach(n => { if (!seen.has(n)) { seen.add(n); m.pool.push({ name: n, on: true }); } });
  }
  function renderAll() { renderGrid(); drawFirstNight(); drawPool(); drawDay(); setStatus(); }
  const poolNames = () => S.cur.pool.filter(p => p.on && p.name).map(p => p.name);
  const onLeave = (n, d) => !!n && (S.cur.leave[n] || []).includes(Number(d));

  async function switchMonth(k) {
    if (S.dirty && !confirm('ยังไม่ได้บันทึกการแก้ไขเดือน ' + label(S.cur.month) + ' ต้องการเปลี่ยนเดือนหรือไม่?')) { $('mSel').value = S.cur.month; return; }
    await run(() => loadMonth(k));
  }
  $('mSel').onchange = () => switchMonth($('mSel').value);
  $('mPrev').onclick = () => { const i = $('mSel').selectedIndex; if (i > 0) { $('mSel').selectedIndex = i - 1; switchMonth($('mSel').value); } };
  $('mNext').onclick = () => { const i = $('mSel').selectedIndex; if (i < $('mSel').options.length - 1) { $('mSel').selectedIndex = i + 1; switchMonth($('mSel').value); } };

  function setStatus() {
    const st = $('mStatus');
    if (S.dirty) { st.textContent = '● ยังไม่บันทึก'; st.className = 'status dirty'; return; }
    st.className = 'status';
    st.textContent = S.cur.isNew ? 'ยังไม่มีข้อมูลเดือนนี้ (ตารางใหม่)' :
      'บันทึกล่าสุด ' + (S.cur.updatedAt ? new Date(S.cur.updatedAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '') + (S.cur.updatedBy ? ' โดย ' + S.cur.updatedBy : '');
  }
  function markDirty() { S.dirty = true; setStatus(); }

  // ===================== GRID =====================
  // เวรเฉพาะช่วง 7 วันอันตราย (s.period) แสดงเฉพาะเดือนที่มีช่วงนั้น
  const activeShifts = (k = S.cur && S.cur.month) => S.settings.shifts.filter(s => s.active !== false && (!s.period || !k || monthHasPeriod(k)));

  // ===================== ช่วง 7 วันอันตราย =====================
  // settings.periods: บรรทัดละช่วง "เริ่ม|ถึง|ชื่อช่วง" วันที่แบบ YYYY-MM-DD (ปี พ.ศ. หรือ ค.ศ. ก็ได้) เช่น 2569-12-31|2570-01-03|ปีใหม่
  function parsePeriod(line) {
    const [a, b, n] = String(line || '').split('|').map(x => (x || '').trim());
    const be = t => { const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t || ''); if (!m) return ''; let y = +m[1]; if (y < 2400) y += 543; return y + '-' + String(+m[2]).padStart(2, '0') + '-' + String(+m[3]).padStart(2, '0'); };
    const from = be(a), to = be(b) || from;
    if (!from) return null;
    return from <= to ? { from, to, name: n || '7 วันอันตราย' } : { from: to, to: from, name: n || '7 วันอันตราย' };
  }
  const isOpd = s => s.key === 'OPD' || /^OPD/.test(s.group || '') || String(s.group || '').trim() === 'ER2';
  const periodDays = k => { const a = []; for (let d = 1; d <= nDays(k); d++) if (periodOf(k, d)) a.push(d); return a; };
  const periods = () => (S.settings.periods || []).map(parsePeriod).filter(Boolean);
  const dkey = (k, d) => k + '-' + String(d).padStart(2, '0');
  const periodOf = (k, d) => { const t = dkey(k, d), p = periods().find(x => t >= x.from && t <= x.to); return p ? p.name : ''; };
  // คืนหลังวันที่ d (00.30 ของวันถัดไป) ยังอยู่ในช่วงไหม → มีเวรดึกวอร์ดเฉพาะคืนที่วันถัดไปยังอยู่ในช่วง
  const nightInPeriod = (k, d) => { d = Number(d); if (d < nDays(k)) return !!periodOf(k, d + 1); const [y, m] = k.split('-').map(Number); return !!periodOf(m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`, 1); };
  // ดึกวอร์ดที่นับในวันที่ d (00.30 ของวันที่ d) มาจากแถววันสุดท้ายของช่วง → คืนนั้นพ้นช่วงแล้ว ไม่จ่าย
  const wnUnpaid = (k, d) => { if (periodOf(k, d)) return false; if (d > 1) return !!periodOf(k, d - 1); const [y, m] = k.split('-').map(Number); const pk = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; return !!periodOf(pk, nDays(pk)); };
  const monthHasPeriod = k => periods().some(p => p.from.slice(0, 7) <= k && p.to.slice(0, 7) >= k);
  function groupRuns(arr, f) { const o = []; arr.forEach(x => { const k = f(x) || ''; if (o.length && o[o.length - 1].key === k) o[o.length - 1].items.push(x); else o.push({ key: k, items: [x] }); }); return o; }

  // สีประจำตัวแพทย์ (เก็บในรายชื่อแพทย์ประจำเดือน → ดึงต่อเดือนถัดไปอัตโนมัติ)
  const PALETTE = ['#f87171', '#fb923c', '#fbbf24', '#a3e635', '#34d399', '#22d3ee', '#60a5fa', '#a78bfa', '#f472b6', '#94a3b8', '#facc15', '#2dd4bf', '#c084fc', '#fda4af'];
  const docColor = n => { const p = S.cur && S.cur.pool && S.cur.pool.find(x => x.name === n); return (p && /^#[0-9a-f]{6}$/i.test(p.color || '')) ? p.color : ''; };
  const tint = c => { if (!c) return ''; const v = parseInt(c.slice(1), 16); return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},.38)`; };
  const bgAttr = n => { const t = tint(docColor(n)); return t ? ` style="background:${t}"` : ''; };
  const paintCell = sel => { const td = sel.parentElement; if (td) td.style.background = tint(docColor(sel.value)); };

  function headHtml(shifts, lead) {
    let r1 = lead, r2 = '';
    groupRuns(shifts, s => s.group).forEach(g => {
      if (g.items.some(s => s.sub)) {
        r1 += `<th colspan="${g.items.length}">${esc(g.key)}</th>`;
        groupRuns(g.items, s => s.sub).forEach(sg => r2 += `<th colspan="${sg.items.length}">${esc(sg.key)}</th>`);
      } else r1 += `<th colspan="${g.items.length}" rowspan="2">${esc(g.key)}</th>`;
    });
    const r3 = shifts.map(s => `<th>${esc(s.label ? s.label + ' ' : '')}(${fmt(s.rate)})</th>`).join('');
    const r4 = shifts.map(s => `<th>${esc(s.time)}</th>`).join('');
    return `<thead><tr>${r1}</tr><tr>${r2}</tr><tr>${r3}</tr><tr>${r4}</tr></thead>`;
  }

  function renderGrid() {
    const k = S.cur.month, shifts = activeShifts(), hol = new Set(S.cur.holidays.map(Number));
    const editable = can('admin', 'editor');
    const docs = poolNames();
    let h = headHtml(shifts, '<th rowspan="4">วันที่</th>').replace('</tr><tr>', '<th rowspan="4" class="noprint">ผู้ลา</th></tr><tr>') + '<tbody>';
    for (let d = 1; d <= nDays(k); d++) {
      const day = S.cur.days[d] || {};
      const pd = periodOf(k, d);
      h += `<tr class="${hol.has(d) ? 'hol' : ''}${pd ? ' dz' : ''}" data-d="${d}"><td class="d" title="คลิกเพื่อสลับวันหยุด">${d}<small>${TH_D[wday(k, d)]}</small>${pd ? `<span class="dzb" title="${esc(pd)}">7 วันอันตราย</span>` : ''}</td>`;
      shifts.forEach(s => {
        const v = day[s.key] || '';
        if (s.period && !pd && !v) { h += '<td class="na" title="ใช้เฉพาะช่วง 7 วันอันตราย">–</td>'; return; }
        const list = v && !docs.includes(v) ? docs.concat([v]) : docs;
        const wnOut = pd && s.key === 'WN' && !nightInPeriod(k, d);
        h += `<td${bgAttr(v)}${pd && isOpd(s) ? ' class="dzc" title="ช่วง 7 วันอันตราย: ช่องนี้ = ER เช้า คนที่ 2"' : wnOut ? ' title="คืนนี้พ้นช่วง 7 วันอันตรายแล้ว: แสดงในตารางได้ แต่ตารางคิดเงินไม่นับเวรนี้"' : ''}><select data-k="${s.key}" ${editable ? '' : 'disabled class="ro"'}><option value=""></option>${list.map(n => `<option value="${esc(n)}"${n === v ? ' selected' : ''}>${esc(n)}${onLeave(n, d) ? ' (ลา)' : ''}</option>`).join('')}</select></td>`;
      });
      const lvs = Object.keys(S.cur.leave || {}).filter(n => onLeave(n, d));
      h += `<td class="leave noprint" ${editable ? 'title="คลิกเพื่อแก้ผู้ลา (รวมวันหยุด)"' : ''}>${lvs.map(n => `<span class="chip">${esc(n)}</span>`).join('') || (editable ? '<span class="hint">+</span>' : '')}</td></tr>`;
    }
    $('grid').innerHTML = h + '</tbody>';
    $('mNote').value = S.cur.note || ''; $('mNote').disabled = !editable;
    checkConflicts(); setStatus();
  }

  $('grid').addEventListener('change', e => { const s0 = e.target.closest('select'); if (s0) paintCell(s0); });
  $('grid').addEventListener('change', e => {
    const sel = e.target.closest('select'); if (!sel) return;
    const d = sel.closest('tr').dataset.d;
    S.cur.days[d] = S.cur.days[d] || {};
    const old = S.cur.days[d][sel.dataset.k] || '';
    if (sel.value) S.cur.days[d][sel.dataset.k] = sel.value; else delete S.cur.days[d][sel.dataset.k];
    const linked = linkNight(d, sel.dataset.k, sel.value, old);
    if (onLeave(sel.value, d)) toast(`⚠ ${sel.value} ลาวันที่ ${d}`);
    if (linked.length) { renderGrid(); drawFirstNight(); }
    markDirty(); checkConflicts();
  });
  // รูปแบบเวร: วันธรรมดา 1 คน = ER บ่าย→ดึก · วันหยุด = ER เช้า→บ่าย (เลือกเช้าแล้วบ่ายตาม แก้บ่ายแยกได้) และ วอร์ด เช้า+บ่าย แล้วต่อ ER ดึก
  // ช่วง 7 วันอันตราย: ER เช้า→บ่าย · วอร์ด เช้า+บ่าย+ดึก (คนเดียว) · ER ดึก และ ER เช้าคนที่ 2 (ช่อง ER2) เลือกแยก
  function nightLinks(d, k) {
    // ช่วง 7 วันอันตราย: แพทย์วอร์ดวันที่ d อยู่ 8.30-00.30 แล้วต่อดึก 00.30-08.30 ของวันถัดไป (ช่องดึกแถวเดียวกัน)
    // วันสุดท้ายของช่วงยังใส่ชื่อในตารางตามที่แพทย์คุ้นเคย แต่ตารางคิดเงินไม่นับ (ดู wnUnpaid)
    if (periodOf(S.cur.month, d)) return { EM: ['EA'], WM: ['WA', 'WN'], WA: ['WM', 'WN'] }[k] || [];
    const hol = S.cur.holidays.map(Number).includes(Number(d));
    if (!hol) return k === 'EA' ? ['EN'] : [];
    return { EM: ['EA'], WM: ['WA', 'EN'], WA: ['WM', 'EN'] }[k] || []; // ER: เช้า→บ่าย (เวรคู่) แต่แก้บ่ายแยกได้
  }
  function linkNight(d, k, val, old) {
    const day = S.cur.days[d], done = [];
    nightLinks(d, k).forEach(t => {
      if (!activeShifts().some(s => s.key === t)) return;
      const cur = day[t] || '';
      if (!cur || cur === old) { if (val) day[t] = val; else delete day[t]; done.push(t); }
    });
    return done;
  }
  $('btnAutoNight').onclick = () => {
    let c = 0;
    for (let d = 1; d <= nDays(S.cur.month); d++) {
      const day = S.cur.days[d]; if (!day) continue;
      ['EA', 'EM', 'WM', 'WA'].forEach(k => { if (day[k]) nightLinks(d, k).forEach(t => { if (!day[t] && activeShifts().some(s => s.key === t)) { day[t] = day[k]; c++; } }); });
    }
    renderGrid(); markDirty(); toast(c ? `เติมให้ ${c} ช่อง` : 'ไม่มีช่องว่างที่ต้องเติม');
  };
  $('grid').addEventListener('click', e => {
    if (!can('admin', 'editor')) return;
    const lc = e.target.closest('td.leave'); if (lc) return leaveDayModal(Number(lc.parentElement.dataset.d));
    const td = e.target.closest('td.d'); if (!td) return;
    const d = Number(td.parentElement.dataset.d);
    const set = new Set(S.cur.holidays.map(Number));
    set.has(d) ? set.delete(d) : set.add(d);
    S.cur.holidays = [...set].sort((a, b) => a - b);
    td.parentElement.classList.toggle('hol', set.has(d)); markDirty(); drawDay();
  });
  $('mNote').oninput = () => { S.cur.note = $('mNote').value; markDirty(); };

  function checkConflicts() {
    const shifts = activeShifts(); let n = 0;
    $('grid').querySelectorAll('tbody tr').forEach(tr => {
      const day = S.cur.days[tr.dataset.d] || {}, seen = {};
      shifts.forEach(s => { const v = day[s.key]; if (v) { const t = s.key && (s.time + '|' + v); seen[t] = (seen[t] || 0) + 1; } });
      tr.querySelectorAll('select').forEach(sel => {
        const s = shifts.find(x => x.key === sel.dataset.k), v = day[s.key];
        const lv = onLeave(v, tr.dataset.d), bad = v && !lv && seen[s.time + '|' + v] > 1;
        sel.parentElement.classList.toggle('cf', !!bad); sel.parentElement.classList.toggle('lv', lv); if (bad || lv) n++;
      });
    });
    return n;
  }

  $('btnSave').onclick = () => run(async () => {
    if ((checkConflicts() + checkDay()) && !confirm('มีช่องที่ต้องตรวจสอบ (สีแดง = จัดเวรตรงวันลา, สีส้ม = ชื่อซ้ำในช่วงเวลาเดียวกัน) ยืนยันบันทึกหรือไม่?')) return;
    const c = S.cur;
    const data = { month: c.month, days: c.days, dayDays: c.dayDays, leave: c.leave, pool: c.pool, holidays: c.holidays, note: c.note || '' }; // autopsy บันทึกแยกที่หน้าสรุปค่าตอบแทน
    const r = await api('saveMonth', { data, baseUpdatedAt: c.updatedAt || 0 });
    S.cur = r; normMonth(S.cur); S.dirty = false;
    if (!S.months.find(m => m.month === r.month)) { S.months.push({ month: r.month }); fillMonthSelects(); }
    renderAll(); toast('บันทึกตารางเวร ' + label(r.month) + ' แล้ว');
  });

  $('btnClear').onclick = () => { if (!confirm('ล้างชื่อแพทย์ทั้งหมดในเดือน ' + label(S.cur.month) + '? (ยังไม่บันทึกจนกว่าจะกดบันทึก)')) return; S.cur.days = {}; renderGrid(); markDirty(); };
  $('btnHolAuto').onclick = () => { if (!confirm('ตั้งวันหยุดใหม่ตามเสาร์-อาทิตย์และรายการวันหยุดในตั้งค่า?')) return; S.cur.holidays = autoHolidays(S.cur.month); renderGrid(); markDirty(); };

  // ===================== WORD =====================
  $('btnWord').onclick = () => run(async () => {
    if (!window.docx) throw new Error('โหลดไลบรารี Word ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ต');
    const doc = WordExport.buildRosterDoc(window.docx, { settings: S.settings, month: S.cur, firstNight: S.prevNight || null, periodDays: periodDays(S.cur.month) });
    const blob = await window.docx.Packer.toBlob(doc);
    const [y, m] = S.cur.month.split('-');
    download(blob, `ตารางเวรแพทย์นอกเวลาราชการ_${TH_M[m - 1]}_${y}.docx`);
    if (S.dirty) toast('ดาวน์โหลดแล้ว — อย่าลืมกดบันทึกตาราง', 3500);
  });
  function download(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ===================== CSV IMPORT =====================
  $('btnImport').onclick = $('btnImport2').onclick = () => { $('fileCsv').value = ''; $('fileCsv').click(); };
  $('fileCsv').onchange = async () => {
    const f = $('fileCsv').files[0]; if (!f) return;
    let text = await f.text();
    if (text.includes('�')) { // ไม่ใช่ UTF-8 → ลอง windows-874 (ไทย)
      const buf = await f.arrayBuffer(); text = new TextDecoder('windows-874').decode(buf);
    }
    importCsv(parseCsv(text.replace(/^﻿/, '')));
  };

  function parseCsv(t) {
    const R = []; let r = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { r.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; r.push(f); R.push(r); r = []; f = ''; }
      else f += c;
    }
    if (f || r.length) { r.push(f); R.push(r); }
    return R;
  }
  const colIdx = L => String(L || '').toUpperCase().split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

  function importCsv(rows) {
    const shifts = activeShifts().filter(s => s.csvCol);
    if (!shifts.length) return toast('ยังไม่ได้กำหนด "คอลัมน์ CSV" ในตั้งค่าประเภทเวร');
    // ตรวจเดือนจากหัวไฟล์ เช่น "... เดือน ธันวาคม 2569"
    const head = rows.slice(0, 5).flat().join(' ');
    const mm = head.match(new RegExp('(' + TH_M.join('|') + ')\\s*(25\\d\\d)'));
    if (mm) {
      const fk = key(Number(mm[2]), TH_M.indexOf(mm[1]) + 1);
      if (fk !== S.cur.month) {
        if (!confirm(`ไฟล์นี้เป็นตารางเดือน ${label(fk)} แต่หน้าจอเปิดเดือน ${label(S.cur.month)} อยู่\n\nตกลง = นำเข้าเป็นเดือน ${label(fk)}\nยกเลิก = ไม่นำเข้า`)) return;
        if (S.dirty && !confirm('เดือนปัจจุบันยังไม่ได้บันทึก ต้องการทิ้งการแก้ไข?')) return;
        return run(async () => { if (![...$('mSel').options].some(o => o.value === fk)) $('mSel').add(new Option(label(fk), fk)); $('mSel').value = fk; await loadMonth(fk); importCsv(rows); });
      }
    }
    const rooms = activeRooms(), lvIdx = colIdx(S.settings.leaveCsvCol || 'AA');
    const max = nDays(S.cur.month), days = {}, dayDays = {}, leave = {}, filledDay = new Set();
    let started = false, prev = 0, found = 0;
    for (const r of rows) {
      const a = String(r[0] || '').trim();
      if (!/^\d{1,2}$/.test(a)) { if (started && prev >= 28) break; continue; }
      const d = Number(a);
      if (!started) { if (d !== 1) continue; started = true; }
      else if (d <= prev) break; // ขึ้นเดือนถัดไป
      prev = d; if (d > max) break;
      found++;
      shifts.forEach(s => {
        const v = String(r[colIdx(s.csvCol)] || '').trim();
        if (v) { (days[d] = days[d] || {})[s.key] = v; if (/^8\.?30/.test(s.time) ) filledDay.add(d); }
      });
      rooms.forEach(rm => [['M', rm.colM], ['A', rm.colA]].forEach(([h, c]) => {
        const v = c ? String(r[colIdx(c)] || '').trim() : '';
        if (v) (dayDays[d] = dayDays[d] || {})[rm.k + '_' + h] = v;
      }));
      String(r[lvIdx] || '').split(/[,/、\s]+/).map(x => x.trim()).filter(Boolean).forEach(n => (leave[n] = leave[n] || []).push(d));
    }
    if (!found) return toast('ไม่พบแถววันที่ในคอลัมน์ A ของไฟล์');
    if ((Object.keys(S.cur.days).length || Object.keys(S.cur.dayDays).length) && !confirm('นำเข้าข้อมูลทับตาราง ' + label(S.cur.month) + ' ที่มีอยู่?')) return;
    S.cur.days = days; S.cur.dayDays = dayDays; S.cur.leave = leave;
    // วันที่มีเวรช่วงเช้า 8.30 = วันหยุด
    const hol = new Set(autoHolidays(S.cur.month)); filledDay.forEach(d => hol.add(d));
    S.cur.holidays = [...hol].sort((a, b) => a - b);
    const noteCell = rows.flat().find(c => /^\s*ANC\s*:/.test(c || ''));
    if (noteCell && !S.cur.note) S.cur.note = noteCell.trim().replace(/\s*:\s*/, ' : ');
    const before = new Set(S.cur.pool.map(p => p.name));
    normMonth(S.cur);
    const newNames = S.cur.pool.map(p => p.name).filter(n => !before.has(n));
    S.cur.pool.forEach(p => { if (!p.on && [days, dayDays].some(o => Object.values(o).some(r => Object.values(r).includes(p.name)))) p.on = true; });
    addMaster(newNames);
    renderAll(); markDirty();
    toast(`นำเข้า ${found} วันแล้ว${newNames.length ? ' · เพิ่มแพทย์ใหม่: ' + newNames.join(', ') : ''} — ตรวจสอบแล้วกดบันทึก`, 5000);
  }

  // ===================== MASTER DOCTORS =====================
  function addMaster(list) {
    const nw = (list || []).filter(n => n && !S.settings.doctors.includes(n));
    if (!nw.length) return;
    S.settings.doctors = S.settings.doctors.concat(nw);
    if (can('admin')) api('saveSettings', { settings: S.settings }).catch(() => { });
  }

  // ===================== POOL (แพทย์ประจำเดือน) =====================
  function drawPool() {
    if (!S.cur) return;
    const ed = can('admin', 'editor');
    $('poolMonth').textContent = label(S.cur.month);
    $('tPool').innerHTML = '<tr><th style="width:40px">#</th><th style="width:70px">ขึ้นเวร</th><th>ชื่อในตาราง</th><th style="width:120px">สี</th><th>วันลาเดือนนี้</th><th style="width:170px"></th></tr>' +
      S.cur.pool.map((p, i) => {
        const lv = (S.cur.leave[p.name] || []).slice().sort((a, b) => a - b);
        return `<tr class="${p.on ? '' : 'off'}"><td>${i + 1}</td><td><input type="checkbox" class="tog" data-i="${i}" data-f="on" ${p.on ? 'checked' : ''} ${ed ? '' : 'disabled'}></td>
        <td><input type="text" data-i="${i}" data-f="name" value="${esc(p.name)}" ${ed ? '' : 'disabled'}></td>
        <td><input type="color" data-i="${i}" data-f="color" value="${docColor(p.name) || '#e5e7eb'}" style="width:38px;height:28px;padding:0;border:1px solid var(--line);border-radius:6px;${docColor(p.name) ? '' : 'opacity:.4'}" ${ed ? '' : 'disabled'} title="เลือกสีประจำตัวแพทย์"> ${ed && docColor(p.name) ? `<button class="btn sm ghost" data-clr="${i}" title="ไม่ใช้สี">✕</button>` : ''}</td>
        <td>${lv.length ? lv.map(d => `<span class="chip">${d}</span>`).join('') : '<span class="hint">–</span>'}</td>
        <td>${ed ? `<button class="btn sm" data-lv="${i}">วันลา</button> <button class="btn sm ghost" data-up="${i}">↑</button> <button class="btn sm ghost" data-dn="${i}">↓</button>` : ''}</td></tr>`;
      }).join('');
  }
  $('tPool').onchange = e => {
    const t = e.target, i = t.dataset.i; if (i == null) return; const p = S.cur.pool[i];
    if (t.dataset.f === 'color') { p.color = t.value; markDirty(); drawPool(); renderGrid(); drawDay(); return; }
    if (t.dataset.f === 'on') { p.on = t.checked; markDirty(); drawPool(); renderGrid(); drawDay(); }
    if (t.dataset.f === 'name') {
      const old = p.name, nw = t.value.trim();
      if (!nw || nw === old) { t.value = old; return; }
      if (S.cur.pool.some(x => x !== p && x.name === nw)) { toast('มีชื่อนี้อยู่แล้ว'); t.value = old; return; }
      if (confirm(`เปลี่ยนชื่อ "${old}" เป็น "${nw}" ในตารางเวรเดือนนี้ทั้งหมดด้วยหรือไม่?`)) {
        [S.cur.days, S.cur.dayDays].forEach(o => Object.values(o).forEach(r => Object.keys(r).forEach(k => { if (r[k] === old) r[k] = nw; })));
        if (S.cur.leave[old]) { S.cur.leave[nw] = S.cur.leave[old]; delete S.cur.leave[old]; }
      }
      p.name = nw; addMaster([nw]); markDirty(); renderAll();
    }
  };
  $('tPool').onclick = e => {
    const t = e.target.dataset;
    if (t.clr != null) { delete S.cur.pool[+t.clr].color; markDirty(); drawPool(); renderGrid(); drawDay(); return; }
    if (t.lv != null) return leaveModal(S.cur.pool[+t.lv].name);
    const mv = (i, d) => { const j = i + d; if (j < 0 || j >= S.cur.pool.length) return; [S.cur.pool[i], S.cur.pool[j]] = [S.cur.pool[j], S.cur.pool[i]]; markDirty(); renderAll(); };
    if (t.up != null) mv(+t.up, -1); if (t.dn != null) mv(+t.dn, 1);
  };
  $('poolAuto').onclick = () => {
    const used = new Set(S.cur.pool.map(p => p.color).filter(Boolean)); let n = 0;
    S.cur.pool.forEach(p => { if (p.color) return; const c = PALETTE.find(x => !used.has(x)) || PALETTE[n % PALETTE.length]; p.color = c; used.add(c); n++; });
    markDirty(); drawPool(); renderGrid(); drawDay(); toast(n ? `ใส่สีให้ ${n} คน (เปลี่ยนรายคนได้)` : 'ทุกคนมีสีแล้ว');
  };
  $('poolAdd').onclick = () => {
    const n = (prompt('ชื่อแพทย์ (ชื่อที่ใช้ในตาราง)') || '').trim(); if (!n) return;
    const ex = S.cur.pool.find(p => p.name === n);
    if (ex) ex.on = true; else S.cur.pool.push({ name: n, on: true });
    addMaster([n]); markDirty(); renderAll(); toast('เพิ่ม ' + n + ' แล้ว');
  };
  $('poolPrev').onclick = () => run(async () => {
    const pool = await prevPool(S.cur.month);
    if (!pool) return toast('ไม่พบข้อมูลเดือนก่อนหน้า');
    const cur = new Map(S.cur.pool.map(p => [p.name, p]));
    S.cur.pool = pool.concat(S.cur.pool.filter(p => !pool.some(x => x.name === p.name)));
    S.cur.pool.forEach(p => { if (cur.has(p.name) && !pool.some(x => x.name === p.name)) p.on = cur.get(p.name).on; });
    markDirty(); renderAll(); toast('ดึงรายชื่อและลำดับจากเดือนก่อนแล้ว');
  });

  function modal(html) { const m = document.createElement('div'); m.className = 'mask'; m.innerHTML = '<div class="modal">' + html + '</div>'; document.body.appendChild(m); return m; }
  function leaveModal(name) {
    const k = S.cur.month, sel = new Set(S.cur.leave[name] || []), hol = new Set(S.cur.holidays.map(Number));
    const m = modal('');
    const draw = () => {
      let h = ''; TH_D.forEach(x => h += `<div class="h">${x}</div>`); for (let i = 0; i < wday(k, 1); i++) h += '<div></div>';
      for (let d = 1; d <= nDays(k); d++) h += `<button data-d="${d}" class="${hol.has(d) ? 'hd' : ''} ${sel.has(d) ? 'on' : ''}">${d}</button>`;
      m.firstChild.innerHTML = `<h3>วันลา — ${esc(name)}</h3><div class="hint">${label(k)} · คลิกวันที่เพื่อเลือก/ยกเลิก (ตัวแดง = วันหยุด)</div><div class="cal">${h}</div>
      <div class="hint">เลือกแล้ว ${sel.size} วัน</div><div class="mrow"><button class="btn ghost" data-x>ยกเลิก</button><button class="btn pri" data-ok>ตกลง</button></div>`;
    };
    draw();
    m.onclick = e => {
      const b = e.target;
      if (b.dataset.d) { const d = +b.dataset.d; sel.has(d) ? sel.delete(d) : sel.add(d); draw(); }
      else if (b.dataset.ok != null) { if (sel.size) S.cur.leave[name] = [...sel].sort((a, b) => a - b); else delete S.cur.leave[name]; m.remove(); markDirty(); renderAll(); }
      else if (b.dataset.x != null || b === m) m.remove();
    };
  }
  function leaveDayModal(d) {
    const m = modal(`<h3>ผู้ลา — วันที่ ${d} ${label(S.cur.month)}</h3><div style="margin:12px 0;display:grid;grid-template-columns:1fr 1fr;gap:6px">${poolNames().map(n => `<label><input type="checkbox" value="${esc(n)}" ${onLeave(n, d) ? 'checked' : ''}> ${esc(n)}</label>`).join('')}</div>
      <div class="mrow"><button class="btn ghost" data-x>ยกเลิก</button><button class="btn pri" data-ok>ตกลง</button></div>`);
    m.onclick = e => {
      const b = e.target;
      if (b.dataset.ok != null) {
        m.querySelectorAll('input').forEach(c => { const a = new Set(S.cur.leave[c.value] || []); c.checked ? a.add(d) : a.delete(d); if (a.size) S.cur.leave[c.value] = [...a].sort((x, y) => x - y); else delete S.cur.leave[c.value]; });
        m.remove(); markDirty(); renderAll();
      } else if (b.dataset.x != null || b === m) m.remove();
    };
  }

  // ===================== DAY GRID (เวรในเวลา A–S) =====================
  const activeRooms = () => (S.settings.rooms || []).filter(r => r.active !== false);
  const workDays = () => { const a = [], hol = new Set(S.cur.holidays.map(Number)); for (let d = 1; d <= nDays(S.cur.month); d++) if (!hol.has(d)) a.push(d); return a; };
  const weekFirst = d => workDays().find(x => weekNo(x) === weekNo(d));
  const weekNo = d => { let w = 1; for (let i = 2; i <= d; i++) if (wday(S.cur.month, i) === 1) w++; return w; };
  let dayView = 'all';
  document.querySelector('#p-day .tabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; document.querySelectorAll('#p-day .tabs button').forEach(x => x.classList.toggle('on', x === b)); dayView = b.dataset.v; drawDay(); };
  $('showHol').onchange = () => drawDay();

  function drawDay() {
    if (!S.cur) return;
    const k = S.cur.month, N = poolNames(), rooms = activeRooms(), hol = new Set(S.cur.holidays.map(Number)), ed = can('admin', 'editor');
    const nw = weekNo(nDays(k));
    document.querySelectorAll('#p-day .tabs button').forEach(b => { const n = +String(b.dataset.v).slice(1); if (n) b.classList.toggle('hidden', n > nw); });
    let h = '<thead><tr><th class="sd" rowspan="3">วันที่</th>' + rooms.map(r => `<th colspan="2" class="room" data-room="${r.k}" ${ed ? 'title="คลิกเพื่อใส่คนเดียวทั้งเดือน"' : ''}>${esc(r.name)}<br><span style="font-weight:400;font-size:11.5px">${esc(r.room)}</span></th>`).join('') + '<th rowspan="3">ลา</th>' + (ed ? '<th rowspan="3"></th>' : '') + '</tr>';
    h += '<tr>' + rooms.map(r => `<th colspan="2">${esc(r.duty)}</th>`).join('') + '</tr>';
    h += '<tr>' + rooms.map(() => '<th>เช้า<br>8.30-12.00</th><th>บ่าย<br>12.00-16.30</th>').join('') + '</tr></thead><tbody>';
    for (let d = 1; d <= nDays(k); d++) {
      if (dayView !== 'all' && 'w' + weekNo(d) !== dayView) continue;
      const w = wday(k, d), ws = (w === 1 || d === 1) ? ' wk-start' : '';
      if (hol.has(d)) {
        if (!$('showHol').checked) continue;
        const lvh = Object.keys(S.cur.leave).filter(n => onLeave(n, d));
        h += `<tr class="hol${ws}" data-d="${d}"><td class="sd">${d}<small>${TH_D[w]}</small></td><td colspan="${rooms.length * 2}">วันหยุด — ดูเวรที่หน้า "เวรนอกเวลา"</td><td class="leave" ${ed ? 'title="คลิกเพื่อแก้ผู้ลา"' : ''}>${lvh.map(n => `<span class="chip">${esc(n)}</span>`).join('') || (ed ? '<span class="hint">+</span>' : '')}</td>${ed ? '<td></td>' : ''}</tr>`; continue;
      }
      const o = S.cur.dayDays[d] || {};
      const lv = Object.keys(S.cur.leave).filter(n => onLeave(n, d));
      const wf = ed && weekFirst(d) === d && workDays().some(x => x > d && weekNo(x) === weekNo(d));
      h += `<tr data-d="${d}" class="${ws}${wf ? ' wk-first' : ''}"><td class="sd" ${ed ? 'title="คัดลอกแถว"' : ''}>${d}<small>${TH_D[w]}</small>${wf ? `<button class="btn sm wkcp" data-wk="${d}" title="คัดลอกวันนี้ไปทุกวันทำการที่เหลือในสัปดาห์ (ข้ามคนที่ลา) แล้วแก้รายเวรได้">⇣ ทั้งสัปดาห์</button>` : ''}</td>`;
      rooms.forEach(r => ['M', 'A'].forEach(hf => {
        const key = r.k + '_' + hf, v = o[key] || '', list = v && !N.includes(v) ? N.concat([v]) : N;
        h += `<td class="${hf === 'A' ? 'half2' : ''}"${bgAttr(v)}><select data-k="${key}" ${ed ? '' : 'disabled class="ro"'}><option value=""></option>${list.map(n => `<option value="${esc(n)}"${n === v ? ' selected' : ''}>${esc(n)}${onLeave(n, d) ? ' (ลา)' : ''}</option>`).join('')}</select></td>`;
      }));
      h += `<td class="leave" ${ed ? 'title="คลิกเพื่อแก้ผู้ลา"' : ''}>${lv.map(n => `<span class="chip">${esc(n)}</span>`).join('') || (ed ? '<span class="hint">+</span>' : '')}</td>${ed ? `<td class="act"><button class="btn sm ghost" data-menu="${d}">⋯</button></td>` : ''}</tr>`;
    }
    $('dgrid').innerHTML = h + '</tbody>';
    checkDay();
  }
  function checkDay() {
    let n = 0;
    $('dgrid').querySelectorAll('tbody tr[data-d]').forEach(tr => {
      const d = +tr.dataset.d, o = S.cur.dayDays[d] || {}, cnt = {};
      Object.entries(o).forEach(([k, v]) => { if (v) { const t = k.slice(-1) + '|' + v; cnt[t] = (cnt[t] || 0) + 1; } });
      tr.querySelectorAll('select').forEach(s => {
        const v = o[s.dataset.k], td = s.parentElement, lv = onLeave(v, d), cf = !!v && !lv && cnt[s.dataset.k.slice(-1) + '|' + v] > 1;
        td.classList.toggle('lv', lv); td.classList.toggle('cf', cf); if (lv || cf) n++;
      });
    });
    return n;
  }
  $('dgrid').addEventListener('change', e => { const s0 = e.target.closest('select'); if (s0) paintCell(s0); });
  $('dgrid').addEventListener('change', e => {
    const s = e.target.closest('select'); if (!s) return; const d = s.closest('tr').dataset.d;
    S.cur.dayDays[d] = S.cur.dayDays[d] || {};
    const k = s.dataset.k, old = S.cur.dayDays[d][k] || '';
    if (s.value) { S.cur.dayDays[d][k] = s.value; if (onLeave(s.value, d)) toast(`⚠ ${s.value} ลาวันที่ ${d}`); } else delete S.cur.dayDays[d][k];
    // แก้ช่องในวันแรกของสัปดาห์ → วันอื่นในสัปดาห์ที่ว่าง/เป็นคนเดิม ตามไปด้วย (ข้ามวันที่คนนั้นลา) · แก้วันอื่น = แก้เฉพาะเวรนั้น
    if (weekFirst(+d) === +d) {
      let c = 0; const sk = [];
      workDays().filter(x => x > +d && weekNo(x) === weekNo(+d)).forEach(x => {
        const o = S.cur.dayDays[x] = S.cur.dayDays[x] || {}, cur = o[k] || '';
        if (cur && cur !== old) return;
        if (s.value && onLeave(s.value, x)) { if (cur) delete o[k]; sk.push(x); return; }
        if (s.value) o[k] = s.value; else delete o[k]; c++;
      });
      if (c || sk.length) { drawDay(); if (sk.length) toast(`${s.value} ลาวันที่ ${sk.join(', ')} — เว้นว่างไว้`, 4000); }
    }
    markDirty(); checkDay();
  });
  $('dgrid').addEventListener('click', e => {
    if (!can('admin', 'editor')) return;
    const th = e.target.closest('th.room'); if (th) return fillRoom(th.dataset.room);
    const tr = e.target.closest('tr[data-d]'); if (!tr) return;
    if (tr.classList.contains('hol')) { if (e.target.closest('td.leave')) leaveDayModal(+tr.dataset.d); return; }
    const wk = e.target.closest('[data-wk]'); if (wk) return copyWeek(+wk.dataset.wk);
    if (e.target.closest('td.leave')) return leaveDayModal(+tr.dataset.d);
    const b = e.target.closest('[data-menu]') || e.target.closest('td.sd'); if (b) rowMenu(+tr.dataset.d, b);
  });
  // ปุ่มวันแรกของสัปดาห์: คัดลอกทั้งแถวไปวันทำการที่เหลือในสัปดาห์ (ทับ) ข้ามคนที่ลา
  function copyWeek(d) {
    const tg = workDays().filter(x => x > d && weekNo(x) === weekNo(d)), src = S.cur.dayDays[d] || {};
    if (!tg.length) return;
    if (tg.some(x => Object.keys(S.cur.dayDays[x] || {}).length) && !confirm(`คัดลอกวันที่ ${d} ไปวันที่ ${tg.join(', ')} (ทับของเดิม)?`)) return;
    const sk = [];
    tg.forEach(x => { const o = {}; Object.entries(src).forEach(([k, n]) => { if (onLeave(n, x)) sk.push(`${n} ${x}`); else o[k] = n; }); S.cur.dayDays[x] = o; });
    markDirty(); drawDay();
    toast(`คัดลอกไปวันที่ ${tg.join(', ')}` + (sk.length ? ` · เว้นว่างวันลา: ${[...new Set(sk)].join(', ')}` : ''), sk.length ? 6000 : 3000);
  }
  function rowMenu(d, anchor) {
    document.querySelectorAll('.menu').forEach(m => m.remove());
    const m = document.createElement('div'); m.className = 'menu'; const r = anchor.getBoundingClientRect();
    m.style.left = Math.min(r.left, innerWidth - 240) + 'px'; m.style.top = (r.bottom + scrollY + 4) + 'px';
    const wn = TH_D[wday(S.cur.month, d)];
    m.innerHTML = `<button data-a="next">คัดลอกไปวันทำการถัดไป</button><button data-a="week">คัดลอกไปทุกวันที่เหลือในสัปดาห์</button><button data-a="same">คัดลอกไปทุกวัน${wn}ที่เหลือในเดือน</button><button data-a="clear" style="color:#b91c1c">ล้างแถวนี้</button>`;
    document.body.appendChild(m);
    m.onclick = e => {
      const a = e.target.dataset.a; if (!a) return;
      const src = Object.assign({}, S.cur.dayDays[d] || {}), rest = workDays().filter(x => x > d); let tg = [];
      if (a === 'next') tg = rest.slice(0, 1); if (a === 'week') tg = rest.filter(x => weekNo(x) === weekNo(d)); if (a === 'same') tg = rest.filter(x => wday(S.cur.month, x) === wday(S.cur.month, d));
      if (a === 'clear') { S.cur.dayDays[d] = {}; toast('ล้างวันที่ ' + d); }
      else { tg.forEach(x => S.cur.dayDays[x] = Object.assign({}, src)); toast(tg.length ? `คัดลอกไปวันที่ ${tg.join(', ')}` : 'ไม่มีวันทำการถัดไป'); }
      m.remove(); markDirty(); drawDay();
    };
    setTimeout(() => document.addEventListener('click', function f(ev) { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('click', f); } }), 0);
  }
  function fillRoom(rk) {
    const r = activeRooms().find(x => x.k === rk), N = poolNames();
    const nw = weekNo(nDays(S.cur.month)), wkOpts = Array.from({ length: nw }, (_, i) => i + 1).filter(w => workDays().some(d => weekNo(d) === w));
    const m = modal(`<h3>ใส่คนเดียวกัน — ${esc(r.name)} ${esc(r.room)}</h3><div class="hint">ใส่ทุกวันทำการในช่วงที่เลือก (ข้ามวันหยุดและวันที่แพทย์คนนั้นลา)</div>
      <div style="display:grid;grid-template-columns:110px 1fr;gap:10px;align-items:center;margin:14px 0">
      <label>แพทย์</label><select id="fN" class="msel">${N.map(n => `<option>${esc(n)}</option>`).join('')}</select>
      <label>ช่วงวันที่</label><select id="fR" class="msel"><option value="all">ทั้งเดือน</option>${wkOpts.map(w => { const ds = workDays().filter(d => weekNo(d) === w); return `<option value="${w}">สัปดาห์ ${w} (${ds[0]}–${ds[ds.length - 1]})</option>`; }).join('')}</select>
      <label>ช่วงเวลา</label><select id="fH" class="msel"><option value="MA">เช้า + บ่าย</option><option value="M">เช้า</option><option value="A">บ่าย</option></select>
      <label>เฉพาะวัน</label><div>${[1, 2, 3, 4, 5].map(w => `<label style="margin-right:8px"><input type="checkbox" class="fW" value="${w}" checked>${TH_D[w]}</label>`).join('')}</div>
      <label>ช่องที่มีชื่อแล้ว</label><select id="fO" class="msel"><option value="0">ไม่ทับ</option><option value="1">ทับ</option></select></div>
      <div class="mrow"><button class="btn ghost" data-x>ยกเลิก</button><button class="btn pri" data-ok>ใส่ชื่อ</button></div>`);
    m.onclick = e => {
      const b = e.target;
      if (b.dataset.ok != null) {
        const n = $('fN').value, hs = $('fH').value.split(''), ov = $('fO').value === '1', ws = [...m.querySelectorAll('.fW:checked')].map(x => +x.value), rg = $('fR').value; let c = 0, sk = 0;
        workDays().filter(d => ws.includes(wday(S.cur.month, d)) && (rg === 'all' || weekNo(d) === +rg)).forEach(d => {
          if (onLeave(n, d)) { sk++; return; }
          S.cur.dayDays[d] = S.cur.dayDays[d] || {};
          hs.forEach(h => { const k = rk + '_' + h; if (ov || !S.cur.dayDays[d][k]) { S.cur.dayDays[d][k] = n; c++; } });
        });
        m.remove(); markDirty(); drawDay(); toast(`ใส่ ${n} ${c} ช่อง${sk ? ` (ข้ามวันลา ${sk} วัน)` : ''}`);
      } else if (b.dataset.x != null || b === m) m.remove();
    };
  }
  // จัดแพทย์ประจำห้องอัตโนมัติ (ตั้งค่า → ห้องตรวจในเวลา → แพทย์ประจำ) — เติมเฉพาะช่องว่าง ข้ามวันลา
  $('btnFixed').onclick = () => {
    const rooms = activeRooms().filter(r => r.fixed);
    if (!rooms.length) return toast('ยังไม่ได้กำหนด "แพทย์ประจำ" ในตั้งค่า → ห้องตรวจในเวลา');
    const N = poolNames(), off = rooms.filter(r => !N.includes(r.fixed));
    if (!confirm('ใส่แพทย์ประจำห้องทุกวันทำการ (เช้า+บ่าย) เฉพาะช่องที่ยังว่าง และเว้นว่างวันที่ลา:\n\n' + rooms.map(r => `• ${r.name} ${r.room} — ${r.fixed}${N.includes(r.fixed) ? '' : ' (ไม่ได้ขึ้นเวรเดือนนี้ – ข้าม)'}`).join('\n'))) return;
    let c = 0; const sk = [];
    rooms.filter(r => N.includes(r.fixed)).forEach(r => workDays().forEach(d => {
      if (onLeave(r.fixed, d)) { sk.push(`${r.fixed} ${d}`); return; }
      S.cur.dayDays[d] = S.cur.dayDays[d] || {};
      ['M', 'A'].forEach(h => { const k = r.k + '_' + h; if (!S.cur.dayDays[d][k]) { S.cur.dayDays[d][k] = r.fixed; c++; } });
    }));
    markDirty(); drawDay();
    toast(`ใส่ ${c} ช่อง${sk.length ? ` · เว้นว่างวันลา: ${sk.join(', ')}` : ''}${off.length ? ` · ข้าม ${off.map(r => r.fixed).join(', ')}` : ''}`, 6000);
  };
  $('btnPattern').onclick = () => {
    if (!confirm('คัดลอกรูปแบบของสัปดาห์แรก (จ.–ศ.) ไปยังช่องที่ยังว่างทั้งเดือน ตามวันในสัปดาห์? (ข้ามวันลา)')) return;
    const tpl = {}; workDays().filter(d => weekNo(d) === 1).forEach(d => tpl[wday(S.cur.month, d)] = S.cur.dayDays[d] || {});
    if (!Object.keys(tpl).length) { const wk2 = workDays().filter(d => weekNo(d) === 2); wk2.forEach(d => tpl[wday(S.cur.month, d)] = S.cur.dayDays[d] || {}); }
    let c = 0;
    workDays().forEach(d => { const t = tpl[wday(S.cur.month, d)]; if (!t || t === S.cur.dayDays[d]) return; S.cur.dayDays[d] = S.cur.dayDays[d] || {}; Object.entries(t).forEach(([k, n]) => { if (!S.cur.dayDays[d][k] && !onLeave(n, d)) { S.cur.dayDays[d][k] = n; c++; } }); });
    markDirty(); drawDay(); toast('เติม ' + c + ' ช่องที่ว่าง');
  };
  $('btnDayClear').onclick = () => { if (!confirm('ล้างตารางเวรในเวลาทั้งเดือน ' + label(S.cur.month) + '? (ยังไม่บันทึกจนกว่าจะกดบันทึก)')) return; S.cur.dayDays = {}; markDirty(); drawDay(); };

  // ===== พิมพ์ PDF รวม: เวรในเวลา (A–S) + นอกเวลา (T–Z) ตารางเดียว · ผู้ลาอยู่คอลัมน์สุดท้าย =====
  function printAll() {
    if (!S.cur) return;
    const k = S.cur.month, N = nDays(k), rooms = activeRooms(), shifts = activeShifts(), hol = new Set(S.cur.holidays.map(Number));
    const nIn = rooms.length * 2, nOut = shifts.length;
    const rest = (87 / (nIn + nOut)).toFixed(2);
    let h = '<table class="pa"><colgroup><col style="width:4%">' + Array(nIn + nOut).fill(`<col style="width:${rest}%">`).join('') + '<col style="width:9%"></colgroup><thead>';
    h += `<tr><th rowspan="4">วันที่</th><th colspan="${nIn}">เวรในเวลาราชการ</th><th colspan="${nOut}" class="sep">เวรนอกเวลาราชการ</th><th rowspan="4" class="sep">ผู้ลา</th></tr>`;
    // แถว 2: ชื่อห้อง / กลุ่มเวรนอกเวลา
    h += '<tr>' + rooms.map(r => `<th colspan="2">${esc(r.name)}${r.room ? '<br>' + esc(r.room) : ''}</th>`).join('');
    const runs = groupRuns(shifts, s => s.group);
    h += runs.map((g, i) => { const sub = g.items.some(s => s.sub); return `<th colspan="${g.items.length}" ${sub ? '' : 'rowspan="2"'} class="${i === 0 ? 'sep' : ''}">${esc(g.key)}</th>`; }).join('') + '</tr>';
    // แถว 3: หน้าที่ห้อง / sub (เช่น IPD/LR, ER)
    h += '<tr>' + rooms.map(r => `<th colspan="2">${esc(r.duty || '')}</th>`).join('');
    runs.forEach(g => { if (g.items.some(s => s.sub)) groupRuns(g.items, s => s.sub).forEach(sg => h += `<th colspan="${sg.items.length}">${esc(sg.key)}</th>`); });
    h += '</tr>';
    // แถว 4: เช้า/บ่าย + เวลา
    h += '<tr>' + rooms.map(() => '<th>เช้า</th><th>บ่าย</th>').join('') + shifts.map((s, i) => `<th class="${i === 0 ? 'sep' : ''}">${esc(s.label || '')}<br>${esc(s.time)}</th>`).join('') + '</tr></thead><tbody>';
    for (let d = 1; d <= N; d++) {
      const dd = S.cur.dayDays[d] || {}, day = S.cur.days[d] || {};
      const lv = Object.keys(S.cur.leave || {}).filter(n => onLeave(n, d));
      const pd = periodOf(k, d);
      h += `<tr class="${hol.has(d) ? 'hol' : ''}"><td class="d">${d}${pd ? '*' : ''}<small>${TH_D[wday(k, d)]}</small></td>`;
      rooms.forEach(r => ['M', 'A'].forEach(hf => h += `<td${bgAttr(dd[r.k + '_' + hf])}>${esc(dd[r.k + '_' + hf] || '')}</td>`));
      shifts.forEach((s, i) => h += `<td class="${i === 0 ? 'sep' : ''}"${bgAttr(day[s.key])}>${esc(day[s.key] || '')}</td>`);
      h += `<td class="lv sep">${lv.map(esc).join(', ')}</td></tr>`;
    }
    h += '</tbody></table>';
    const hosp = (S.settings && S.settings.hospital) || '';
    showPrint(`<h3>ตารางเวรแพทย์ในเวลาและนอกเวลาราชการ ${esc(hosp)}</h3><div class="sub">เดือน ${esc(label(k))}</div>` + h +
      (S.cur.note ? `<div class="sub" style="text-align:left;margin-top:4px">แพทย์ ANC: ${esc(S.cur.note)}</div>` : '') +
      (monthHasPeriod(k) ? `<div class="sub" style="text-align:left;margin-top:2px">* ช่วง 7 วันอันตราย (${esc(periodsText(k))})</div>` : ''), 'landscape');
  }

  // ===== v1.5.0: พิมพ์ให้จบใน A4 หน้าเดียว (ย่อ/ขยายอัตโนมัติ) =====
  const PAGE_MM = { portrait: [194, 281], landscape: [281, 194] }; // A4 หักขอบ 8 มม.
  async function showPrint(html, orient) {
    const box = $('printAll'), mm = 96 / 25.4, [pw, ph] = PAGE_MM[orient] || PAGE_MM.landscape;
    try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) { }
    box.innerHTML = html;
    let st = $('pageSize'); if (!st) { st = document.createElement('style'); st.id = 'pageSize'; document.head.appendChild(st); }
    st.textContent = `@media print{@page{size:A4 ${orient};margin:8mm}}`;
    const avail = ph * mm * 0.97, rows = [...box.querySelectorAll('tbody tr')];
    const measure = w => { box.style.cssText = `display:block;position:absolute;left:-20000px;top:0;width:${w}px`; return box.scrollHeight; };
    let z = 1, h = measure(pw * mm);
    for (let i = 0; i < 4 && h * z > avail; i++) { z = Math.min(1, avail / h); h = measure(pw * mm / z); }
    if (z >= 1 && h < avail && rows.length) { // ตารางสั้น → ขยายความสูงแถวให้เต็มหน้า อ่านง่ายขึ้น
      const extra = Math.min((avail - h) / rows.length, 16);
      rows.forEach(tr => tr.style.height = (tr.getBoundingClientRect().height + extra) + 'px');
    }
    box.style.cssText = `width:${(pw * mm / z).toFixed(1)}px` + (z < 1 ? `;zoom:${z.toFixed(3)}` : '');
    document.body.classList.add('printall');
    const done = () => { document.body.classList.remove('printall'); box.innerHTML = ''; box.style.cssText = ''; st.textContent = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => print(), 50);
    return z;
  }

  // ===== ตาราง (model) ใช้ร่วมกันระหว่างการพิมพ์ 1 หน้า และรูป PNG =====
  const leaveOn = d => Object.keys(S.cur.leave || {}).filter(n => onLeave(n, d));
  function periodNotes(k) { return monthHasPeriod(k) ? ['* ช่วง 7 วันอันตราย (' + periodsText(k) + ')'] : []; }
  function nightModel() {
    const k = S.cur.month, shifts = activeShifts(), hol = new Set(S.cur.holidays.map(Number)), hosp = (S.settings && S.settings.hospital) || '';
    const r1 = [{ t: 'วันที่', rs: 3 }], r2 = [], r3 = [];
    groupRuns(shifts, s => s.group).forEach(g => {
      if (g.items.some(s => s.sub)) { r1.push({ t: g.key, cs: g.items.length }); groupRuns(g.items, s => s.sub).forEach(sg => r2.push({ t: sg.key, cs: sg.items.length })); }
      else r1.push({ t: g.key, cs: g.items.length, rs: 2 });
    });
    r1.push({ t: 'ผู้ลา', rs: 3, sep: true });
    shifts.forEach(s => r3.push({ t: (s.label ? s.label + '\n' : '') + s.time }));
    const body = [];
    for (let d = 1; d <= nDays(k); d++) {
      const day = S.cur.days[d] || {}, pd = periodOf(k, d);
      const cells = [{ t: d + (pd ? '*' : ''), wd: TH_D[wday(k, d)], date: true }];
      shifts.forEach(s => cells.push({ t: day[s.key] || '', bg: tint(docColor(day[s.key])) }));
      cells.push({ t: leaveOn(d).join(', '), left: true, small: true, sep: true });
      body.push({ hol: hol.has(d), cells });
    }
    return {
      title: ((S.settings && S.settings.title) || 'ตารางเวรแพทย์นอกเวลาราชการ') + ' ' + hosp, sub: 'เดือน ' + label(k),
      colW: [7].concat(shifts.map(() => 10), [16]), head: [r1, r2, r3], body, pngW: 1100,
      notes: (S.cur.note ? ['แพทย์ ANC: ' + S.cur.note] : []).concat(periodNotes(k))
    };
  }
  function dayModel() {
    const k = S.cur.month, rooms = activeRooms(), hol = new Set(S.cur.holidays.map(Number)), hosp = (S.settings && S.settings.hospital) || '';
    const head = [
      [{ t: 'วันที่', rs: 3 }].concat(rooms.map(r => ({ t: r.name + (r.room ? '\n' + r.room : ''), cs: 2 })), [{ t: 'ผู้ลา', rs: 3, sep: true }]),
      rooms.map(r => ({ t: r.duty || '', cs: 2 })),
      [].concat(...rooms.map(() => [{ t: 'เช้า' }, { t: 'บ่าย' }]))
    ];
    const body = [];
    for (let d = 1; d <= nDays(k); d++) {
      const o = S.cur.dayDays[d] || {}, cells = [{ t: d, wd: TH_D[wday(k, d)], date: true }];
      if (hol.has(d)) cells.push({ t: 'วันหยุด', cs: rooms.length * 2, muted: true, small: true });
      else rooms.forEach(r => ['M', 'A'].forEach(hf => { const v = o[r.k + '_' + hf] || ''; cells.push({ t: v, bg: tint(docColor(v)) }); }));
      cells.push({ t: leaveOn(d).join(', '), left: true, small: true, sep: true });
      body.push({ hol: hol.has(d), cells });
    }
    return {
      title: 'ตารางปฏิบัติงานแพทย์ในเวลาราชการ ' + hosp, sub: 'เดือน ' + label(k),
      colW: [6].concat(rooms.map(() => [5, 5]).flat(), [11]), head, body, pngW: 1700, fontSize: 14, notes: []
    };
  }
  function modelHtml(m) {
    const sumW = m.colW.reduce((a, b) => a + b, 0);
    const cell = (c, tag) => {
      const cls = [c.sep ? 'sep' : '', c.left ? 'lv' : '', c.date ? 'd' : '', c.muted ? 'mu' : ''].filter(Boolean).join(' ');
      const inner = c.date ? `${esc(c.t)}<small>${esc(c.wd)}</small>` : esc(c.t).replace(/\n/g, '<br>');
      return `<${tag}${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}${cls ? ` class="${cls}"` : ''}${c.bg ? ` style="background:${c.bg}"` : ''}>${inner}</${tag}>`;
    };
    return `<h3>${esc(m.title)}</h3><div class="sub">${esc(m.sub)}</div><table class="pa pm"><colgroup>${m.colW.map(w => `<col style="width:${(w / sumW * 100).toFixed(2)}%">`).join('')}</colgroup>` +
      `<thead>${m.head.filter(r => r.length).map(r => `<tr>${r.map(c => cell(c, 'th')).join('')}</tr>`).join('')}</thead>` +
      `<tbody>${m.body.map(r => `<tr class="${r.hol ? 'hol' : ''}">${r.cells.map(c => cell(c, 'td')).join('')}</tr>`).join('')}</tbody></table>` +
      (m.notes || []).map(n => `<div class="sub" style="text-align:left;margin-top:3px">${esc(n)}</div>`).join('');
  }
  async function savePng(m, name) {
    if (!window.TableImage) throw new Error('โหลดตัวสร้างรูปไม่สำเร็จ ลองรีเฟรชหน้าเว็บ');
    try { await Promise.all(['400 16px Sarabun', '600 16px Sarabun', '700 16px Sarabun'].map(f => document.fonts.load(f))); } catch (e) { }
    const cv = document.createElement('canvas');
    window.TableImage.draw(m, cv, { scale: 2, width: m.pngW });
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    if (!blob) throw new Error('สร้างรูปไม่สำเร็จ');
    download(blob, name);
    if (S.dirty) toast('บันทึกรูปแล้ว — อย่าลืมกดบันทึกตาราง', 3500);
  }
  const monName = () => { const [y, m] = S.cur.month.split('-'); return TH_M[m - 1] + '_' + y; };
  $('btnPrintN').onclick = () => { if (S.cur) showPrint(modelHtml(nightModel()), 'portrait'); };
  $('btnPrintD').onclick = () => { if (S.cur) showPrint(modelHtml(dayModel()), 'landscape'); };
  $('btnPngN').onclick = () => S.cur && run(() => savePng(nightModel(), `ตารางเวรนอกเวลา_${monName()}.png`));
  $('btnPngD').onclick = () => S.cur && run(() => savePng(dayModel(), `ตารางเวรในเวลา_${monName()}.png`));
  const TH_MS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const thDate = t => { const [y, m, d] = t.split('-').map(Number); return d + ' ' + TH_MS[m - 1] + ' ' + String(y).slice(2); };
  const periodsText = k => periods().filter(p => p.from.slice(0, 7) <= k && p.to.slice(0, 7) >= k).map(p => `${p.name} ${thDate(p.from)} – ${thDate(p.to)}`).join(', ');
  $('btnPrintAll').onclick = printAll; $('btnPrintAll2').onclick = printAll;
  $('btnDayWord').onclick = () => run(async () => {
    if (!window.docx) throw new Error('โหลดไลบรารี Word ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ต');
    const doc = WordExport.buildDayDoc(window.docx, { settings: S.settings, month: S.cur });
    const blob = await window.docx.Packer.toBlob(doc);
    const [y, m] = S.cur.month.split('-');
    download(blob, `ตารางปฏิบัติงานแพทย์ในเวลาราชการ_${TH_M[m - 1]}_${y}.docx`);
    if (S.dirty) toast('ดาวน์โหลดแล้ว — อย่าลืมกดบันทึกตาราง', 3500);
  });

  // ===================== SUMMARY =====================
  $('sMon').onchange = () => renderSummary();
  $('sRange').onchange = () => renderSummary();
  let lastSum = null;
  async function renderSummary() {
    const k = $('sMon').value;
    const m = (S.cur && S.cur.month === k) ? S.cur : await run(() => api('getMonth', { month: k }));
    const shifts = activeShifts(k), rg = $('sRange').value, last = nDays(k);
    const from = rg === 'h2' ? 16 : 1, to = rg === 'h1' ? 15 : last;
    const rows = {};
    // เวรดึก (00.30-08.30): วันที่ 1 ใช้ชื่อที่ยกมาจากเดือนก่อน · คนที่อยู่เวรดึกของวันสุดท้ายนับเป็นเดือนถัดไป
    const carry = m ? Object.assign({}, (m.days || {})[0] || {}, (S.cur && S.cur.month === k ? S.prevNight : await prevMonthNight(k)) || {}) : {};
    if (m) for (let d = from; d <= to; d++) {
      const day = (m.days || {})[d] || {}, prev = d === 1 ? carry : ((m.days || {})[d - 1] || {});
      shifts.forEach(s => { const n = WordExport.isNight(s) ? (s.key === 'WN' && wnUnpaid(k, d) ? '' : prev[s.key]) : day[s.key]; if (n) { rows[n] = rows[n] || {}; rows[n][s.key] = (rows[n][s.key] || 0) + 1; } });
    }
    const order = S.settings.doctors;
    const names = Object.keys(rows).sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999));
    const tot = {}; let gCnt = 0, gAmt = 0;
    let h = headHtml(shifts, '<th rowspan="4">ลำดับ</th><th rowspan="4">แพทย์</th>').replace('</tr><tr>', '<th rowspan="4">รวมเวร</th><th rowspan="4">รวมเงิน (บาท)</th></tr><tr>') + '<tbody>';
    names.forEach((n, i) => {
      let c = 0, amt = 0;
      h += `<tr><td>${i + 1}</td><td class="n">${esc(n)}</td>`;
      shifts.forEach(s => { const v = rows[n][s.key] || 0; c += v; amt += v * Number(s.rate || 0); tot[s.key] = (tot[s.key] || 0) + v; h += `<td>${v || ''}</td>`; });
      gCnt += c; gAmt += amt;
      h += `<td><b>${c}</b></td><td class="m"><b>${fmt(amt)}</b></td></tr>`;
    });
    if (!names.length) h += `<tr><td colspan="${shifts.length + 4}" style="color:var(--mut);padding:20px">ยังไม่มีข้อมูลเวรในช่วงนี้</td></tr>`;
    h += `</tbody><tfoot><tr><td colspan="2">รวม</td>${shifts.map(s => `<td>${tot[s.key] || ''}</td>`).join('')}<td>${gCnt}</td><td class="m">${fmt(gAmt)}</td></tr></tfoot>`;
    $('sum').innerHTML = h;
    const rgTxt = rg === 'all' ? '' : ` (วันที่ ${from}–${to})`;
    $('sTitle').textContent = 'สรุปค่าตอบแทนเวรแพทย์นอกเวลาราชการ ' + label(k) + rgTxt;
    const [sy, sm] = k.split('-').map(Number), spk = sm === 1 ? key(sy - 1, 12) : key(sy, sm - 1);
    $('sNote').textContent = `เวรดึก: วันที่ 1 นับตามชื่อที่ยกมาจากเดือน ${label(spk)}${Object.keys(carry).length ? '' : ' (ยังไม่มีข้อมูล — กรอกที่หน้าเวรนอกเวลา)'} · ผู้อยู่เวรดึกของวันที่ ${last} นับเป็นค่าตอบแทนเดือนถัดไป` +
      (monthHasPeriod(k) ? ` · ช่วง 7 วันอันตราย: ${periodsText(k)} — ช่อง ER2 = ER เช้าคนที่ 2 (ไฟล์ Excel หลักฐานการจ่าย ER นับรวมให้) · ดึกวอร์ดคืนวันสุดท้ายของช่วงไม่นับเงิน` : '');
    const hol = m ? (m.holidays || []).filter(d => d >= from && d <= to).length : 0;
    $('kpis').innerHTML = [['รวมค่าตอบแทน', fmt(gAmt) + ' ฿'], ['จำนวนเวรทั้งหมด', gCnt], ['แพทย์ที่ขึ้นเวร', names.length + ' คน'], ['วันหยุดในช่วงนี้', hol + ' วัน']]
      .map(([a, b]) => `<div class="kpi"><span>${a}</span><b>${b}</b></div>`).join('');
    lastSum = { k, rgTxt, shifts, names, rows };
    await loadAut(k, m);
  }

  // ----- ชันสูตรพลิกศพระหว่างเวร ER (การเงินบันทึก · หักชั่วโมงเวร) -----
  let AUT = null; // { k, m, firstNight, list, dirty }
  const erShifts = () => activeShifts(AUT ? AUT.k : undefined).filter(PayExport.isEr);
  async function loadAut(k, m) {
    if (AUT && AUT.k === k && AUT.dirty) { AUT.m = m; drawAut(); return; }
    const firstNight = (S.cur && S.cur.month === k) ? S.prevNight : await prevMonthNight(k);
    AUT = { k, m, firstNight, list: JSON.parse(JSON.stringify((m && m.autopsy) || [])), dirty: false };
    drawAut();
  }
  function autWho(a) {
    const s = activeShifts(AUT.k).find(x => x.key === a.key), days = (AUT.m && AUT.m.days) || {}; if (!s) return '';
    if (WordExport.isNight(s)) return a.d == 1 ? ((AUT.firstNight || {})[s.key] || (days[0] || {})[s.key] || '') : ((days[a.d - 1] || {})[s.key] || '');
    return (days[a.d] || {})[s.key] || '';
  }
  function drawAut() {
    const box = $('autBox'); if (!AUT) return;
    box.classList.toggle('hidden', !AUT.m);
    if (!AUT.m) return;
    const A = AUT.list, sh = erShifts(), nd = nDays(AUT.k);
    const shName = s => [s.sub || s.group, s.label, s.time].filter(Boolean).join(' ');
    $('tAut').innerHTML = !A.length ? '<tr><td style="color:var(--mut)">ไม่มีรายการ</td></tr>' :
      '<tr><th style="width:110px">วันที่</th><th>เวร</th><th style="width:110px">ชั่วโมงชันสูตร</th><th>แพทย์เวร</th><th style="width:40px"></th></tr>' +
      A.map((a, i) => `<tr><td><select data-i="${i}" data-f="d">${Array.from({ length: nd }, (_, j) => `<option${+a.d === j + 1 ? ' selected' : ''}>${j + 1}</option>`).join('')}</select></td>
        <td><select data-i="${i}" data-f="key">${sh.map(s => `<option value="${s.key}"${a.key === s.key ? ' selected' : ''}>${esc(shName(s))}</option>`).join('')}</select></td>
        <td><input type="number" min="1" max="8" data-i="${i}" data-f="h" value="${a.h || 1}"></td>
        <td>${esc(autWho(a)) || '<span style="color:#b91c1c">ไม่มีแพทย์ในเวรนี้</span>'}</td>
        <td><button class="x" data-del="${i}">×</button></td></tr>`).join('');
    $('autSt').textContent = AUT.dirty ? '● ยังไม่บันทึก' : '';
    $('autSt').style.color = AUT.dirty ? '#b45309' : '';
  }
  const autDirty = () => { AUT.dirty = true; drawAut(); };
  $('tAut').onchange = e => { const t = e.target, i = t.dataset.i; if (i == null) return; const a = AUT.list[i], f = t.dataset.f; a[f] = f === 'key' ? t.value : f === 'd' ? Number(t.value) : Math.max(1, Math.min(8, Number(t.value) || 1)); autDirty(); };
  $('tAut').onclick = e => { const i = e.target.dataset.del; if (i == null) return; AUT.list.splice(+i, 1); autDirty(); };
  $('addAut').onclick = () => { const sh = erShifts(); if (!sh.length) return toast('ไม่มีเวร ER ในตั้งค่า'); AUT.list.push({ d: 1, key: (sh.find(s => s.key === 'EA') || sh[0]).key, h: 1 }); autDirty(); };
  $('btnSaveAut').onclick = () => run(async () => {
    if (!AUT || !AUT.m) return;
    const list = AUT.list.map(a => ({ d: Number(a.d), key: a.key, h: Number(a.h) || 1 })).sort((x, y) => x.d - y.d);
    const r = await api('saveAutopsy', { month: AUT.k, autopsy: list });
    AUT.list = r; AUT.dirty = false; AUT.m.autopsy = r;
    if (S.cur && S.cur.month === AUT.k) S.cur.autopsy = JSON.parse(JSON.stringify(r));
    drawAut(); toast('บันทึกรายการชันสูตร ' + label(AUT.k) + ' แล้ว');
  });
  $('btnSumCsv').onclick = () => run(async () => {
    if (!lastSum) return;
    // บันทึกผู้ export ก่อนดาวน์โหลด ถ้าบันทึกไม่ได้จะไม่ดาวน์โหลด
    await api('logExport', { what: 'สรุปค่าตอบแทนเวร ' + label(lastSum.k) });
    const { shifts, names, rows } = lastSum;
    const head = ['แพทย์'].concat(shifts.map(s => `${s.group} ${s.sub} ${s.label} (${s.rate})`.replace(/\s+/g, ' ').trim()), ['รวมเวร', 'รวมเงิน']);
    const lines = [head].concat(names.map(n => {
      let c = 0, a = 0; const cells = shifts.map(s => { const v = rows[n][s.key] || 0; c += v; a += v * s.rate; return v; });
      return [n].concat(cells, [c, a]);
    }));
    const csv = '﻿' + lines.map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    download(new Blob([csv], { type: 'text/csv' }), `สรุปค่าตอบแทนเวร_${label(lastSum.k)}.csv`);
  });

  // ===================== หลักฐานการจ่าย (Excel) =====================
  $('btnPayXlsx').onclick = () => run(async () => {
    if (!window.ExcelJS) throw new Error('โหลดไลบรารี Excel ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ต');
    const k = $('sMon').value;
    const m = (S.cur && S.cur.month === k) ? S.cur : await api('getMonth', { month: k });
    if (!m) throw new Error('ยังไม่มีตารางเวรเดือน ' + label(k));
    const firstNight = (S.cur && S.cur.month === k) ? S.prevNight : await prevMonthNight(k);
    const mm_ = Object.assign({}, m, { autopsy: (AUT && AUT.k === k) ? AUT.list : (m.autopsy || []) });
    const { wb, data } = PayExport.buildErPayWorkbook(window.ExcelJS, { settings: S.settings, month: mm_, firstNight, periodDays: periodDays(k) });
    const buf = await wb.xlsx.writeBuffer();
    const [y, mm] = k.split('-');
    download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `หลักฐานการจ่ายค่าตอบแทน_ER_${TH_M[mm - 1]}_${y}.xlsx`);
    const miss = data.people.filter(p => p.full === p.nick).map(p => p.nick);
    toast(`ดาวน์โหลดแล้ว รวม ${fmt(data.total)} บาท` + (miss.length ? ` · ยังไม่มีชื่อ-สกุลของ ${miss.join(', ')} (ตั้งค่า → รายชื่อแพทย์)` : '') + (S.dirty ? ' · ตารางยังไม่บันทึก' : '') + (AUT && AUT.dirty ? ' · รายการชันสูตรยังไม่บันทึก' : ''), miss.length ? 7000 : 3500);
  });

  // ===================== SETTINGS =====================
  let draft = null;
  $('stabs').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    document.querySelectorAll('#stabs button').forEach(x => x.classList.toggle('on', x === b));
    ['gen', 'doc', 'sh', 'rm', 'hol', 'pay'].forEach(t => $('st-' + t).classList.toggle('hidden', t !== b.dataset.t));
  };
  function renderSettings() {
    draft = JSON.parse(JSON.stringify(S.settings));
    $('setHosp').value = draft.hospital; $('setTitle').value = draft.title; $('setFont').value = draft.font || 'Sarabun';
    $('setHol').value = (draft.holidays || []).join('\n');
    $('setPer').value = (draft.periods || []).join('\n');
    $('setLvCol').value = draft.leaveCsvCol || 'AA';
    docRows = draft.doctors.map(n => Object.assign({ nick: n, full: '', pos: '' }, draft.doctorInfo[n] || {}, { nick: n }));
    drawDocs(); drawShifts(); drawRooms(); drawPay();
  }
  const PAY_IN = { payTitle: 'title', payProv: 'province', payDeka: 'deka', payFont: 'font' };
  function drawPay() {
    const p = draft.pay;
    Object.entries(PAY_IN).forEach(([id, f]) => $(id).value = p[f]);
    $('payChiefN').value = p.chief.name; $('payChiefP').value = p.chief.pos; $('payPayerN').value = p.payer.name; $('payPayerP').value = p.payer.pos;
  }
  function readPay() {
    const p = draft.pay;
    Object.entries(PAY_IN).forEach(([id, f]) => p[f] = $(id).value.trim());
    p.chief = { name: $('payChiefN').value.trim(), pos: $('payChiefP').value.trim() };
    p.payer = { name: $('payPayerN').value.trim(), pos: $('payPayerP').value.trim() };
    delete p.people;
  }
  const mv = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };
  // รายชื่อแพทย์: ชื่อในตาราง (สั้น) + ชื่อ-สกุล/ตำแหน่ง (ใช้ในแบบฟอร์มการเงิน)
  let docRows = [];
  const nickOf = full => String(full || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|พญ\.|นพ\.|ดร\.)\s*/, '').split(/\s+/)[0] || '';
  function drawDocs() {
    $('tDoc').innerHTML = '<tr><th style="width:40px">#</th><th style="width:150px">ชื่อในตาราง</th><th>ชื่อ-สกุล (เช่น น.ส.ใจดี  มีสุข)</th><th style="width:220px">ตำแหน่ง</th><th style="width:120px"></th></tr>' +
      docRows.map((r, i) => `<tr><td>${i + 1}</td>${['nick', 'full', 'pos'].map(f => `<td><input data-i="${i}" data-f="${f}" value="${esc(r[f])}"${f === 'nick' ? ' placeholder="เว้นว่าง = ใช้ชื่อต้น"' : ''}></td>`).join('')}<td><button class="btn ghost" data-up="${i}">↑</button> <button class="btn ghost" data-dn="${i}">↓</button> <button class="x" data-del="${i}">×</button></td></tr>`).join('');
  }
  $('tDoc').oninput = e => { const t = e.target, i = t.dataset.i; if (i != null) docRows[i][t.dataset.f] = t.value; };
  $('tDoc').addEventListener('change', e => { // พิมพ์ชื่อ-สกุลแล้วช่องชื่อในตารางว่าง → เติมชื่อต้นให้
    const t = e.target, i = t.dataset.i; if (i == null || t.dataset.f !== 'full' || docRows[i].nick.trim()) return;
    docRows[i].nick = nickOf(t.value); drawDocs();
  });
  $('tDoc').onclick = e => {
    const t = e.target.dataset;
    if (t.up != null) mv(docRows, +t.up, -1); else if (t.dn != null) mv(docRows, +t.dn, 1);
    else if (t.del != null) docRows.splice(+t.del, 1); else return;
    drawDocs();
  };
  $('addDoc').onclick = () => { docRows.push({ nick: '', full: '', pos: 'นายแพทย์ปฏิบัติการ' }); drawDocs(); const ins = $('tDoc').querySelectorAll('input[data-f=full]'); ins[ins.length - 1].focus(); };

  const SH_F = [['group', 'กลุ่ม'], ['sub', 'กลุ่มย่อย'], ['label', 'ช่วง'], ['time', 'เวลา'], ['rate', 'อัตรา (บาท)'], ['csvCol', 'คอลัมน์ CSV']];
  function drawShifts() {
    $('tSh').innerHTML = '<tr><th>#</th>' + SH_F.map(f => `<th>${f[1]}</th>`).join('') + '<th>ใช้งาน</th><th title="แสดงและจัดเวรได้เฉพาะวันในช่วง 7 วันอันตราย">เฉพาะ 7 วัน<br>อันตราย</th><th style="width:120px"></th></tr>' +
      draft.shifts.map((s, i) => `<tr><td>${i + 1}</td>${SH_F.map(([f]) => `<td><input data-i="${i}" data-f="${f}" value="${esc(s[f])}" ${f === 'rate' ? 'type="number" style="width:100px"' : ''}${f === 'csvCol' ? 'style="width:70px"' : ''}></td>`).join('')}
      <td style="text-align:center"><input type="checkbox" data-i="${i}" data-f="active" ${s.active !== false ? 'checked' : ''}></td>
      <td style="text-align:center"><input type="checkbox" data-i="${i}" data-f="period" ${s.period ? 'checked' : ''}></td>
      <td><button class="btn ghost" data-up="${i}">↑</button> <button class="btn ghost" data-dn="${i}">↓</button> <button class="x" data-del="${i}">×</button></td></tr>`).join('');
  }
  $('tSh').oninput = e => {
    const t = e.target, i = t.dataset.i, f = t.dataset.f; if (i == null) return;
    draft.shifts[i][f] = (f === 'active' || f === 'period') ? t.checked : f === 'rate' ? Number(t.value) : f === 'csvCol' ? t.value.trim().toUpperCase() : t.value;
  };
  $('tSh').onclick = e => {
    const t = e.target.dataset;
    if (t.up != null) mv(draft.shifts, +t.up, -1); else if (t.dn != null) mv(draft.shifts, +t.dn, 1);
    else if (t.del != null) { if (!confirm('ลบประเภทเวรนี้? ข้อมูลเวรประเภทนี้ในเดือนที่บันทึกไว้จะไม่แสดง (แนะนำให้ปิด "ใช้งาน" แทน)')) return; draft.shifts.splice(+t.del, 1); }
    else return;
    drawShifts();
  };
  $('addSh').onclick = () => { draft.shifts.push({ key: 'S' + Date.now().toString(36), group: '', sub: '', label: '', time: '', rate: 0, csvCol: '', active: true }); drawShifts(); };

  const RM_F = [['name', 'ชื่อย่อ'], ['room', 'ห้อง/ตำแหน่ง'], ['duty', 'หน้าที่'], ['fixed', 'แพทย์ประจำ'], ['colM', 'CSV เช้า'], ['colA', 'CSV บ่าย']];
  function drawRooms() {
    $('tRm').innerHTML = '<tr><th>#</th>' + RM_F.map(f => `<th>${f[1]}</th>`).join('') + '<th>ใช้งาน</th><th style="width:120px"></th></tr>' +
      draft.rooms.map((r, i) => `<tr><td>${i + 1}</td>${RM_F.map(([f]) => `<td><input data-i="${i}" data-f="${f}" value="${esc(r[f])}" ${/^col/.test(f) ? 'style="width:70px"' : ''}></td>`).join('')}
      <td style="text-align:center"><input type="checkbox" data-i="${i}" data-f="active" ${r.active !== false ? 'checked' : ''}></td>
      <td><button class="btn ghost" data-up="${i}">↑</button> <button class="btn ghost" data-dn="${i}">↓</button> <button class="x" data-del="${i}">×</button></td></tr>`).join('');
  }
  $('tRm').oninput = e => { const t = e.target, i = t.dataset.i, f = t.dataset.f; if (i == null) return; draft.rooms[i][f] = f === 'active' ? t.checked : /^col/.test(f) ? t.value.trim().toUpperCase() : t.value; };
  $('tRm').onclick = e => {
    const t = e.target.dataset;
    if (t.up != null) mv(draft.rooms, +t.up, -1); else if (t.dn != null) mv(draft.rooms, +t.dn, 1);
    else if (t.del != null) { if (!confirm('ลบห้องนี้? ข้อมูลเวรของห้องนี้ในเดือนที่บันทึกไว้จะไม่แสดง (แนะนำให้ปิด "ใช้งาน" แทน)')) return; draft.rooms.splice(+t.del, 1); }
    else return;
    drawRooms();
  };
  $('addRm').onclick = () => { draft.rooms.push({ k: 'R' + Date.now().toString(36), name: '', room: '', duty: '', colM: '', colA: '', active: true }); drawRooms(); };

  $('btnSaveSet').onclick = () => run(async () => {
    draft.leaveCsvCol = $('setLvCol').value.trim().toUpperCase() || 'AA';
    draft.hospital = $('setHosp').value.trim(); draft.title = $('setTitle').value.trim(); draft.font = $('setFont').value.trim() || 'Sarabun';
    draft.holidays = $('setHol').value.split('\n').map(s => s.trim()).filter(Boolean);
    const perL = $('setPer').value.split('\n').map(s => s.trim()).filter(Boolean), badP = perL.filter(l => !parsePeriod(l));
    if (badP.length) throw new Error('รูปแบบช่วง 7 วันอันตรายไม่ถูกต้อง: ' + badP[0] + ' (ใช้ เริ่ม|ถึง|ชื่อช่วง เช่น 2569-12-31|2570-01-03|ปีใหม่)');
    draft.periods = perL;
    docRows.forEach(r => { r.full = String(r.full || '').trim(); r.pos = String(r.pos || '').trim(); r.nick = String(r.nick || '').trim() || nickOf(r.full); });
    draft.doctors = [...new Set(docRows.map(r => r.nick).filter(Boolean))];
    docRows.filter(r => r.nick).forEach(r => draft.doctorInfo[r.nick] = { full: r.full, pos: r.pos });
    readPay();
    const r = await api('saveSettings', { settings: draft });
    S.settings = normSettings(r); renderAll(); toast('บันทึกการตั้งค่าแล้ว');
  });

  // ===================== USERS =====================
  let users = [];
  async function loadUsers() { await run(async () => { users = await api('listUsers'); drawUsers(); }); }
  function drawUsers() {
    $('tUsr').innerHTML = '<tr><th>อีเมล (Gmail)</th><th>ชื่อ</th><th style="width:150px">สิทธิ์</th><th>ใช้งาน</th><th></th></tr>' +
      users.map((u, i) => `<tr><td><input data-i="${i}" data-f="email" value="${esc(u.email)}"></td><td><input data-i="${i}" data-f="name" value="${esc(u.name)}"></td>
      <td><select data-i="${i}" data-f="role">${['admin', 'editor', 'viewer'].map(r => `<option value="${r}"${u.role === r ? ' selected' : ''}>${r} – ${ROLE_TH[r]}</option>`).join('')}</select></td>
      <td style="text-align:center"><input type="checkbox" data-i="${i}" data-f="active" ${u.active ? 'checked' : ''}></td><td><button class="x" data-del="${i}">×</button></td></tr>`).join('');
  }
  const usrIn = e => { const t = e.target, i = t.dataset.i; if (i == null) return; users[i][t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value.trim(); };
  $('tUsr').oninput = usrIn; $('tUsr').onchange = usrIn;
  $('tUsr').onclick = e => { if (e.target.dataset.del != null) { users.splice(+e.target.dataset.del, 1); drawUsers(); } };
  $('addUsr').onclick = () => { users.push({ email: '', name: '', role: 'viewer', active: true }); drawUsers(); };
  $('btnSaveUsr').onclick = () => run(async () => {
    users = users.filter(u => u.email).map(u => Object.assign(u, { email: u.email.toLowerCase() }));
    users = await api('saveUsers', { users }); drawUsers(); toast('บันทึกผู้ใช้งานแล้ว');
  });

  // ===================== defaults =====================
  function normSettings(s) {
    const d = DEFAULT_SETTINGS(); s = s || {};
    // v1.4.1: ช่วง 7 วันอันตรายใช้ช่อง OPD นอกเวลาเป็น ER เช้าคนที่ 2 → เอาเวร EM2 ที่ v1.4.0 เพิ่มไว้ออก
    const shifts = ((s.shifts && s.shifts.length) ? s.shifts : d.shifts).filter(x => !(x.key === 'EM2' && x.period))
      // v1.4.4: เปลี่ยนชื่อช่อง "OPD นอกเวลา" เป็น "ER2" (แสดงผลเท่านั้น — key/อัตรา/คอลัมน์เดิม)
      .map(x => (x.key === 'OPD' && String(x.group || '').trim() === 'OPD นอกเวลา') ? Object.assign({}, x, { group: 'ER2' }) : x);
    return { periods: Array.isArray(s.periods) ? s.periods : d.periods, hospital: s.hospital || d.hospital, title: s.title || d.title, font: s.font || 'Sarabun', doctors: s.doctors || d.doctors, shifts, rooms: (s.rooms && s.rooms.length) ? s.rooms.map(r => r.fixed === undefined ? Object.assign({}, r, { fixed: (d.rooms.find(x => x.k === r.k) || {}).fixed || '' }) : r) : d.rooms, leaveCsvCol: s.leaveCsvCol || 'AA', holidays: s.holidays || d.holidays, pay: PayExport.normPay(s.pay), doctorInfo: PayExport.normInfo(s) };
  }
  function DEFAULT_SETTINGS() {
    return {
      hospital: 'โรงพยาบาลร้องกวาง', title: 'ตารางเวรแพทย์นอกเวลาราชการ', font: 'Sarabun',
      doctors: ['แพทย์ A', 'แพทย์ B', 'แพทย์ C', 'แพทย์ D', 'แพทย์ E', 'แพทย์ F', 'แพทย์ G', 'แพทย์ H', 'แพทย์ I', 'แพทย์ J', 'แพทย์ K', 'แพทย์ L'],
      shifts: [
        { key: 'WM', group: 'แพทย์วอร์ด', sub: 'IPD/LR', label: 'เช้า', time: '8.30-16.30', rate: 1200, csvCol: 'T', active: true },
        { key: 'WA', group: 'แพทย์วอร์ด', sub: 'IPD/LR', label: 'บ่าย', time: '16.30-00.30', rate: 1200, csvCol: 'U', active: true },
        { key: 'WN', group: 'แพทย์วอร์ด', sub: 'IPD/LR', label: 'ดึก', time: '00.30-08.30', rate: 1200, csvCol: 'Z', active: true },
        { key: 'OPD', group: 'ER2', sub: '', label: '', time: '8.30-16.30', rate: 2200, csvCol: 'V', active: true },
        { key: 'EM', group: 'แพทย์เวร', sub: 'ER', label: 'เช้า', time: '8.30-16.30', rate: 2200, csvCol: 'W', active: true },
        { key: 'EA', group: 'แพทย์เวร', sub: 'ER', label: 'บ่าย', time: '16.30-00.30', rate: 2200, csvCol: 'X', active: true },
        { key: 'EN', group: 'แพทย์เวร', sub: 'ER', label: 'ดึก', time: '00.30-08.30', rate: 1200, csvCol: 'Y', active: true }
      ],
      periods: ['2569-12-31|2570-01-03|ปีใหม่'],
      rooms: DEFAULT_ROOMS(), leaveCsvCol: 'AA',
      holidays: ['01-01|วันขึ้นปีใหม่', '04-06|วันจักรี', '04-13|สงกรานต์', '04-14|สงกรานต์', '04-15|สงกรานต์', '05-01|วันแรงงาน', '05-04|วันฉัตรมงคล', '06-03|วันเฉลิมฯ พระราชินี', '07-28|วันเฉลิมฯ ร.10', '08-12|วันแม่แห่งชาติ', '10-13|วันนวมินทรมหาราช', '10-23|วันปิยมหาราช', '12-05|วันพ่อแห่งชาติ', '12-10|วันรัฐธรรมนูญ', '12-31|วันสิ้นปี', '2026-12-07|ชดเชยวันพ่อแห่งชาติ']
    };
  }
  function DEFAULT_ROOMS() {
    return [
      { k: 'ER', name: 'ER', room: 'ห้องอุบัติเหตุฉุกเฉิน', duty: 'ER/MC/1st Autopsy', fixed: 'แพทย์ A', colM: 'B', colA: 'C', active: true },
      { k: 'NCD1', name: 'NCD1', room: 'ห้องตรวจโรค 1', duty: 'NCD/HD/CAPD', fixed: 'แพทย์ B', colM: 'D', colA: 'E', active: true },
      { k: 'NCD2', name: 'NCD2', room: 'ห้องตรวจโรค 2', duty: 'NCD/ARV/TB/ConWard', fixed: 'แพทย์ C', colM: 'F', colA: 'G', active: true },
      { k: 'ARI', name: 'ARI', room: 'ARI', duty: 'ARI/OPD1', colM: 'H', colA: 'I', active: true },
      { k: 'OPD1', name: 'OPD1', room: 'ห้องตรวจโรค 4', duty: 'OPD1', colM: 'J', colA: 'K', active: true },
      { k: 'OPD2', name: 'OPD1', room: 'ห้องตรวจโรค 4', duty: 'OPD1 / AUDIT (บ่าย on call)', colM: 'L', colA: 'M', active: true },
      { k: 'OPD3', name: 'OPD1', room: 'ห้องตรวจโรค 5', duty: 'OPD1', colM: 'N', colA: 'O', active: true },
      { k: 'LR', name: 'LR/ER', room: 'วอร์ด (เสริม)', duty: 'LR/IPD/ER/OPD/2nd Autopsy', colM: 'P', colA: 'Q', active: true },
      { k: 'IPD', name: 'IPD', room: 'วอร์ด', duty: 'IPD', colM: 'R', colA: 'S', active: true }
    ];
  }
  const DEMO_SEED = {"month": "2569-12", "days": {"1": {"EA": "แพทย์ E", "EN": "แพทย์ E"}, "2": {"EA": "แพทย์ I", "EN": "แพทย์ I"}, "3": {"EA": "แพทย์ J", "EN": "แพทย์ J"}, "4": {"EA": "แพทย์ K", "EN": "แพทย์ K"}, "5": {"WM": "แพทย์ E", "WA": "แพทย์ E", "EM": "แพทย์ I", "EA": "แพทย์ I", "EN": "แพทย์ E"}, "6": {"WM": "แพทย์ H", "WA": "แพทย์ H", "EM": "แพทย์ J", "EA": "แพทย์ J", "EN": "แพทย์ H"}, "7": {"WM": "แพทย์ H", "WA": "แพทย์ H", "EM": "แพทย์ L", "EA": "แพทย์ L", "EN": "แพทย์ H"}, "8": {"EA": "แพทย์ I", "EN": "แพทย์ I"}, "9": {"EA": "แพทย์ E", "EN": "แพทย์ E"}, "10": {"WM": "แพทย์ H", "WA": "แพทย์ H", "EM": "แพทย์ L", "EA": "แพทย์ L", "EN": "แพทย์ H"}, "11": {"EA": "แพทย์ J", "EN": "แพทย์ J"}, "12": {"WM": "แพทย์ K", "WA": "แพทย์ K", "EM": "แพทย์ A", "EA": "แพทย์ A", "EN": "แพทย์ K"}, "13": {"WM": "แพทย์ K", "WA": "แพทย์ K", "EM": "แพทย์ E", "EA": "แพทย์ E", "EN": "แพทย์ K"}, "14": {"EA": "แพทย์ I", "EN": "แพทย์ I"}, "15": {"EA": "แพทย์ H", "EN": "แพทย์ H"}, "16": {"WM": "แพทย์ K", "WA": "แพทย์ K", "EM": "แพทย์ A", "EA": "แพทย์ A", "EN": "แพทย์ K"}, "17": {"EA": "แพทย์ J", "EN": "แพทย์ J"}, "18": {"EA": "แพทย์ H", "EN": "แพทย์ H"}, "19": {"WM": "แพทย์ I", "WA": "แพทย์ I", "EM": "แพทย์ E", "EA": "แพทย์ E", "EN": "แพทย์ I"}, "20": {"WM": "แพทย์ I", "WA": "แพทย์ I", "EM": "แพทย์ K", "EA": "แพทย์ K", "EN": "แพทย์ I"}, "21": {"EA": "แพทย์ J", "EN": "แพทย์ J"}, "22": {"EA": "แพทย์ E", "EN": "แพทย์ E"}, "23": {"EA": "แพทย์ H", "EN": "แพทย์ H"}, "24": {"EA": "แพทย์ I", "EN": "แพทย์ I"}, "25": {"EA": "แพทย์ K", "EN": "แพทย์ K"}, "26": {"WM": "แพทย์ J", "WA": "แพทย์ J", "EM": "แพทย์ A", "EA": "แพทย์ A", "EN": "แพทย์ J"}, "27": {"WM": "แพทย์ J", "WA": "แพทย์ J", "EM": "แพทย์ H", "EA": "แพทย์ H", "EN": "แพทย์ J"}, "28": {"EA": "แพทย์ E", "EN": "แพทย์ E"}, "29": {"EA": "แพทย์ I", "EN": "แพทย์ I"}, "30": {"EA": "แพทย์ K", "EN": "แพทย์ K"}, "31": {"WM": "แพทย์ J", "WA": "แพทย์ J", "WN": "แพทย์ J", "EM": "แพทย์ H", "EA": "แพทย์ H", "EN": "แพทย์ H"}}, "holidays": [5, 6, 7, 10, 12, 13, 16, 19, 20, 26, 27, 31], "note": "ANC : แพทย์ H", "dayDays": {"1": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_A": "แพทย์ D", "OPD1_M": "แพทย์ E", "OPD1_A": "แพทย์ E", "OPD2_M": "แพทย์ F", "OPD2_A": "แพทย์ F", "OPD3_M": "แพทย์ G", "OPD3_A": "แพทย์ G", "LR_M": "แพทย์ H", "LR_A": "แพทย์ H", "IPD_M": "แพทย์ E", "IPD_A": "แพทย์ E"}, "2": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_M": "แพทย์ D", "OPD1_M": "แพทย์ E", "OPD1_A": "แพทย์ E", "OPD2_M": "แพทย์ F", "OPD2_A": "แพทย์ F", "OPD3_M": "แพทย์ G", "OPD3_A": "แพทย์ G", "LR_M": "แพทย์ H", "LR_A": "แพทย์ H", "IPD_M": "แพทย์ E", "IPD_A": "แพทย์ E"}, "3": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_A": "แพทย์ D", "OPD1_M": "แพทย์ E", "OPD1_A": "แพทย์ E", "OPD2_M": "แพทย์ F", "OPD2_A": "แพทย์ F", "OPD3_M": "แพทย์ G", "OPD3_A": "แพทย์ G", "IPD_M": "แพทย์ E", "IPD_A": "แพทย์ E"}, "4": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "OPD1_M": "แพทย์ E", "OPD1_A": "แพทย์ E", "OPD2_M": "แพทย์ F", "OPD2_A": "แพทย์ F", "OPD3_M": "แพทย์ G", "OPD3_A": "แพทย์ G", "IPD_M": "แพทย์ E", "IPD_A": "แพทย์ E"}, "8": {"ER_M": "แพทย์ E", "ER_A": "แพทย์ E", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_A": "แพทย์ D", "OPD1_M": "แพทย์ J", "OPD1_A": "แพทย์ J", "OPD3_M": "แพทย์ I", "OPD3_A": "แพทย์ I", "LR_M": "แพทย์ K", "LR_A": "แพทย์ K", "IPD_M": "แพทย์ H", "IPD_A": "แพทย์ H"}, "9": {"ER_M": "แพทย์ K", "ER_A": "แพทย์ K", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_M": "แพทย์ D", "OPD1_M": "แพทย์ J", "OPD1_A": "แพทย์ J", "OPD2_M": "แพทย์ E", "OPD2_A": "แพทย์ E", "OPD3_M": "แพทย์ I", "OPD3_A": "แพทย์ I", "IPD_M": "แพทย์ H", "IPD_A": "แพทย์ H"}, "11": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_M": "แพทย์ D", "OPD1_M": "แพทย์ J", "OPD1_A": "แพทย์ J", "OPD2_M": "แพทย์ E", "OPD2_A": "แพทย์ E", "OPD3_M": "แพทย์ I", "OPD3_A": "แพทย์ I", "LR_M": "แพทย์ K", "LR_A": "แพทย์ K", "IPD_M": "แพทย์ H", "IPD_A": "แพทย์ H"}, "14": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_M": "แพทย์ D", "OPD1_M": "แพทย์ I", "OPD1_A": "แพทย์ I", "OPD2_M": "แพทย์ H", "OPD2_A": "แพทย์ H", "OPD3_M": "แพทย์ E", "OPD3_A": "แพทย์ E", "LR_M": "แพทย์ J", "LR_A": "แพทย์ J", "IPD_M": "แพทย์ K", "IPD_A": "แพทย์ K"}, "15": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_A": "แพทย์ D", "OPD1_M": "แพทย์ I", "OPD1_A": "แพทย์ I", "OPD2_M": "แพทย์ H", "OPD2_A": "แพทย์ H", "OPD3_M": "แพทย์ E", "OPD3_A": "แพทย์ E", "LR_M": "แพทย์ J", "LR_A": "แพทย์ J", "IPD_M": "แพทย์ K", "IPD_A": "แพทย์ K"}, "17": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_A": "แพทย์ D", "OPD1_M": "แพทย์ I", "OPD1_A": "แพทย์ I", "OPD2_M": "แพทย์ H", "OPD2_A": "แพทย์ H", "OPD3_M": "แพทย์ E", "OPD3_A": "แพทย์ E", "LR_M": "แพทย์ J", "LR_A": "แพทย์ J", "IPD_M": "แพทย์ K", "IPD_A": "แพทย์ K"}, "18": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "OPD1_M": "แพทย์ I", "OPD1_A": "แพทย์ I", "OPD2_M": "แพทย์ H", "OPD2_A": "แพทย์ H", "OPD3_M": "แพทย์ E", "OPD3_A": "แพทย์ E", "LR_M": "แพทย์ J", "LR_A": "แพทย์ J", "IPD_M": "แพทย์ K", "IPD_A": "แพทย์ K"}, "21": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_M": "แพทย์ D", "OPD1_M": "แพทย์ E", "OPD1_A": "แพทย์ E", "OPD2_M": "แพทย์ K", "OPD2_A": "แพทย์ K", "OPD3_M": "แพทย์ J", "OPD3_A": "แพทย์ J", "IPD_M": "แพทย์ I", "IPD_A": "แพทย์ I"}, "22": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_A": "แพทย์ D", "OPD1_M": "แพทย์ E", "OPD1_A": "แพทย์ E", "OPD2_M": "แพทย์ K", "OPD2_A": "แพทย์ K", "OPD3_M": "แพทย์ J", "OPD3_A": "แพทย์ J", "IPD_M": "แพทย์ I", "IPD_A": "แพทย์ I"}, "23": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_M": "แพทย์ D", "OPD1_M": "แพทย์ E", "OPD1_A": "แพทย์ E", "OPD2_M": "แพทย์ K", "OPD2_A": "แพทย์ K", "OPD3_M": "แพทย์ J", "OPD3_A": "แพทย์ J", "LR_M": "แพทย์ H", "LR_A": "แพทย์ H", "IPD_M": "แพทย์ I", "IPD_A": "แพทย์ I"}, "24": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_A": "แพทย์ D", "OPD1_M": "แพทย์ E", "OPD1_A": "แพทย์ E", "OPD2_M": "แพทย์ K", "OPD2_A": "แพทย์ K", "OPD3_M": "แพทย์ J", "OPD3_A": "แพทย์ J", "LR_M": "แพทย์ H", "LR_A": "แพทย์ H", "IPD_M": "แพทย์ I", "IPD_A": "แพทย์ I"}, "25": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_M": "แพทย์ D", "OPD1_M": "แพทย์ E", "OPD1_A": "แพทย์ E", "OPD2_M": "แพทย์ K", "OPD2_A": "แพทย์ K", "OPD3_M": "แพทย์ J", "OPD3_A": "แพทย์ J", "LR_M": "แพทย์ H", "LR_A": "แพทย์ H", "IPD_M": "แพทย์ I", "IPD_A": "แพทย์ I"}, "28": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_M": "แพทย์ D", "OPD1_M": "แพทย์ K", "OPD1_A": "แพทย์ K", "OPD2_M": "แพทย์ I", "OPD2_A": "แพทย์ I", "OPD3_M": "แพทย์ H", "OPD3_A": "แพทย์ H", "LR_M": "แพทย์ E", "LR_A": "แพทย์ E", "IPD_M": "แพทย์ J", "IPD_A": "แพทย์ J"}, "29": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_A": "แพทย์ D", "OPD1_M": "แพทย์ K", "OPD1_A": "แพทย์ K", "OPD2_M": "แพทย์ I", "OPD2_A": "แพทย์ I", "OPD3_M": "แพทย์ H", "OPD3_A": "แพทย์ H", "LR_M": "แพทย์ E", "LR_A": "แพทย์ E", "IPD_M": "แพทย์ J", "IPD_A": "แพทย์ J"}, "30": {"ER_M": "แพทย์ A", "ER_A": "แพทย์ A", "NCD1_M": "แพทย์ B", "NCD1_A": "แพทย์ B", "NCD2_M": "แพทย์ C", "NCD2_A": "แพทย์ C", "ARI_M": "แพทย์ D", "OPD1_M": "แพทย์ K", "OPD1_A": "แพทย์ K", "OPD2_M": "แพทย์ I", "OPD2_A": "แพทย์ I", "OPD3_M": "แพทย์ H", "OPD3_A": "แพทย์ H", "LR_M": "แพทย์ E", "LR_A": "แพทย์ E", "IPD_M": "แพทย์ J", "IPD_A": "แพทย์ J"}}, "leave": {"แพทย์ E": [2], "แพทย์ H": [3, 4, 21, 22, 24, 25], "แพทย์ A": [5, 6, 7, 8, 9, 19]}};

  window.addEventListener('beforeunload', e => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
  window.addEventListener('hashchange', () => { const p = location.hash.slice(1); if (p && p !== S.page && S.auth && S.settings) go(p); });
  boot();
})();
