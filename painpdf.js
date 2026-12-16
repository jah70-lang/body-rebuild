/* Pain chart PDF, made entirely on the phone. No library, no upload.
   Uses window.BR.pdfCtx() from index.html for the data and the body pictures. */
(function () {
  'use strict';
  const W = 595.28, H = 841.89, M = 40;                 // A4 in points
  const CP = { 0x2013: 0x96, 0x2014: 0x97, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2026: 0x85, 0x20AC: 0x80 };
  const clean = t => String(t == null ? '' : t).replace(/→/g, '->').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/×/g, 'x');
  function enc(t) {                                     // WinAnsi bytes as a PDF string body
    let o = '';
    for (const ch of clean(t)) {
      let c = ch.codePointAt(0); if (CP[c]) c = CP[c]; else if (c > 255) c = 63;
      if (c === 40 || c === 41 || c === 92) o += '\\' + ch; else o += c < 32 ? ' ' : String.fromCharCode(c);
    }
    return o;
  }
  // approximate Helvetica widths (fraction of font size); wide letters are counted wider so wrapping stays inside the margin
  const cw = c => /[MWmw@]/.test(c) ? .85 : /[A-Z0-9#%&]/.test(c) ? .68 : /[ijlI.,:;'|!()\[\] ]/.test(c) ? .28 : .53;
  const width = (t, sz) => [...clean(t)].reduce((a, c) => a + cw(c), 0) * sz;
  function wrap(t, sz, maxW) {
    const out = []; for (const para of clean(t).split('\n')) {
      let line = ''; for (const w of para.split(/\s+/)) {
        const tryL = line ? line + ' ' + w : w;
        if (width(tryL, sz) <= maxW || !line) line = tryL; else { out.push(line); line = w; }
      } out.push(line);
    } return out;
  }
  const rgb = h => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255].map(v => v.toFixed(3)).join(' ');

  function build(ctx) {
    const pages = []; let ops = [], y = H - M;
    const newPage = () => { if (ops.length) pages.push(ops); ops = []; y = H - M; };
    const need = h => { if (y - h < M + 20) newPage(); };
    const text = (t, x, yy, sz, bold, col) => ops.push(`BT ${col ? rgb(col) : '0.1 0.1 0.12'} rg /${bold ? 'F2' : 'F1'} ${sz} Tf ${x.toFixed(1)} ${yy.toFixed(1)} Td (${enc(t)}) Tj ET`);
    const para = (t, sz, bold, col, x = M, maxW = W - 2 * M, gap = 1.35) => {
      for (const l of wrap(t, sz, maxW)) { need(sz * gap); y -= sz * gap; text(l, x, y, sz, bold, col); }
    };
    const box = (x, yy, w, h, col) => ops.push(`${rgb(col)} rg ${x.toFixed(1)} ${yy.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`);
    const rule = () => { need(8); y -= 6; ops.push(`0.8 0.8 0.82 RG 0.6 w ${M} ${y.toFixed(1)} m ${(W - M).toFixed(1)} ${y.toFixed(1)} l S`); y -= 4; };
    const imgs = [];

    // ---- page 1: pictures + warning signs
    para('Pain chart', 22, true);
    para(`Made ${ctx.when} with the Body Rebuild app. ${ctx.entries.length} log entries.`, 9.5, false, 0x555555);
    para('This is a personal symptom record, not a diagnosis. Please use it to talk with a GP or physio.', 9.5, false, 0x555555);
    y -= 8;
    const iw = (W - 2 * M - 16) / 2, ih = ctx.pics.length ? iw * ctx.pics[0].h / ctx.pics[0].w : 0;
    if (ih) need(ih + 20);
    ctx.pics.forEach((p, i) => {
      const name = 'Im' + i; imgs.push({ name, ...p });
      const x = M + i * (iw + 16);
      ops.push(`q ${iw.toFixed(1)} 0 0 ${ih.toFixed(1)} ${x.toFixed(1)} ${(y - ih).toFixed(1)} cm /${name} Do Q`);
      text(p.label, x + 4, y - 14, 10, true, 0x333333);
    });
    if (ih) y -= ih + 6;
    // legend
    let lx = M; need(16); y -= 12;
    for (const [c, t] of [[ctx.base, 'No pain logged'], [0xe9b949, '1-3'], [0xec8a3b, '4-6'], [0xd64045, '7-10 or warning sign']]) {
      box(lx, y - 1, 9, 9, c); text(t, lx + 13, y, 9); lx += 24 + width(t, 9);
    }
    y -= 8;

    const red = ctx.latest.filter(e => ctx.isRed(e));
    rule();
    para('Warning signs in the latest entries', 13, true, red.length ? 0xb42318 : 0x1a1a1a);
    if (!red.length) para('None of the latest entries has a warning sign (numbness, tingling, a red-flag tick box, or pain 8+).', 10);
    for (const e of red) {
      const why = [...(e.flags || []), (e.types || []).includes('Tingling / numb') ? 'tingling / numb' : '', e.intensity >= 8 ? 'pain ' + e.intensity + '/10' : ''].filter(Boolean).join(', ');
      para(`- ${e.label}: ${why} (${ctx.date(e.ts)})`, 10);
    }
    y -= 4;
    para('Book a GP appointment for any warning sign. Call 000 now for: loss of bladder or bowel control, numbness between the legs or around the bottom, or sudden weakness in an arm or leg.', 10, true, 0xb42318);

    // ---- current status by area
    newPage();
    para('Latest entry for each area', 15, true);
    para('Sorted by pain, highest first.', 9.5, false, 0x555555); y -= 4;
    for (const e of [...ctx.latest].sort((a, b) => b.intensity - a.intensity || a.label.localeCompare(b.label))) {
      need(30); y -= 14;
      box(M, y - 2, 18, 13, ctx.heat(e.intensity, ctx.isRed(e)));
      text(String(e.intensity), M + (e.intensity > 9 ? 3 : 6), y + 1, 9, true, 0xffffff);
      text(e.label, M + 26, y, 10.5, true);
      text(ctx.date(e.ts), W - M - width(ctx.date(e.ts), 9), y, 9, false, 0x555555);
      const det = [[...(e.types || []), ...(e.when || [])].join(', '), e.dur && 'for ' + ctx.dur(e.dur), e.flags && e.flags.length && 'Warning: ' + e.flags.join(', '),
        e.angle && `pain starts at ${e.angle.deg} deg (${e.angle.name})`, e.sound && `${e.sound.toLowerCase()} ${e.soundPain ? '(painful)' : '(no pain)'}`, e.note && 'Note: ' + e.note].filter(Boolean).join(' | ');
      if (det) para(det, 9, false, 0x333333, M + 26, W - 2 * M - 26, 1.3);
      y -= 3;
    }

    // ---- trend
    rule();
    para('Trend by area (first entry -> latest)', 13, true);
    const g = {}; for (const e of [...ctx.entries].sort((a, b) => a.ts - b.ts)) (g[e.label] = g[e.label] || []).push(e.intensity);
    for (const [k, v] of Object.entries(g)) para(`${k}: ${v.length > 1 ? v[0] + ' -> ' + v[v.length - 1] : v[0]}   (${v.length} entr${v.length > 1 ? 'ies' : 'y'})`, 10);

    // ---- full log
    rule();
    para('Full log, newest first', 15, true); y -= 2;
    for (const e of [...ctx.entries].sort((a, b) => b.ts - a.ts)) {
      const bits = [[...(e.types || []), ...(e.when || [])].join(', '), e.flags && e.flags.length && 'Warning: ' + e.flags.join(', '),
        e.angle && `pain at ${e.angle.deg} deg`, e.sound && e.sound.toLowerCase(), e.note].filter(Boolean).join(' | ');
      para(`${ctx.date(e.ts, true)}  -  ${e.label}  -  ${e.intensity}/10${ctx.isRed(e) ? '  (warning sign)' : ''}`, 9.5, true, ctx.isRed(e) ? 0xb42318 : 0x1a1a1a);
      if (bits) para(bits, 9, false, 0x444444, M + 12, W - 2 * M - 12, 1.3);
      y -= 3;
    }
    pages.push(ops);
    return write(pages, imgs);
  }

  function write(pages, imgs) {
    const te = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
    const objs = []; const add = parts => { objs.push(parts); return objs.length; };
    const catalog = add(null), pagesId = add(null);
    const f1 = add(['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']);
    const f2 = add(['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']);
    const imIds = imgs.map(im => add([`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>\nstream\n`, im.jpeg, '\nendstream']));
    const xo = imgs.map((im, i) => `/${im.name} ${imIds[i]} 0 R`).join(' ');
    const kids = [];
    pages.forEach((ops, n) => {
      ops.push(`BT 0.55 0.55 0.58 rg /F1 8 Tf ${M} 22 Td (${enc('Body Rebuild pain chart - page ' + (n + 1) + ' of ' + pages.length + ' - private record, not a diagnosis')}) Tj ET`);
      const body = ops.join('\n');
      const c = add([`<< /Length ${body.length} >>\nstream\n${body}\nendstream`]);
      kids.push(add([`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${c} 0 R /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> /XObject << ${xo} >> >> >>`]));
    });
    objs[catalog - 1] = [`<< /Type /Catalog /Pages ${pagesId} 0 R >>`];
    objs[pagesId - 1] = [`<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`];
    const chunks = [te('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')]; let off = chunks[0].length; const xref = [];
    objs.forEach((parts, i) => {
      xref.push(off); const head = te(`${i + 1} 0 obj\n`); chunks.push(head); off += head.length;
      for (const p of parts) { const b = typeof p === 'string' ? te(p) : p; chunks.push(b); off += b.length; }
      const tail = te('\nendobj\n'); chunks.push(tail); off += tail.length;
    });
    let x = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + xref.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    x += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${off}\n%%EOF`;
    chunks.push(te(x));
    return new Blob(chunks, { type: 'application/pdf' });
  }

  async function run(share) {
    const ctx = await window.BR.pdfCtx();
    if (!ctx.entries.length) { window.BR.toast('Log some pain first, then make the PDF.'); return; }
    const blob = build(ctx), name = `pain-chart-${window.BR.today()}.pdf`;
    const file = new File([blob], name, { type: 'application/pdf' });
    if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Pain chart' }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    window.BR.toast('PDF saved to your Downloads.');
  }
  window.BRPDF = { run, build };
})();
