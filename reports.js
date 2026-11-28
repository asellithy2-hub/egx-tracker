/* ===== التقارير: تقرير فترة زمنية + تصدير Excel و PDF ===== */
let API = null;   // { computeStats, dayNum, today, getTrades }

/* ---------- helpers ---------- */
const $r = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf = (n, d=2) => Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const money = n => nf(n) + ' ج.م';
const signed = n => (n>0?'+':n<0?'-':'') + nf(Math.abs(n)) + ' ج.م';
const pct = n => (n>0?'+':n<0?'-':'') + nf(Math.abs(n*100)) + '%';
const tone = n => n>0?'pos':n<0?'neg':'dim';
const iso = d => d.toISOString().slice(0,10);
const addMonths = (d, m) => { const x = new Date(d.getTime()); x.setMonth(x.getMonth()+m); return x; };

/* ---------- حساب التقرير ---------- */
export function buildReport(trades, from, to){
  const { sales } = API.computeStats(trades);
  const inR = d => (!from || d >= from) && (!to || d <= to);
  const stockOf = new Map(trades.map(t => [t.id, t.stock]));
  const period = trades.filter(t => inR(t.tdate))
    .sort((a,b) => a.tdate.localeCompare(b.tdate) || (a.kind===b.kind ? 0 : a.kind==='buy' ? -1 : 1));
  const psales = Object.values(sales).filter(s => inR(s.date))
    .map(s => ({...s, stock: stockOf.get(s.id) || ''}))
    .sort((a,b) => a.date.localeCompare(b.date));

  const net = psales.reduce((a,s) => a + s.net, 0);
  const costBasis = psales.reduce((a,s) => a + s.cost, 0);
  const fees = period.reduce((a,t) => a + t.fee, 0);
  const sells = psales.length;
  const wins = psales.filter(s => s.net > 0).length;
  const losses = psales.filter(s => s.net < 0).length;
  const roi = costBasis > 0 ? net/costBasis : null;
  const days = (from && to) ? Math.max(1, Math.round(API.dayNum(to) - API.dayNum(from)) + 1) : null;
  const annual = (roi != null && days) ? roi * 365 / days : null;
  const avgHold = sells ? Math.round(psales.reduce((a,s) => a + s.holdDays, 0) / sells) : null;

  const map = new Map();
  for (const t of period){
    const r = map.get(t.stock) || {stock:t.stock, trades:0, buys:0, sells:0, net:0, holdSum:0, holdN:0};
    r.trades += 1;
    if (t.kind === 'buy') r.buys += 1; else r.sells += 1;
    map.set(t.stock, r);
  }
  for (const s of psales){
    const r = map.get(s.stock);
    if (!r) continue;
    r.net += s.net; r.holdSum += s.holdDays; r.holdN += 1;
  }
  const byStock = [...map.values()]
    .map(r => ({...r, avgHold: r.holdN ? Math.round(r.holdSum/r.holdN) : null}))
    .sort((a,b) => b.net - a.net);

  return {from, to, period, psales, net, costBasis, fees, sells, wins, losses, roi, days, annual, avgHold, byStock};
}

/* ---------- الفترات الجاهزة ---------- */
function presetRange(key, trades){
  const t = new Date(API.today() + 'T00:00:00Z');
  const firstOfMonth = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
  const earliest = trades.length ? trades.map(x => x.tdate).sort()[0] : iso(t);
  const now = iso(t);
  if (key === 'month') return {from: iso(firstOfMonth), to: now};
  if (key === '3m') return {from: iso(addMonths(firstOfMonth, -2)), to: now};
  if (key === 'year') return {from: `${t.getUTCFullYear()}-01-01`, to: now};
  return {from: earliest, to: now};
}

/* ---------- عرض التقرير ---------- */
function kpi(k, v, cls='', s=''){
  return `<div class="kcard"><div class="k">${k}</div><div class="v ${cls}">${v}</div>${s?`<div class="s">${s}</div>`:''}</div>`;
}
function periodLabel(rep){
  const a = rep.from ? `<bdi>${rep.from}</bdi>` : 'البداية';
  const b = rep.to ? `<bdi>${rep.to}</bdi>` : 'اليوم';
  const d = rep.days ? ` · ${nf(rep.days,0)} يوم` : '';
  return `من ${a} إلى ${b}${d}`;
}

