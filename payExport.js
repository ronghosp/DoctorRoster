/* หลักฐานการจ่ายเงินค่าตอบแทนการปฏิบัติงานนอกเวลาราชการ (ER) → Excel (.xlsx) สำหรับงานการเงินพิมพ์
 * ใช้ได้ทั้งในเบราว์เซอร์ (window.ExcelJS) และ Node (ทดสอบ)
 * กติกา: เวร ER เช้า/บ่าย ลงวันที่ของเวรนั้น · เวรดึก 00.30-08.30 ลงวันที่ที่เวรเกิดจริง (= เวรดึกที่บันทึกไว้ของวันก่อนหน้า)
 *        ทำ 2 เวรในวันเดียว = "//" · วันปกติ/วันหยุด ตามวันหยุดของเดือนในระบบ
 *        ชันสูตรพลิกศพระหว่างเวร (month.autopsy) = หักชั่วโมงออกจากเวรนั้น (เบิกค่าชันสูตรแยกรายการ) → เครื่องหมาย "/*"
 *        เวรนั้นไม่นับในวันปกติ/วันหยุด แต่ไปลงช่อง "ชั่วโมง" = 8 − ชั่วโมงชันสูตร
 *        จำนวนเงิน = (วันปกติ + วันหยุด) × อัตรา + ชั่วโมง × (อัตรา ÷ 8)
 */
