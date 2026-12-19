/**
 * ตารางเวรแพทย์นอกเวลาราชการ — Backend API (Google Apps Script)
 * หน้าเว็บอยู่บน GitHub Pages / เรียก API นี้ด้วย fetch (POST, text/plain)
 * เข้าใช้ด้วย Gmail + OTP (session 4 ชั่วโมง)
 *
 * วิธีติดตั้ง: ดู README.md
 */
const APP_VERSION = 'v1.2.2';   // v1.2.2: ส่งเมลในชื่อ noreply@pscloudlab.com · v1.2.1: ส่ง log OTP เข้า OTP Monitor
const SESSION_HOURS = 4;
const OTP_MINUTES = 10;
const OTP_MAX_TRY = 5;
const MAIL_SENDER_NAME = 'ตารางเวรแพทย์ รพ.ร้องกวาง';

// ===== ตั้งค่าครั้งแรก: แก้อีเมลผู้ดูแลระบบ แล้วกด Run ฟังก์ชัน setup() 1 ครั้ง =====
const FIRST_ADMIN_EMAIL = 'ใส่อีเมลผู้ดูแล@gmail.com';
const FIRST_ADMIN_NAME = 'ผู้ดูแลระบบ';

const SH = { USERS: 'Users', SETTINGS: 'Settings', MONTHS: 'Months', LOG: 'Log' };

const DEFAULT_SETTINGS = {
  hospital: 'โรงพยาบาลร้องกวาง',
  title: 'ตารางเวรแพทย์นอกเวลาราชการ',
  doctors: ['แพทย์ A', 'แพทย์ B', 'แพทย์ C', 'แพทย์ D', 'แพทย์ E', 'แพทย์ F', 'แพทย์ G', 'แพทย์ H', 'แพทย์ I', 'แพทย์ J', 'แพทย์ K', 'แพทย์ L'],
  shifts: [
    { key: 'WM', group: 'แพทย์วอร์ด', sub: 'IPD/LR', label: 'เช้า', time: '8.30-16.30', rate: 1200, csvCol: 'T', active: true },
    { key: 'WA', group: 'แพทย์วอร์ด', sub: 'IPD/LR', label: 'บ่าย', time: '16.30-00.30', rate: 1200, csvCol: 'U', active: true },
    { key: 'WN', group: 'แพทย์วอร์ด', sub: 'IPD/LR', label: 'ดึก', time: '00.30-08.30', rate: 1200, csvCol: 'Z', active: true },
    { key: 'OPD', group: 'OPD นอกเวลา', sub: '', label: '', time: '8.30-16.30', rate: 2200, csvCol: 'V', active: true },
    { key: 'EM', group: 'แพทย์เวร', sub: 'ER', label: 'เช้า', time: '8.30-16.30', rate: 2200, csvCol: 'W', active: true },
    { key: 'EA', group: 'แพทย์เวร', sub: 'ER', label: 'บ่าย', time: '16.30-00.30', rate: 2200, csvCol: 'X', active: true },
    { key: 'EN', group: 'แพทย์เวร', sub: 'ER', label: 'ดึก', time: '00.30-08.30', rate: 1200, csvCol: 'Y', active: true }
  ],
  // MM-DD = ทุกปี, YYYY-MM-DD (ค.ศ.) = เฉพาะปี
  holidays: [
    '01-01|วันขึ้นปีใหม่', '04-06|วันจักรี', '04-13|สงกรานต์', '04-14|สงกรานต์', '04-15|สงกรานต์',
    '05-01|วันแรงงาน', '05-04|วันฉัตรมงคล', '06-03|วันเฉลิมฯ พระราชินี', '07-28|วันเฉลิมฯ ร.10',
    '08-12|วันแม่แห่งชาติ', '10-13|วันนวมินทรมหาราช', '10-23|วันปิยมหาราช', '12-05|วันพ่อแห่งชาติ',
    '12-10|วันรัฐธรรมนูญ', '12-31|วันสิ้นปี', '2026-12-07|ชดเชยวันพ่อแห่งชาติ'
  ]
};

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const mk = (name, head) => {
    let s = ss.getSheetByName(name);
    if (!s) { s = ss.insertSheet(name); s.appendRow(head); s.setFrozenRows(1); }
    return s;
  };
  const u = mk(SH.USERS, ['email', 'name', 'role', 'active']);
  mk(SH.SETTINGS, ['key', 'value']);
  mk(SH.MONTHS, ['month', 'data', 'updatedBy', 'updatedAt']).getRange('A:A').setNumberFormat('@'); // กัน Sheets แปลง 2569-12 เป็นวันที่
  mk(SH.LOG, ['time', 'email', 'action', 'detail']);
  if (u.getLastRow() < 2) u.appendRow([FIRST_ADMIN_EMAIL.toLowerCase(), FIRST_ADMIN_NAME, 'admin', true]);
  if (!getSetting_('settings')) setSetting_('settings', DEFAULT_SETTINGS);
  return 'setup done';
}