function summaryHTML(rep){
  const wr = rep.sells ? `${nf(rep.wins,0)} من ${nf(rep.sells,0)}` : '—';
  return `<div class="cards rep-cards">
    ${kpi('صافي الربح المحقق', signed(rep.net), tone(rep.net))}
    ${kpi('العائد على التكلفة', rep.roi==null?'—':pct(rep.roi), rep.roi==null?'':tone(rep.roi))}
    ${kpi('العائد السنوي المكافئ', rep.annual==null?'—':pct(rep.annual), rep.annual==null?'':tone(rep.annual))}
    ${kpi('عدد العمليات', nf(rep.period.length,0), '', `${nf(rep.sells,0)} بيع · ${nf(rep.period.length-rep.sells,0)} شراء`)}
    ${kpi('نسبة الصفقات الرابحة', rep.sells?nf(rep.wins/rep.sells*100,0)+'%':'—', '', wr)}
    ${kpi('إجمالي العمولات', money(rep.fees))}
  </div>`;
}

function stockTableHTML(rep){
  const rows = rep.byStock.map(r => `<tr>
      <td class="nm">${esc(r.stock)}</td>
      <td><bdi>${nf(r.trades,0)}</bdi></td>
      <td class="${tone(r.net)}"><bdi>${signed(r.net)}</bdi></td>
      <td><bdi>${r.avgHold==null?'—':nf(r.avgHold,0)+' يوم'}</bdi></td>
    </tr>`).join('');
  return `<div class="rep-sec"><h3>حسب السهم <span class="cnt">${nf(rep.byStock.length,0)} سهم</span></h3>
    <div class="rtab-wrap"><table class="rtab compact">
      <thead><tr><th>السهم</th><th>عمليات</th><th>صافي الربح</th><th>متوسط الاحتفاظ</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div></div>`;
}

function tradesListHTML(rep){
  const rows = rep.period.map(t => {
    const sl = t.kind === 'sell' ? rep.psales.find(s => s.id === t.id) : null;
    const netTxt = sl ? `<span class="net ${tone(sl.net)}"><bdi>${signed(sl.net)}</bdi></span>` : '';
    const hold = sl ? ` · مدة <bdi>${nf(sl.holdDays,0)}</bdi> يوم` : '';
    return `<div class="rep-trow">
      <div class="r1"><span class="tt ${t.kind}">${t.kind==='buy'?'شراء':'بيع'}</span><span class="st">${esc(t.stock)}</span>${netTxt}</div>
      <div class="r2"><bdi>${t.tdate}</bdi> · <bdi>${nf(t.qty,0)}</bdi> سهم × <bdi>${nf(t.price, t.price<10?3:2)}</bdi> · عمولة <bdi>${nf(t.fee)}</bdi> · القيمة <bdi>${nf(t.price*t.qty)}</bdi>${hold}</div>
    </div>`;
  }).join('');
  return `<div class="rep-sec"><h3>عمليات الفترة <span class="cnt">${nf(rep.period.length,0)} عملية</span></h3><div class="rep-list">${rows}</div></div>`;
}

function reportHTML(rep){
  if (!rep.period.length){
    return `<div class="empty">لا توجد عمليات في الفترة المحددة.</div>`;
  }
  return `${summaryHTML(rep)}${stockTableHTML(rep)}${tradesListHTML(rep)}
  <p class="mnote rep-note">صافي الربح محقق من عمليات البيع في الفترة بطريقة المتوسط المرجح للتكلفة. العائد على التكلفة = صافي الربح ÷ تكلفة الأسهم المبيعة. العائد السنوي المكافئ = العائد على التكلفة × ٣٦٥ ÷ عدد أيام الفترة. نسبة الصفقات الرابحة = عدد عمليات البيع الرابحة ÷ إجمالي عمليات البيع.</p>`;
}

/* ---------- الحالة والواجهة ---------- */
let cur = null;

function toggleExport(on){
  for (const id of ['repXlsx','repPdf']){
    const b = $r(id);
    if (b) b.disabled = !on;
  }
}

function refresh(){
  const trades = API.getTrades();
  const from = $r('repFrom').value || null;
  const to = $r('repTo').value || null;
  if (from && to && from > to){
    $r('repBody').innerHTML = '<div class="empty">تاريخ البداية لازم يكون قبل تاريخ النهاية.</div>';
    cur = null; toggleExport(false); return;
  }
  cur = buildReport(trades, from, to);
  $r('repHead').innerHTML = periodLabel(cur);
  $r('repBody').innerHTML = reportHTML(cur);
  toggleExport(cur.period.length > 0);
}

