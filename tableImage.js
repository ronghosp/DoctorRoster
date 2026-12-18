/* วาดตารางเวร (model) ลง canvas เพื่อบันทึกเป็นรูป PNG — ใช้ได้ทั้งในเบราว์เซอร์และ node-canvas */
(function (root) {
  'use strict';
  const FONT = "'Sarabun', 'Tahoma', sans-serif";
  const C = { line: '#64748b', head: '#e8eefc', hol: '#fdecec', red: '#c00000', ink: '#0f172a', mut: '#475569', sep: '#0f172a' };

  // จัดตำแหน่งเซลล์ที่มี colspan/rowspan เหมือนตาราง HTML
  function place(rows) {
    const occ = [], out = [];
    rows.forEach((row, r) => {
      let c = 0;
      (row.cells || row).forEach(cell => {
        while (occ[r] && occ[r][c]) c++;
        const cs = cell.cs || 1, rs = cell.rs || 1;
        for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) { (occ[r + i] = occ[r + i] || [])[c + j] = 1; }
        out.push({ r, c, cs, rs, cell, row });
        c += cs;
      });
    });
    return out;
  }

  function fitText(ctx, text, w, size, weight) {
    let s = size;
    ctx.font = `${weight} ${s}px ${FONT}`;
    while (s > size * 0.62 && ctx.measureText(text).width > w) { s -= 0.5; ctx.font = `${weight} ${s}px ${FONT}`; }
    return s;
  }

  // model: { title, sub, colW:[relative], head:[[{t,cs,rs,sep}]], body:[{hol, cells:[{t,bg,cs,sep,date}]}], notes:[string] }
  function draw(model, canvas, opt) {
    opt = opt || {};
    const scale = opt.scale || 2, W = opt.width || 1200, pad = 24;
    const headH = 26, rowH = model.rowH || 28, titleH = 34, subH = 26, noteH = 22, fs = model.fontSize || 15;
    const nHead = model.head.length, nBody = model.body.length, notes = model.notes || [];
    const tableW = W - pad * 2;
    const sumW = model.colW.reduce((a, b) => a + b, 0);
    const xs = [pad]; model.colW.forEach(w => xs.push(xs[xs.length - 1] + w / sumW * tableW));
    const top = pad + titleH + subH + 6;
    const headHs = model.head.map(r => (r.some(c => String(c.t || '').includes('\n')) ? headH * 1.6 : headH));
    const ys = [top]; headHs.forEach(h => ys.push(ys[ys.length - 1] + h));
    for (let i = 0; i < nBody; i++) ys.push(ys[ys.length - 1] + rowH);
    const H = Math.ceil(ys[ys.length - 1] + 10 + notes.length * noteH + pad);
    canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = C.ink;
    ctx.font = `700 20px ${FONT}`; ctx.fillText(model.title || '', W / 2, pad + titleH / 2, W - pad * 2);
    ctx.font = `400 16px ${FONT}`; ctx.fillText(model.sub || '', W / 2, pad + titleH + subH / 2, W - pad * 2);

    const cellBox = (p, base) => ({ x: xs[p.c], y: ys[base + p.r], w: xs[p.c + p.cs] - xs[p.c], h: ys[base + p.r + p.rs] - ys[base + p.r] });
    const text = (str, b, opt2) => {
      const lines = String(str == null ? '' : str).split('\n');
      const lh = Math.min(b.h / lines.length, opt2.size * 1.35);
      lines.forEach((ln, i) => {
        const s = fitText(ctx, ln, b.w - 6, opt2.size, opt2.weight);
        ctx.font = `${opt2.weight} ${s}px ${FONT}`;
        ctx.fillStyle = opt2.color || C.ink;
        const y = b.y + b.h / 2 + (i - (lines.length - 1) / 2) * lh;
        if (opt2.left) { ctx.textAlign = 'left'; ctx.fillText(ln, b.x + 5, y, b.w - 8); ctx.textAlign = 'center'; }
        else ctx.fillText(ln, b.x + b.w / 2, y, b.w - 4);
      });
    };
    // หัวตาราง
    place(model.head).forEach(p => {
      const b = cellBox(p, 0);
      ctx.fillStyle = C.head; ctx.fillRect(b.x, b.y, b.w, b.h);
      text(p.cell.t, b, { size: fs - 2, weight: 600 });
    });
    // เนื้อตาราง
    place(model.body).forEach(p => {
      const b = cellBox(p, nHead), cell = p.cell;
      ctx.fillStyle = p.row.hol ? C.hol : '#fff'; ctx.fillRect(b.x, b.y, b.w, b.h);
      if (cell.bg) { ctx.fillStyle = cell.bg; ctx.fillRect(b.x, b.y, b.w, b.h); }
      if (cell.date) {
        ctx.font = `600 ${fs}px ${FONT}`; const t1 = String(cell.t), t2 = ' ' + (cell.wd || '');
        const w1 = ctx.measureText(t1).width; ctx.font = `400 ${fs - 3}px ${FONT}`; const w2 = ctx.measureText(t2).width;
        const x0 = b.x + (b.w - w1 - w2) / 2;
        ctx.textAlign = 'left'; ctx.fillStyle = p.row.hol ? C.red : C.ink;
        ctx.font = `600 ${fs}px ${FONT}`; ctx.fillText(t1, x0, b.y + b.h / 2);
        ctx.font = `400 ${fs - 3}px ${FONT}`; ctx.fillStyle = p.row.hol ? C.red : C.mut; ctx.fillText(t2, x0 + w1, b.y + b.h / 2);
        ctx.textAlign = 'center';
      } else text(cell.t, b, { size: cell.small ? fs - 2 : fs, weight: 400, left: cell.left, color: cell.muted ? C.mut : C.ink });
    });
    // เส้นตาราง: วาดกรอบทุกเซลล์ แล้วเส้นคั่นหนา
    ctx.strokeStyle = C.line; ctx.lineWidth = 0.8;
    const all = place(model.head).map(p => [p, 0]).concat(place(model.body).map(p => [p, nHead]));
    all.forEach(([p, base]) => { const b = cellBox(p, base); ctx.strokeRect(b.x, b.y, b.w, b.h); });
    ctx.strokeStyle = C.sep; ctx.lineWidth = 1.6;
    all.forEach(([p, base]) => { if (p.cell.sep) { const b = cellBox(p, base); ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x, b.y + b.h); ctx.stroke(); } });
    ctx.strokeRect(xs[0], ys[0], xs[xs.length - 1] - xs[0], ys[ys.length - 1] - ys[0]);
    // หมายเหตุใต้ตาราง
    ctx.textAlign = 'left'; ctx.fillStyle = C.ink; ctx.font = `400 15px ${FONT}`;
    notes.forEach((n, i) => ctx.fillText(n, pad, ys[ys.length - 1] + 10 + noteH * (i + 0.5), W - pad * 2));
    return canvas;
  }

  const api = { draw, place };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TableImage = api;
})(typeof window !== 'undefined' ? window : this);