// ===================== HTTP =====================
function doGet() {
  return json_({ ok: true, app: 'duty-roster-api', version: APP_VERSION });
}

function doPost(e) {
  let req = {};
  try {
    req = JSON.parse(e.postData.contents || '{}');
    const pub = { requestOtp, verifyOtp, ping: () => ({ version: APP_VERSION }) };
    if (pub[req.action]) return json_({ ok: true, data: pub[req.action](req) });

    const user = auth_(req.token);
    const priv = {
      me: () => user,
      logout: () => { CacheService.getScriptCache().remove('s_' + req.token); return true; },
      init: () => ({ settings: getSettings_(), months: listMonths_(), user }),
      getMonth: () => getMonth_(req.month),
      saveMonth: () => { need_(user, ['admin', 'editor']); return saveMonth_(req.data, req.baseUpdatedAt, user); },
      saveAutopsy: () => saveAutopsy_(req.month, req.autopsy, user), // ทุกบทบาท (การเงิน = viewer)
      deleteMonth: () => { need_(user, ['admin']); return deleteMonth_(req.month, user); },
      saveSettings: () => { need_(user, ['admin']); setSetting_('settings', req.settings); log_(user.email, 'saveSettings', ''); return getSettings_(); },
      listUsers: () => { need_(user, ['admin']); return listUsers_(); },
      saveUsers: () => { need_(user, ['admin']); return saveUsers_(req.users, user); },
      // บันทึกว่าใคร export ไฟล์ (ดูได้ที่ชีต Log)
      logExport: () => { log_(user.email, 'exportCsv', String(req.what || '').slice(0, 200)); return true; }
    };
    if (!priv[req.action]) throw new Error('ไม่รู้จักคำสั่ง ' + req.action);
    return json_({ ok: true, data: priv[req.action]() });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err), code: err.code || '' });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ===================== AUTH (Gmail + OTP) =====================