function applyPreset(key){
  const r = presetRange(key, API.getTrades());
  $r('repFrom').value = r.from;
  $r('repTo').value = r.to;
  document.querySelectorAll('#repPresets .chip').forEach(c => c.classList.toggle('on', c.dataset.preset === key));
  refresh();
}

function open(){
  ensureStyles();
  if (!$r('repFrom').value || !$r('repTo').value) applyPreset('year');
  $r('repBg').classList.add('show');
  refresh();
}

const REP_CSS = `
.rtab.compact th,.rtab.compact td{padding:7px 7px}
.rtab.compact td.nm{min-width:92px}
.rep-list{border:1px solid var(--line);border-radius:12px;padding:2px 12px;background:var(--card)}
.rep-trow{padding:9px 0;border-bottom:1px solid var(--line)}
.rep-trow:last-child{border-bottom:none}
.rep-trow .r1{display:flex;align-items:center;gap:7px;font-size:13.5px}
.rep-trow .r1 .st{font-weight:700;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rep-trow .r1 .net{font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums}
.rep-trow .r2{color:var(--dim);font-size:11.5px;margin-top:3px;font-variant-numeric:tabular-nums;line-height:1.7}
`;
function ensureStyles(){
  if (document.getElementById('rep-styles')) return;
  const st = document.createElement('style');
  st.id = 'rep-styles';
  st.textContent = REP_CSS;
  document.head.appendChild(st);
}

export function configure(api){ API = api; }

export function initReports(api){
  configure(api);
  ensureStyles();
  document.querySelectorAll('#repPresets .chip').forEach(c => c.addEventListener('click', () => applyPreset(c.dataset.preset)));
  $r('repFrom').addEventListener('change', () => { document.querySelectorAll('#repPresets .chip').forEach(c => c.classList.remove('on')); refresh(); });
  $r('repTo').addEventListener('change', () => { document.querySelectorAll('#repPresets .chip').forEach(c => c.classList.remove('on')); refresh(); });
  $r('repClose').addEventListener('click', () => $r('repBg').classList.remove('show'));
  $r('repBg').addEventListener('click', e => { if (e.target === $r('repBg')) $r('repBg').classList.remove('show'); });
  $r('repXlsx').addEventListener('click', () => exportXlsx());
  $r('repPdf').addEventListener('click', () => exportPdf());
  return { open, refresh, buildReport: (f,t) => buildReport(API.getTrades(), f||null, t||null) };
}

/* ---------- تحميل المكتبات عند الحاجة ---------- */
const CDN = {
  xlsx: 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  html2canvas: 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
  jspdf: 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js'
};
const libState = {};
function loadScript(url){
  if (!libState[url]) libState[url] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = url; s.async = true;
    s.onload = () => res(true);
    s.onerror = () => { delete libState[url]; rej(new Error('load failed')); };
    document.head.appendChild(s);
  });
  return libState[url];
}
function fileBase(rep){ return `egx-report_${rep.from||'start'}_${rep.to||'today'}`; }
function busy(btn, on, label){
  if (on){ btn.dataset.label = btn.textContent; btn.disabled = true; btn.innerHTML = '<span class="spin"></span> جاري التجهيز'; }
  else { btn.disabled = false; btn.textContent = label || btn.dataset.label || 'تصدير'; }
}
function downloadText(text, name){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + text], {type:'text/csv;charset=utf-8'}));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s; };