(function (root) {
  const TH_M = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const isNight = s => /^0?0[.:]?30/.test(String(s.time || '').trim());
  const isEr = s => s.active !== false && (s.sub === 'ER' || /(^|\s)ER(\s|$)/.test(s.group || ''));

  const DEFAULT_PAY = () => ({
    title: 'หลักฐานการจ่ายเงินค่าตอบแทนการปฏิบัติงานนอกเวลาราชการ',
    province: 'แพร่', deka: 'พร.0033.305/', font: 'TH SarabunPSK',
    chief: { name: 'นายวิทวัส  จันใจวงค์', pos: 'นายแพทย์ปฏิบัติการ' },
    payer: { name: 'นางทิพากร  ได้พร', pos: 'เจ้าพนักงานการเงินและบัญชีชำนาญงาน' },
    people: [
      { nick: 'พิม', full: 'น.ส.พิมพ์ชนก  สุนทร', pos: 'นายแพทย์ชำนาญการพิเศษ' },
      { nick: 'พสิษฐ์', full: 'นายพสิษฐ์  เนตรอาภา', pos: 'นายแพทย์ชำนาญการ' },
      { nick: 'วิทวัส', full: 'นายวิทวัส  จันใจวงค์', pos: 'นายแพทย์ปฏิบัติการ' },
      { nick: 'ภาณุวัฒน์', full: 'นายภาณุวัฒน์  พรมชัย', pos: 'นายแพทย์ปฏิบัติการ' },
      { nick: 'ชนาพร', full: 'น.ส.ชนาพร  รัตนสะอาด', pos: 'นายแพทย์ปฏิบัติการ' },
      { nick: 'นภัสสร', full: 'น.ส.นภัสสร  สัญญา', pos: 'นายแพทย์ปฏิบัติการ' },
      { nick: 'ชนกนันท์', full: 'น.ส.ชนกนันท์  จินดาคำ', pos: 'นายแพทย์ปฏิบัติการ' },
      { nick: 'อาทิตย์', full: 'นายอาทิตย์  ริพล', pos: 'นายแพทย์ปฏิบัติการ' },
      { nick: 'ณัฐนิชา', full: 'น.ส.ณัฐนิชา  ดวงจันทร์', pos: 'นายแพทย์ปฏิบัติการ' }
    ]
  });
  function normPay(p) {
    const d = DEFAULT_PAY(); p = p || {};
    return {
      title: p.title || d.title, province: p.province || d.province, deka: p.deka != null ? p.deka : d.deka,
      font: p.font || d.font,
      chief: Object.assign({}, d.chief, p.chief), payer: Object.assign({}, d.payer, p.payer),
      people: (p.people && p.people.length) ? p.people : d.people
    };
  }

  // ชื่อ-สกุล/ตำแหน่ง: settings.doctorInfo { ชื่อในตาราง: {full, pos} } (เดิมเก็บใน pay.people → ย้ายมาอัตโนมัติ)
  function normInfo(st) {
    if (st.doctorInfo && Object.keys(st.doctorInfo).length) return st.doctorInfo;
    const src = (st.pay && st.pay.people && st.pay.people.length) ? st.pay.people : DEFAULT_PAY().people, o = {};
    src.forEach(p => { if (p.nick) o[p.nick] = { full: p.full || '', pos: p.pos || '' }; });
    return o;
  }

  /** คำนวณข้อมูลแบบฟอร์ม: [{nick, full, pos, rate, marks:{d:n}, normal, holiday, amount}] */
  function erPayData(o) {
    const st = o.settings, m = o.month, pay = normPay(st.pay);
    const [by, mm] = m.month.split('-').map(Number);
    const nd = new Date(by - 543, mm, 0).getDate();
    const hol = new Set((m.holidays || []).map(Number));
    const shifts = st.shifts.filter(isEr);
    const rates = [...new Set(shifts.map(s => Number(s.rate || 0)))].sort((a, b) => a - b);
    const days = m.days || {}, first = Object.assign({}, days[0] || {}, o.firstNight || {});
    const SH = 8; // ชั่วโมงต่อเวร
    const aut = {}; (m.autopsy || []).forEach(a => { const k = a.d + '|' + a.key; aut[k] = (aut[k] || 0) + (Number(a.h) || 1); });
    const cnt = {}; // nick → rate → day → {n: เวรเต็ม, p: เวรถูกหัก, hrs: ชั่วโมงที่เหลือ}
    const add = (n, r, d, ah) => {
      if (!n) return; cnt[n] = cnt[n] || {}; cnt[n][r] = cnt[n][r] || {};
      const c = cnt[n][r][d] = cnt[n][r][d] || { n: 0, p: 0, hrs: 0 };
      if (ah) { c.p++; c.hrs += Math.max(0, SH - ah); } else c.n++;
    };
    for (let d = 1; d <= nd; d++) shifts.forEach(s => {
      const n = isNight(s) ? (d === 1 ? first[s.key] : (days[d - 1] || {})[s.key]) : (days[d] || {})[s.key];
      add(n, Number(s.rate || 0), d, aut[d + '|' + s.key]);
    });
    // รายชื่อ: แพทย์ประจำเดือน + ผู้มีเวร ER · เรียงตามลำดับในตั้งค่า → รายชื่อแพทย์
    const info = normInfo(st);
    const names = new Set((m.pool || []).filter(p => p.on !== false && p.name).map(p => p.name));
    Object.keys(cnt).forEach(n => names.add(n));
    const order = st.doctors || [], sorted = [...names].sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999));
    const people = sorted.map(nick => {
      const inf = info[nick] || {};
      return {
        nick, full: inf.full || nick, pos: inf.pos || '',
        lines: rates.map(rate => {
          const days_ = (cnt[nick] || {})[rate] || {}, marks = {};
          let normal = 0, holiday = 0, hours = 0;
          Object.entries(days_).forEach(([d, c]) => {
            marks[d] = '/'.repeat(c.n + c.p) + (c.p ? '*' : '');
            if (hol.has(Number(d))) holiday += c.n; else normal += c.n;
            hours += c.hrs;
          });
          return { rate, marks, normal, holiday, hours, amount: (normal + holiday) * rate + hours * rate / SH };
        })
      };
    });
    return { pay, nd, hol, rates, people, total: people.reduce((a, p) => a + p.lines.reduce((b, l) => b + l.amount, 0), 0), by, mm };
  }

  // ----- จำนวนเงินเป็นตัวอักษร -----
  function bahtText(num) {
    num = Math.round(Number(num || 0) * 100) / 100;
    const D = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'], P = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
    const grp = s => { let o = ''; const L = s.length; for (let i = 0; i < L; i++) { const n = +s[i], p = L - i - 1; if (!n) continue; if (p === 1 && n === 1) o += 'สิบ'; else if (p === 1 && n === 2) o += 'ยี่สิบ'; else if (p === 0 && n === 1 && L > 1 && +s[L - 2] !== 0) o += 'เอ็ด'; else if (p === 0 && n === 1 && L > 1) o += 'เอ็ด'; else o += D[n] + P[p]; } return o; };
    const read = s => { s = s.replace(/^0+/, ''); if (!s) return ''; let o = ''; while (s.length > 6) { o += grp(s.slice(0, s.length - 6)) + 'ล้าน'; s = s.slice(-6); } return o + grp(s); };
    const [b, st] = num.toFixed(2).split('.');
    const bt = read(b), sv = read(st);
    if (!bt && !sv) return 'ศูนย์บาทถ้วน';
    return (bt ? bt + 'บาท' : '') + (sv && +st ? sv + 'สตางค์' : 'ถ้วน');
  }

  const colL = n => { let s = ''; n++; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };

  /** สร้าง ExcelJS.Workbook */
  function buildErPayWorkbook(ExcelJS, o) {
    const R = erPayData(o), pay = R.pay, st = o.settings;
    const FONT = pay.font, FS = /PSK|TH Sarabun|Niramit|Chakra/i.test(FONT) ? 14 : 11;
    const f = (x = {}) => Object.assign({ name: FONT, size: FS }, x);
    const wb = new ExcelJS.Workbook(); wb.creator = 'ตารางเวรแพทย์';
    const ws = wb.addWorksheet('ER ' + TH_M[R.mm - 1].slice(0, 3) + ' ' + String(R.by).slice(2), { views: [{ showGridLines: false }] });

    // คอลัมน์: A ที่ | B ชื่อ-สกุล | C ตำแหน่ง | D อัตรา | E.. วันที่ 1–31 | ปกติ | หยุด | ชม. | จำนวนเงิน | วันรับเงิน | ลายมือชื่อ | หมายเหตุ
    const C0 = 4, CN = C0 + 31, CH = CN + 1, CHR = CN + 2, CA = CN + 3, CDT = CN + 4, CSG = CN + 5, CRM = CN + 6, LAST = CRM;
    const L = i => colL(i);
    const widths = [4.5, 24, 21, 8].concat(Array(31).fill(4.3), [6.5, 6.5, 6.5, 11, 10, 14, 9]);
    widths.forEach((w, i) => ws.getColumn(i + 1).width = w);

    const thin = { style: 'thin', color: { argb: 'FF000000' } }, box = { top: thin, left: thin, bottom: thin, right: thin };
    const HOLFILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7E6E6' } };
    const merge = (r1, c1, r2, c2, v, opt = {}) => {
      if (opt.font && opt.font.bold && r1 >= 4 && r1 <= 5) opt.wrap = true;
      if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1 + 1, r2, c2 + 1);
      const c = ws.getCell(r1, c1 + 1); c.value = v; c.font = f(opt.font); c.alignment = Object.assign({ vertical: 'middle', horizontal: 'center', wrapText: !!opt.wrap }, opt.align || {});
      return c;
    };
    const set = (r, c, v, opt = {}) => { const x = ws.getCell(r, c + 1); x.value = v; x.font = f(opt.font); x.alignment = Object.assign({ vertical: 'middle', horizontal: 'center', shrinkToFit: true }, opt.align || {}); if (opt.fmt) x.numFmt = opt.fmt; return x; };

    const nm = R.mm === 12 ? 1 : R.mm + 1, ny = R.mm === 12 ? R.by + 1 : R.by;
    merge(1, 0, 1, LAST, pay.title, { font: { bold: true, size: FS + 2 } });
    merge(2, 0, 2, LAST, `ชื่อส่วนราชการ………${st.hospital || ''}……………..จังหวัด………..${pay.province}………….ประจำเดือน....${TH_M[R.mm - 1]}……${R.by}…..`);
    merge(3, 0, 3, LAST, `เบิกตามฎีกาที่…${pay.deka}..…........…….ลงวันที่…............${TH_M[nm - 1]} ${ny}............................………………..................`);

    // หัวตาราง 2 แถว
    const H1 = 4, H2 = 5, hb = { bold: true };
    merge(H1, 0, H2, 0, 'ที่', { font: hb });
    merge(H1, 1, H2, 1, 'ชื่อ - สกุล', { font: hb });
    merge(H1, 2, H2, 2, 'ตำแหน่ง', { font: hb });
    set(H1, 3, 'อัตราเงิน', { font: hb }); set(H2, 3, 'ค่าตอบแทน', { font: hb });
    merge(H1, C0, H1, CN - 1, 'วันที่ที่ปฏิบัติงานนอกเวลาราชการ', { font: hb });
    for (let d = 1; d <= 31; d++) { const c = set(H2, C0 + d - 1, d <= R.nd ? d : '', { font: hb }); if (R.hol.has(d)) c.fill = HOLFILL; }
    merge(H1, CN, H1, CHR, 'รวมเวลาปฏิบัติงาน', { font: hb });
    set(H2, CN, 'วันปกติ', { font: hb }); set(H2, CH, 'วันหยุด', { font: hb }); set(H2, CHR, 'ชั่วโมง', { font: hb });
    merge(H1, CA, H2, CA, 'จำนวนเงิน', { font: hb });
    set(H1, CDT, 'วัน เดือน ปี', { font: hb }); set(H2, CDT, 'ที่รับเงิน', { font: hb });
    set(H1, CSG, 'ลายมือชื่อ', { font: hb }); set(H2, CSG, 'ผู้รับเงิน', { font: hb });
    merge(H1, CRM, H2, CRM, 'หมายเหตุ', { font: hb });
    ws.getRow(H1).height = 24; ws.getRow(H2).height = 24;

    // แถวข้อมูล
    const MONEY = '#,##0;-#,##0;"-"';
    let r = H2 + 1; const r0 = r;
    R.people.forEach((p, i) => {
      const n = p.lines.length, rEnd = r + n - 1;
      merge(r, 0, rEnd, 0, i + 1);
      merge(r, 1, rEnd, 1, p.full, { align: { horizontal: 'left', indent: 0 } });
      merge(r, 2, rEnd, 2, p.pos, { align: { horizontal: 'left' }, wrap: true });
      [CDT, CSG, CRM].forEach(c => merge(r, c, rEnd, c, null));
      p.lines.forEach((ln, j) => {
        const rr = r + j;
        set(rr, 3, ln.rate, { fmt: '#,##0' });
        for (let d = 1; d <= 31; d++) { const c = set(rr, C0 + d - 1, ln.marks[d] || null, { font: { bold: true } }); if (R.hol.has(d)) c.fill = HOLFILL; }
        set(rr, CN, ln.normal || null); set(rr, CH, ln.holiday || null); set(rr, CHR, ln.hours || null);
        const RL = `${L(3)}${rr}`, F = `(N(${L(CN)}${rr})+N(${L(CH)}${rr}))*${RL}+N(${L(CHR)}${rr})*${RL}/8`;
        set(rr, CA, { formula: F, result: ln.amount }, { fmt: MONEY, align: { horizontal: 'right' } });
        ws.getRow(rr).height = 20;
      });
      r = rEnd + 1;
    });
    const rLast = r - 1;
    for (let y = H1; y <= rLast; y++) for (let c = 0; c <= LAST; c++) ws.getCell(y, c + 1).border = box;

    // รวม
    const rT = r;
    set(rT, CHR, 'รวม', { font: { bold: true } });
    const tc = set(rT, CA, { formula: `SUM(${L(CA)}${r0}:${L(CA)}${rLast})`, result: R.total }, { font: { bold: true }, fmt: MONEY, align: { horizontal: 'right' } });
    tc.border = { top: thin, left: thin, right: thin, bottom: { style: 'double', color: { argb: 'FF000000' } } };
    ws.getRow(rT).height = 21;
    const rW = rT + 1;
    merge(rW, 1, rW, 4, 'รวมเงินจ่ายทั้งสิ้น  (ตัวอักษร)…………', { align: { horizontal: 'left' } });
    merge(rW, 5, rW, 24, { formula: `"( "&BAHTTEXT(${L(CA)}${rT})&" )"`, result: '( ' + bahtText(R.total) + ' )' }, { font: { bold: true }, align: { horizontal: 'left' } });
    merge(rW + 1, 1, rW + 1, 20, 'ขอรับรองว่า  ผู้มีรายชื่อข้างต้นปฏิบัติงานนอกเวลาจริง', { align: { horizontal: 'left' } });

    // ลงชื่อ
    const rS = rW + 4, LA = [1, 17], RA = [20, LAST - 3];
    const sig = (rr, a, v) => merge(rr, a[0], rr, a[1], v);
    sig(rS, LA, 'ลงชื่อ.....................................................หัวหน้าผู้ควบคุม');
    sig(rS, RA, 'ลงชื่อ…………………………………..ผู้จ่ายเงิน');
    sig(rS + 1, LA, `(${pay.chief.name})`); sig(rS + 1, RA, `(${pay.payer.name})`);
    sig(rS + 2, LA, pay.chief.pos); sig(rS + 2, RA, pay.payer.pos);
    merge(rS + 4, 1, rS + 4, 20, '**หมายเหตุ  /* คือปฏิบัติงานชันสูตรพลิกศพ 1 ชั่วโมง (หักออกจากเวร ลงในช่อง "ชั่วโมง" คิดชั่วโมงละ อัตรา ÷ 8 — ค่าชันสูตรเบิกแยกรายการ)', { align: { horizontal: 'left' }, font: { size: FS - 1 } });
    for (let y = rT; y <= rS + 4; y++) if (!ws.getRow(y).height) ws.getRow(y).height = 21;
    for (let y = 1; y <= 3; y++) ws.getRow(y).height = 23;

    ws.pageSetup = {
      paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true,
      margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
      printArea: `A1:${L(LAST)}${rS + 4}`
    };
    return { wb, data: R };
  }

  const api = { buildErPayWorkbook, erPayData, bahtText, normPay, normInfo, DEFAULT_PAY, isEr };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PayExport = api;
})(this);