function requestOtp(req) {
  const email = String(req.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('รูปแบบอีเมลไม่ถูกต้อง');
  const user = findUser_(email);
  if (!user) throw new Error('อีเมลนี้ยังไม่มีสิทธิ์ใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
  const cache = CacheService.getScriptCache();
  if (cache.get('cd_' + email)) throw new Error('ขอรหัสได้อีกครั้งใน 60 วินาที');
  const code = String(Math.floor(100000 + Math.random() * 900000));
  cache.put('otp_' + email, JSON.stringify({ code, tries: 0 }), OTP_MINUTES * 60);
  cache.put('cd_' + email, '1', 60);
  otpSendEmail_({
    to: email,
    name: MAIL_SENDER_NAME,
    subject: 'รหัส OTP เข้าระบบตารางเวรแพทย์: ' + code,
    htmlBody: '<div style="font-family:sans-serif;font-size:15px">รหัสเข้าระบบตารางเวรแพทย์ของคุณคือ' +
      '<div style="font-size:30px;font-weight:bold;letter-spacing:6px;color:#1d4ed8;margin:12px 0">' + code + '</div>' +
      'รหัสใช้ได้ ' + OTP_MINUTES + ' นาที — หากไม่ได้ขอรหัสนี้ ไม่ต้องดำเนินการใด ๆ</div>'
  });
  log_(email, 'requestOtp', '');
  return { sent: true, minutes: OTP_MINUTES };
}

function verifyOtp(req) {
  const email = String(req.email || '').trim().toLowerCase();
  const cache = CacheService.getScriptCache();
  const raw = cache.get('otp_' + email);
  if (!raw) throw new Error('รหัสหมดอายุ กรุณาขอรหัสใหม่');
  const o = JSON.parse(raw);
  if (o.tries >= OTP_MAX_TRY) { cache.remove('otp_' + email); throw new Error('ใส่รหัสผิดเกินกำหนด กรุณาขอรหัสใหม่'); }
  if (String(req.code).trim() !== o.code) {
    o.tries++; cache.put('otp_' + email, JSON.stringify(o), OTP_MINUTES * 60);
    throw new Error('รหัสไม่ถูกต้อง (เหลือ ' + (OTP_MAX_TRY - o.tries) + ' ครั้ง)');
  }
  cache.remove('otp_' + email);
  const user = findUser_(email);
  if (!user) throw new Error('ไม่มีสิทธิ์ใช้งาน');
  const token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  cache.put('s_' + token, JSON.stringify(user), SESSION_HOURS * 3600);
  log_(email, 'login', '');
  return { token, user, expiresAt: Date.now() + SESSION_HOURS * 3600 * 1000 };
}

function auth_(token) {
  const raw = token && CacheService.getScriptCache().get('s_' + token);
  if (!raw) { const e = new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'); e.code = 'AUTH'; throw e; }
  return JSON.parse(raw);
}

function need_(user, roles) {
  if (roles.indexOf(user.role) < 0) throw new Error('สิทธิ์ของคุณไม่สามารถทำรายการนี้ได้');
}

function findUser_(email) {
  return listUsers_().find(u => u.email === email && u.active) || null;
}

function listUsers_() {
  const s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.USERS);
  const v = s.getDataRange().getValues().slice(1);
  return v.filter(r => r[0]).map(r => ({
    email: String(r[0]).trim().toLowerCase(), name: String(r[1] || ''), role: String(r[2] || 'viewer'),
    active: r[3] === true || String(r[3]).toUpperCase() === 'TRUE'
  }));
}

function saveUsers_(users, by) {
  if (!users.some(u => u.role === 'admin' && u.active)) throw new Error('ต้องมีผู้ดูแลระบบ (admin) อย่างน้อย 1 คน');
  const s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.USERS);
  const rows = users.filter(u => u.email).map(u => [String(u.email).trim().toLowerCase(), u.name || '', u.role || 'viewer', !!u.active]);
  if (s.getLastRow() > 1) s.getRange(2, 1, s.getLastRow() - 1, 4).clearContent();
  if (rows.length) s.getRange(2, 1, rows.length, 4).setValues(rows);
  log_(by.email, 'saveUsers', rows.length + ' users');
  return listUsers_();
}

// ===================== DATA =====================
function getSetting_(key) {
  const s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.SETTINGS);
  const v = s.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) if (v[i][0] === key) return JSON.parse(v[i][1]);
  return null;
}

function setSetting_(key, val) {
  const s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.SETTINGS);
  const v = s.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) if (v[i][0] === key) { s.getRange(i + 1, 2).setValue(JSON.stringify(val)); return; }
  s.appendRow([key, JSON.stringify(val)]);
}

function getSettings_() { return getSetting_('settings') || DEFAULT_SETTINGS; }

// Sheets อาจแปลง "2569-12" เป็นวันที่ → อ่านกลับเป็น key เดิมเสมอ
function keyOf_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'yyyy-MM');
  return String(v || '').trim().replace(/^'/, '');
}

// คืนแถวล่าสุดของเดือนนั้น (+ รายการแถวซ้ำ)
function monthRow_(month) {
  const s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.MONTHS);
  const v = s.getDataRange().getValues();
  const rows = [];
  for (let i = 1; i < v.length; i++) if (keyOf_(v[i][0]) === month) rows.push(i + 1);
  if (!rows.length) return { s, row: 0, dups: [] };
  const last = rows[rows.length - 1];
  return { s, row: last, v: v[last - 1], dups: rows.slice(0, -1) };
}

function listMonths_() {
  const s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.MONTHS);
  const map = {};
  s.getDataRange().getValues().slice(1).filter(r => r[0]).forEach(r => {
    const k = keyOf_(r[0]);
    map[k] = { month: k, updatedBy: r[2], updatedAt: r[3] ? new Date(r[3]).getTime() : 0 };
  });
  return Object.keys(map).sort().map(k => map[k]);
}