/* ---------- Excel ---------- */
function buildWorkbook(rep){
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const rows = [
    ['تقرير التداول', ''],
    ['من تاريخ', rep.from || 'البداية'],
    ['إلى تاريخ', rep.to || 'اليوم'],
    ['عدد أيام الفترة', rep.days || ''],
    ['تم التصدير في', new Date().toLocaleString('en-GB')],
    ['', ''],
    ['صافي الربح المحقق (ج.م)', +rep.net.toFixed(2)],
    ['تكلفة الأسهم المبيعة (ج.م)', +rep.costBasis.toFixed(2)],
    ['العائد على التكلفة (%)', rep.roi==null ? '' : +(rep.roi*100).toFixed(2)],
    ['العائد السنوي المكافئ (%)', rep.annual==null ? '' : +(rep.annual*100).toFixed(2)],
    ['عدد العمليات', rep.period.length],
    ['عدد عمليات البيع', rep.sells],
    ['عدد عمليات الشراء', rep.period.length - rep.sells],
    ['الصفقات الرابحة', rep.wins],
    ['الصفقات الخاسرة', rep.losses],
    ['نسبة الصفقات الرابحة (%)', rep.sells ? +(rep.wins/rep.sells*100).toFixed(1) : ''],
    ['إجمالي العمولات (ج.م)', +rep.fees.toFixed(2)],
    ['متوسط مدة الاحتفاظ (يوم)', rep.avgHold==null ? '' : rep.avgHold]
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{wch:32},{wch:18}];
  ws['!views'] = [{RTL:true}];
  XLSX.utils.book_append_sheet(wb, ws, 'الملخص');

  const st = [['السهم','عدد العمليات','عمليات بيع','صافي الربح (ج.م)','متوسط مدة الاحتفاظ (يوم)']]
    .concat(rep.byStock.map(r => [r.stock, r.trades, r.sells, +r.net.toFixed(2), r.avgHold==null?'':r.avgHold]));
  const ws2 = XLSX.utils.aoa_to_sheet(st);
  ws2['!cols'] = [{wch:30},{wch:13},{wch:13},{wch:17},{wch:22}];
  ws2['!views'] = [{RTL:true}];
  XLSX.utils.book_append_sheet(wb, ws2, 'حسب السهم');

  const tr = [['التاريخ','السهم','النوع','الكمية','السعر','العمولة (ج.م)','القيمة (ج.م)','صافي الربح (ج.م)','مدة الاحتفاظ (يوم)']]
    .concat(rep.period.map(t => {
      const sl = t.kind === 'sell' ? rep.psales.find(s => s.id === t.id) : null;
      return [t.tdate, t.stock, t.kind==='buy'?'شراء':'بيع', t.qty, t.price, +t.fee.toFixed(2), +(t.price*t.qty).toFixed(2), sl ? +sl.net.toFixed(2) : '', sl ? sl.holdDays : ''];
    }));
  const ws3 = XLSX.utils.aoa_to_sheet(tr);
  ws3['!cols'] = [{wch:12},{wch:30},{wch:8},{wch:9},{wch:10},{wch:13},{wch:14},{wch:16},{wch:20}];
  ws3['!views'] = [{RTL:true}];
  XLSX.utils.book_append_sheet(wb, ws3, 'العمليات');
  return wb;
}

async function exportXlsx(){
  if (!cur || !cur.period.length) return;
  const btn = $r('repXlsx');
  busy(btn, true);
  try {
    await loadScript(CDN.xlsx);
    XLSX.writeFile(buildWorkbook(cur), fileBase(cur) + '.xlsx');
    busy(btn, false, 'تصدير Excel');
  } catch(e){
    busy(btn, false, 'تصدير Excel');
    const lines = [['التاريخ','السهم','النوع','الكمية','السعر','العمولة','القيمة','صافي الربح','مدة الاحتفاظ']]
      .concat(cur.period.map(t => {
        const sl = t.kind === 'sell' ? cur.psales.find(s => s.id === t.id) : null;
        return [t.tdate, t.stock, t.kind==='buy'?'شراء':'بيع', t.qty, t.price, t.fee, +(t.price*t.qty).toFixed(2), sl?+sl.net.toFixed(2):'', sl?sl.holdDays:''];
      }));
    downloadText(lines.map(r => r.map(csvCell).join(',')).join('\n'), fileBase(cur) + '.csv');
  }
}