function getMonth_(month) {
  const m = monthRow_(String(month));
  if (!m.row) return null;
  const d = JSON.parse(m.v[1]);
  d.updatedBy = m.v[2]; d.updatedAt = m.v[3] ? new Date(m.v[3]).getTime() : 0;
  return d;
}

function saveMonth_(data, baseUpdatedAt, user) {
  if (!data || !/^\d{4}-\d{2}$/.test(data.month)) throw new Error('ข้อมูลเดือนไม่ถูกต้อง');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const m = monthRow_(data.month);
    if (m.row && baseUpdatedAt && m.v[3] && new Date(m.v[3]).getTime() !== Number(baseUpdatedAt)) {
      throw new Error('มีผู้อื่นแก้ไขเดือนนี้ไปก่อนแล้ว (' + m.v[2] + ') กรุณาโหลดข้อมูลใหม่');
    }
    const clean = { month: data.month, days: data.days || {}, dayDays: data.dayDays || {}, leave: data.leave || {}, pool: data.pool || [], holidays: data.holidays || [], note: data.note || '', autopsy: [] };
    if (m.row) { try { clean.autopsy = JSON.parse(m.v[1]).autopsy || []; } catch (e) { } } // ชันสูตรบันทึกแยก (saveAutopsy) ไม่ให้ตารางเวรทับ
    const now = new Date();
    const row = ["'" + data.month, JSON.stringify(clean), user.email, now];
    if (m.row) {
      m.s.getRange(m.row, 1, 1, 4).setValues([row]);
      m.dups.slice().reverse().forEach(r => m.s.deleteRow(r)); // ลบแถวซ้ำเก่า
    } else m.s.appendRow(row);
    log_(user.email, 'saveMonth', data.month);
    clean.updatedBy = user.email; clean.updatedAt = now.getTime();
    return clean;
  } finally { lock.releaseLock(); }
}

// การเงินบันทึกรายการชันสูตร: แก้เฉพาะ autopsy ไม่เปลี่ยน updatedAt (ไม่ชนกับคนจัดตาราง)
function saveAutopsy_(month, list, user) {
  month = String(month || '');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const m = monthRow_(month);
    if (!m.row) throw new Error('ยังไม่มีตารางเวรเดือนนี้');
    const d = JSON.parse(m.v[1]);
    d.autopsy = (Array.isArray(list) ? list : []).map(a => ({ d: Number(a.d), key: String(a.key || ''), h: Math.max(1, Math.min(8, Number(a.h) || 1)) }))
      .filter(a => a.d >= 1 && a.d <= 31 && a.key);
    m.s.getRange(m.row, 2).setValue(JSON.stringify(d));
    log_(user.email, 'saveAutopsy', month + ' (' + d.autopsy.length + ')');
    return d.autopsy;
  } finally { lock.releaseLock(); }
}

function deleteMonth_(month, user) {
  const m = monthRow_(String(month));
  if (m.row) m.dups.concat([m.row]).sort((a, b) => b - a).forEach(r => m.s.deleteRow(r));
  log_(user.email, 'deleteMonth', month);
  return true;
}

function log_(email, action, detail) {
  try {
    SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.LOG).appendRow([new Date(), email, action, detail]);
  } catch (e) { }
}

/* ===== OTP Monitor v1 — บันทึกการส่ง OTP ลงชีต "OTP Monitor" (ชีตเปิดได้เฉพาะเจ้าของ) =====
 * ใช้ otpSendEmail_(...) แทน MailApp.sendEmail(...) เฉพาะจุดที่ส่งรหัส OTP (อาร์กิวเมนต์เหมือนกันทุกอย่าง)
 * ถ้าบันทึก log ไม่สำเร็จ OTP ยังส่งตามปกติ · หลังวางโค้ดครั้งแรก ให้รัน otpMonitorTest 1 ครั้งเพื่อกดอนุญาตสิทธิ์ */
const OTP_MON = { sheetId: '1gNdu-DP1LwM6Kui4dQOPzCvQBOvHOSagKPGkVmsxLZw', app: 'DoctorRoster (ตารางเวรแพทย์)' };
function otpSendEmail_(a, b, c, d) {
  const to = (a && typeof a === 'object') ? a.to : a;
  try {
    if (d !== undefined) sendMail_(a, b, c, d);
    else if (b !== undefined) sendMail_(a, b, c);
    else sendMail_(a);
  } catch (e) { otpLog_(to, false); throw e; }
  otpLog_(to, true);
}
function otpLog_(to, ok) {
  try {
    const s = String(to || ''), i = s.indexOf('@');
    const masked = i < 1 ? '***' : s.slice(0, 1) + '***' + s.slice(i);
    let remaining = '', sender = '';
    try { remaining = MailApp.getRemainingDailyQuota(); } catch (e) {}
    try { sender = Session.getEffectiveUser().getEmail(); } catch (e) {}
    SpreadsheetApp.openById(OTP_MON.sheetId).getSheetByName('Log')
      .appendRow([new Date(), OTP_MON.app, sender, masked, ok ? 'OK' : 'FAIL', remaining]);
  } catch (e) { console.warn('OTP Monitor: บันทึก log ไม่สำเร็จ ' + e); }
}
/** รันจาก editor 1 ครั้ง: ขอสิทธิ์และตรวจว่าเข้าชีต OTP Monitor ได้ (ไม่เขียนข้อมูล) */
function otpMonitorTest() {
  const name = SpreadsheetApp.openById(OTP_MON.sheetId).getName();
  Logger.log('เข้าชีต ' + name + ' ได้ · บัญชี ' + Session.getEffectiveUser().getEmail() + ' · โควตาเหลือ ' + MailApp.getRemainingDailyQuota());
}

/* ===== ส่งเมลในชื่อ noreply@pscloudlab.com (18 ธ.ค. 2569) =====
 * ใช้ sendMail_(...) แทน MailApp.sendEmail(...) (อาร์กิวเมนต์เหมือนกันทุกแบบ)
 * ส่งผ่าน GmailApp ในชื่อ noreply ถ้าบัญชีที่รันสคริปต์ตั้ง "Send mail as" ไว้แล้ว ไม่งั้นส่งจากบัญชีเดิมตามปกติ */
const MAIL_FROM = 'noreply@pscloudlab.com';
const MAIL_FROM_NAME = 'รพ.ร้องกวาง (ไม่ต้องตอบกลับ)';
function sendMail_(a, b, c, d) {
  let to, subject, body, opt = {};
  if (a && typeof a === 'object') {
    to = a.to; subject = a.subject || ''; body = a.body || '';
    ['cc', 'bcc', 'htmlBody', 'attachments', 'inlineImages', 'replyTo'].forEach(k => { if (a[k] !== undefined) opt[k] = a[k]; });
    if (!body && a.htmlBody) body = String(a.htmlBody).replace(/<br\s*\/?>|<\/(p|div|li|tr)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim();
  } else {
    to = a; subject = b || ''; body = c || '';
    Object.keys(d || {}).forEach(k => { opt[k] = d[k]; });
  }
  delete opt.noReply; delete opt.from;
  opt.name = MAIL_FROM_NAME;
  let aliases = [];
  try { aliases = GmailApp.getAliases(); } catch (e) { console.warn('อ่าน alias ไม่ได้ ' + e); }
  if (aliases.indexOf(MAIL_FROM) >= 0) opt.from = MAIL_FROM;
  else console.warn('บัญชีนี้ยังไม่มี Send mail as ' + MAIL_FROM + ' — ส่งจากบัญชีเดิม');
  GmailApp.sendEmail(to, subject, body, opt);
}
/** รันจาก editor 1 ครั้งหลังวางโค้ด: กดอนุญาตสิทธิ์ Gmail แล้วส่งเมลทดสอบถึงเจ้าของสคริปต์ */
function noreplyTest() {
  const me = Session.getEffectiveUser().getEmail();
  const ok = GmailApp.getAliases().indexOf(MAIL_FROM) >= 0;
  sendMail_(me, 'ทดสอบเมล noreply · DoctorRoster', 'ถ้าเมลนี้แสดงผู้ส่งเป็น ' + MAIL_FROM + ' แปลว่า DoctorRoster ส่งเมลในชื่อใหม่ได้แล้ว');
  Logger.log((ok ? 'ส่งในชื่อ ' + MAIL_FROM : 'ยังไม่มี Send mail as ' + MAIL_FROM + ' ส่งจากบัญชีเดิม') + ' ถึง ' + me);
}