/* ---------- PDF ---------- */
function pTable(headers, rows, cls=''){
  return `<table class="ptab ${cls}"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${
    rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
const NOTE_HTML = `<div class="p-note">صافي الربح محقق من عمليات البيع في الفترة بطريقة المتوسط المرجح للتكلفة. العائد على التكلفة = صافي الربح ÷ تكلفة الأسهم المبيعة. العائد السنوي المكافئ = العائد على التكلفة × ٣٦٥ ÷ عدد أيام الفترة. نسبة الصفقات الرابحة = عمليات البيع الرابحة ÷ إجمالي عمليات البيع.</div>`;
function paperBlocks(rep){
  const blocks = [];
  const cells = [
    ['صافي الربح المحقق', signed(rep.net), tone(rep.net)],
    ['العائد على التكلفة', rep.roi==null?'—':pct(rep.roi), rep.roi==null?'':tone(rep.roi)],
    ['العائد السنوي المكافئ', rep.annual==null?'—':pct(rep.annual), rep.annual==null?'':tone(rep.annual)],
    ['عدد العمليات', nf(rep.period.length,0), ''],
    ['نسبة الصفقات الرابحة', rep.sells ? nf(rep.wins/rep.sells*100,0)+'%' : '—', ''],
    ['إجمالي العمولات', money(rep.fees), '']
  ];
  const kpiRows = [cells.slice(0,3), cells.slice(3,6)].map(row =>
    `<tr>${row.map(c => `<td><div class="pk">${c[0]}</div><div class="pv ${c[2]}">${c[1]}</div></td>`).join('')}</tr>`).join('');
  blocks.push(`<div class="p-head"><div class="p-title">تقرير التداول</div><div class="p-sub">${periodLabel(rep)}</div><div class="p-sub">تم الإنشاء: <bdi>${new Date().toLocaleString('en-GB')}</bdi> · ${nf(rep.byStock.length,0)} سهم</div></div>
    <table class="ptab pkpi"><tbody>${kpiRows}</tbody></table>`);

  blocks.push(`<div class="p-h2">حسب السهم</div>` + pTable(['السهم','عدد العمليات','عمليات بيع','صافي الربح','متوسط مدة الاحتفاظ'],
    rep.byStock.map(r => [esc(r.stock), nf(r.trades,0), nf(r.sells,0), `<span class="${tone(r.net)}">${signed(r.net)}</span>`, r.avgHold==null?'—':nf(r.avgHold,0)+' يوم'])));

  const head = ['التاريخ','السهم','النوع','الكمية','السعر','العمولة','القيمة','صافي الربح','مدة الاحتفاظ'];
  const CH = 10;
  for (let i = 0; i < rep.period.length; i += CH){
    const part = rep.period.slice(i, i + CH);
    const rows = part.map(t => {
      const sl = t.kind === 'sell' ? rep.psales.find(s => s.id === t.id) : null;
      return [`<bdi>${t.tdate}</bdi>`, esc(t.stock), t.kind==='buy'?'شراء':'بيع', nf(t.qty,0),
        nf(t.price, t.price < 10 ? 3 : 2), nf(t.fee), nf(t.price*t.qty),
        sl ? `<span class="${tone(sl.net)}">${signed(sl.net)}</span>` : '—', sl ? nf(sl.holdDays,0) : '—'];
    });
    const title = i === 0 ? '<div class="p-h2">عمليات الفترة</div>' : `<div class="p-h2 p-cont">عمليات الفترة (تكملة)</div>`;
    const last = i + CH >= rep.period.length;
    blocks.push(title + pTable(head, rows, 'ptr') + (last ? NOTE_HTML : ''));
  }
  return blocks;
}

async function exportPdf(){
  if (!cur || !cur.period.length) return;
  const btn = $r('repPdf');
  busy(btn, true);
  const host = document.createElement('div');
  host.className = 'paper-host';
  host.dir = 'rtl';
  document.body.appendChild(host);
  try {
    await loadScript(CDN.html2canvas);
    await loadScript(CDN.jspdf);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit:'mm', format:'a4', orientation:'portrait' });
    const M = 12, W = 210 - 2*M, H = 297 - 2*M;
    let y = M, first = true;
    for (const html of paperBlocks(cur)){
      host.innerHTML = `<div class="paper">${html}</div>`;
      const canvas = await html2canvas(host.firstChild, { scale:2, backgroundColor:'#ffffff' });
      const mmH = canvas.height * W / canvas.width;
      if (!first && y + mmH > M + H){ doc.addPage(); y = M; }
      doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', M, y, W, mmH);
      y += mmH + 4;
      first = false;
    }
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++){
      doc.setPage(i); doc.setFontSize(8); doc.setTextColor(140);
      doc.text(`${i} / ${n}`, 105, 291, { align:'center' });
    }
    doc.save(fileBase(cur) + '.pdf');
  } catch(e){
    alert('تعذر تجهيز ملف PDF. اتأكد إنك متصل بالإنترنت وجرب تاني.');
  } finally {
    host.remove();
    busy(btn, false, 'تصدير PDF');
  }
}
