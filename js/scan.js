// 照片轉 Excel：不用 API 金鑰。
// 流程：選照片 → 連同提示詞分享（或複製）給 Claude / ChatGPT → 把回覆貼回來 → 檢查、修改表格 → 下載 .xlsx
// 資料只留在這台裝置（草稿存在瀏覽器），不會上傳到試算表。
const SCAN_DRAFT = 'cm_scan_draft_v1';
const EXCELJS_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
const SCAN_PROMPT = `請把照片裡的表格「完整」轉成 JSON，我要做出一張跟原本一模一樣的 Excel 表格。規則：
1. 只回覆一個 JSON 程式碼區塊，不要其他說明。格式：
{"tables":[{"title":"表格標題","info":{"項目":"內容"},"columns":["欄1","欄2"],"rows":[["值","值"]],
 "layout":{"split":1,"leftRows":0,"blankRows":0,"widths":[10,30],"footer":"","landscape":false,"right":[],"below":[]}}]}
2. 每張照片（或照片裡每個獨立的表格）是一個 table，照片順序 = tables 順序。
3. title：表格上方的標題，例如「冷作消耗品申請單」「圖面索引清冊」。
4. info：表格外面的資訊，例如公司、機種、頁次、製表人、日期，以及寫在表格外的手寫字。沒有就給 {}。
5. columns 照表頭原文。如果表格左右兩半是重複的同一組欄位（例如左右各一組 料號／品名／數量／單位），只列一組欄位，rows 先列完左半、再接右半。
6. rows：一列一筆，順序照原表；每列的格數要跟 columns 一樣，空格填 ""。夾在中間的空白列也要保留（整列 ""），表格最下面連續的空白列不要列，改寫在 layout.blankRows。
7. 手寫的內容也要抄：寫在格子裡的放進該欄；被劃掉改寫的，該欄放新的值。寫在旁邊、或劃掉的原值，另外加一欄「手寫註記」說明（例如「原：SC46」）。
8. 照片如果是橫的或倒的，先轉正再讀。看不清楚的字用 ? 代替，不要猜。
9. 料號、數字、英文大小寫照原樣，不要翻譯、不要補字。
10. layout 描述原本表格的長相：
   split：左右兩半重複欄位給 2，否則 1；leftRows：split 為 2 時，左半有幾列（含中間空白列）；
   blankRows：最下面的空白列有幾列（左右兩半時算一半的）；widths：每個欄位的相對寬度（照片上看起來的比例）；
   footer：表格下方置中的文字（例如「申請人簽名：」）；landscape：紙張是橫向給 true；
   right：info 裡哪些項目在表格右上方（例如 ["頁次"]）；below：info 裡哪些項目在表格下方（例如 ["製表人"]）。`;

let scanPhotos = [];               // { file, url }（只在這次開著的頁面裡）
let scanTables = lsGet(SCAN_DRAFT, []);
const scanSave = () => lsSet(SCAN_DRAFT, scanTables);

function renderScan() {
  const pane = $('#scanPane');
  if (!pane) return;
  const canShare = !!(navigator.canShare && navigator.share);
  pane.innerHTML = `
    <div class="pane-head"><h2>📷 照片轉 Excel</h2>${scanTables.length ? '<button type="button" class="btn" id="scClear">🗑️ 清除重來</button>' : ''}</div>
    <div class="sc-step">
      <b class="sc-no">1</b><div class="sc-body">
        <p><b>選照片</b>：表格、清冊、申請單都可以，一次可選多張。</p>
        <label class="btn sc-pick">🖼️ 選擇照片<input type="file" id="scFiles" accept="image/*" multiple hidden></label>
        <div class="sc-thumbs" id="scThumbs">${scanPhotos.map((p, i) => `<figure><img src="${p.url}" alt="照片 ${i + 1}"><button type="button" data-rm="${i}" aria-label="移除">✕</button></figure>`).join('')}</div>
      </div>
    </div>
    <div class="sc-step">
      <b class="sc-no">2</b><div class="sc-body">
        <p><b>交給 AI 讀</b>：${canShare ? '按「分享給 AI」選 Claude 或 ChatGPT，照片和說明會一起帶過去（說明也會先複製好，沒帶到就直接貼上）。' : '按「複製提示詞」，到 Claude 或 ChatGPT 貼上，再把照片一起傳上去。'}</p>
        <div class="row-btns">
          ${canShare ? '<button type="button" class="btn sc-go" id="scShare">📤 分享給 AI</button>' : ''}
          <button type="button" class="btn${canShare ? '' : ' sc-go'}" id="scCopy">📋 複製提示詞</button>
        </div>
        <details class="sc-prompt"><summary>看提示詞內容</summary><pre>${esc(SCAN_PROMPT)}</pre></details>
      </div>
    </div>
    <div class="sc-step">
      <b class="sc-no">3</b><div class="sc-body">
        <p><b>把 AI 的回覆整段貼回來</b></p>
        <textarea id="scReply" rows="4" placeholder='貼上 AI 回覆（{"tables":[…]}）'></textarea>
        <div class="row-btns"><button type="button" class="btn sc-go" id="scParse">✨ 轉成表格</button>${scanTables.length ? '<small class="muted">新貼的會接在下面</small>' : ''}</div>
      </div>
    </div>
    <div id="scTables">${scanTables.map(scanTableHtml).join('')}</div>
    ${scanTables.length ? `<div class="sc-dl"><div class="row-btns"><button type="button" class="btn sc-go" data-xlsx="copy">🖨️ 照原樣 Excel</button><button type="button" class="btn" data-xlsx="list">⬇️ 資料清單 Excel</button></div>
      <p class="hint">照原樣：排版、框線、左右兩半跟照片一樣，可以直接印。資料清單：一列一筆，方便篩選。每個表格是一個工作表。</p></div>` : ''}`;

  $('#scFiles').addEventListener('change', e => {
    [...e.target.files].forEach(f => scanPhotos.push({ file: f, url: URL.createObjectURL(f) }));
    renderScan();
  });
  $$('[data-rm]', pane).forEach(b => b.addEventListener('click', () => {
    const [p] = scanPhotos.splice(+b.dataset.rm, 1); URL.revokeObjectURL(p.url); renderScan();
  }));
  $('#scCopy').addEventListener('click', () => scanCopy().then(ok => toast(ok ? '已複製提示詞，到 AI 那邊貼上 📋' : '複製失敗，請打開「看提示詞內容」手動複製')));
  $('#scShare')?.addEventListener('click', scanShare);
  $('#scParse').addEventListener('click', () => {
    const t = $('#scReply').value.trim();
    if (!t) return toast('先把 AI 的回覆貼進來');
    try {
      const got = scanParse(t);
      scanTables.push(...got); scanSave(); renderScan();
      toast(`轉好了：${got.length} 個表格、${got.reduce((s, x) => s + x.rows.length, 0)} 列`);
      setTimeout(() => $('#scTables .sc-table:nth-last-child(' + got.length + ')')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } catch (e) { toast('看不懂這段回覆：' + e.message, 4000); }
  });
  $('#scClear')?.addEventListener('click', () => {
    if (!confirm('清除所有已轉好的表格？')) return;
    scanTables = []; scanSave(); renderScan();
  });
  $$('[data-xlsx]', pane).forEach(b => b.addEventListener('click', () => scanDownload(b.dataset.xlsx, b)));
  scanBindTables();
  scanFitPaper();
}
// 預覽像一張縮小的紙：手機上整張縮到剛好放得下，不用左右滑
function scanFitPaper() {
  $$('.sc-paper').forEach(pp => {
    const sh = pp.querySelector('.sc-sheet'); if (!sh || !pp.clientWidth) return;
    const cs = getComputedStyle(pp), inner = pp.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const z = Math.min(1, (inner - 1) / sh.offsetWidth);
    sh.style.zoom = z < 1 ? z.toFixed(3) : '';
  });
}
window.addEventListener('resize', () => { if (document.body.dataset.tab === 'scan') scanFitPaper(); });

async function scanCopy() {
  try { await navigator.clipboard.writeText(SCAN_PROMPT); return true; } catch (e) { return false; }
}
async function scanShare() {
  await scanCopy();
  const files = scanPhotos.map(p => p.file);
  const data = { text: SCAN_PROMPT, files };
  try {
    if (files.length && navigator.canShare(data)) await navigator.share(data);
    else if (files.length && navigator.canShare({ files })) await navigator.share({ files });
    else { await navigator.share({ text: SCAN_PROMPT }); if (!files.length) toast('還沒選照片：到 AI 那邊再把照片傳上去'); }
  } catch (e) {
    if (e.name !== 'AbortError') toast('沒辦法分享，提示詞已複製，請到 AI 那邊貼上並傳照片', 3600);
  }
}

// 把 AI 回覆轉成 [{title, info:[[k,v]], columns, rows}]
function scanParse(text) {
  let t = text.replace(/```(?:json)?/gi, '').trim();
  const a = t.search(/[[{]/), b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (a < 0 || b < a) throw new Error('找不到 JSON');
  let j;
  try { j = JSON.parse(t.slice(a, b + 1)); } catch (e) { throw new Error('JSON 格式不完整，可能沒貼完'); }
  let list = Array.isArray(j) ? j : j.tables || (j.rows ? [j] : null);
  if (!Array.isArray(list) || !list.length) throw new Error('裡面沒有表格');
  // 直接給一串物件（[{料號:…},…]）也接受
  if (list.every(x => x && !x.rows && !x.columns && typeof x === 'object')) list = [{ title: '', rows: list }];
  return list.map((x, i) => {
    let cols = Array.isArray(x.columns) ? x.columns.map(String) : [];
    let rows = Array.isArray(x.rows) ? x.rows : [];
    if (rows.length && !Array.isArray(rows[0]) && typeof rows[0] === 'object') {
      if (!cols.length) cols = [...new Set(rows.flatMap(r => Object.keys(r)))];
      rows = rows.map(r => cols.map(c => r[c]));
    }
    const width = Math.max(cols.length, ...rows.map(r => (r || []).length), 1);
    while (cols.length < width) cols.push('欄' + (cols.length + 1));
    rows = rows.map(r => Array.from({ length: width }, (_, k) => r && r[k] != null ? String(r[k]) : ''));
    while (rows.length && !rows[rows.length - 1].some(v => v.trim())) rows.pop();   // 尾巴的空白列交給 blankRows
    const info = x.info && typeof x.info === 'object'
      ? (Array.isArray(x.info) ? x.info : Object.entries(x.info)).map(([k, v]) => [String(k), v == null ? '' : String(v)]) : [];
    const L = x.layout || {}, int = (v, d) => Number.isFinite(+v) && +v >= 0 ? Math.round(+v) : d;
    const split = +L.split === 2 ? 2 : 1;
    const layout = {
      split, leftRows: split === 2 ? Math.min(rows.length, int(L.leftRows, Math.ceil(rows.length / 2))) : rows.length,
      blankRows: Math.min(60, int(L.blankRows, 0)),
      widths: Array.isArray(L.widths) && L.widths.length === width ? L.widths.map(w => Math.max(1, +w || 1)) : null,
      footer: String(L.footer || ''), landscape: !!L.landscape,
      right: Array.isArray(L.right) ? L.right.map(String) : [], below: Array.isArray(L.below) ? L.below.map(String) : [],
    };
    return { id: uid(), title: String(x.title || `表格 ${scanTables.length + i + 1}`), info, columns: cols, rows, layout };
  });
}

const scanOpenLay = new Set();
function scanLayout(t) {
  const n = t.columns.length, L = t.layout || (t.layout = {});
  if (L.split !== 2) L.split = 1;
  L.leftRows = L.split === 2 ? Math.min(t.rows.length, L.leftRows ?? Math.ceil(t.rows.length / 2)) : t.rows.length;
  L.blankRows = L.blankRows || 0; L.footer = L.footer || ''; L.right = L.right || []; L.below = L.below || [];
  if (!Array.isArray(L.widths) || L.widths.length !== n) L.widths = null;
  return L;
}
// 照原樣排版：回傳 { head:[欄名…], body:[[值…]…], half }，兩半時左右並排
function scanGrid(t) {
  const L = scanLayout(t), n = t.columns.length;
  const blank = () => Array(n).fill('');
  if (L.split !== 2) return { head: [...t.columns], body: [...t.rows, ...Array.from({ length: L.blankRows }, blank)], half: n };
  const left = t.rows.slice(0, L.leftRows), right = t.rows.slice(L.leftRows);
  const len = Math.max(left.length, right.length) + L.blankRows;
  return { head: [...t.columns, ...t.columns], body: Array.from({ length: len }, (_, i) => [...(left[i] || blank()), ...(right[i] || blank())]), half: n };
}
function scanInfoParts(t) {
  const L = scanLayout(t), txt = ([k, v]) => k ? `${k}：${v}` : v;
  return {
    left: t.info.filter(([k]) => !L.right.includes(k) && !L.below.includes(k)).map(txt),
    right: t.info.filter(([k]) => L.right.includes(k)).map(txt),
    below: t.info.filter(([k]) => L.below.includes(k)).map(txt),
  };
}
function scanPreviewHtml(t) {
  const g = scanGrid(t), I = scanInfoParts(t), L = t.layout;
  const w = scanColWidths(t, g), tot = w.reduce((a, b) => a + b, 0);
  return `<div class="sc-pv-title">${esc(t.title)}</div>
    ${I.left.length || I.right.length ? `<div class="sc-pv-info"><div>${I.left.map(esc).join('<br>')}</div><div>${I.right.map(esc).join('<br>')}</div></div>` : ''}
    <table class="sc-pv"><colgroup>${w.map(x => `<col style="width:${(x / tot * 100).toFixed(1)}%">`).join('')}</colgroup>
      <thead><tr>${g.head.map((c, i) => `<th class="${i === g.half && L.split === 2 ? 'mid' : ''}">${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${g.body.map(r => `<tr>${r.map((v, i) => `<td class="${i === g.half && L.split === 2 ? 'mid' : ''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    ${I.below.length ? `<div class="sc-pv-below">${I.below.map(esc).join('<br>')}</div>` : ''}
    ${L.footer ? `<div class="sc-pv-foot">${esc(L.footer)}</div>` : ''}`;
}
const scanVis = v => [...String(v ?? '')].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
// 照原樣用的欄寬（Excel 字元寬）：照比例分到整張紙，短欄位至少放得下內容
function scanColWidths(t, g) {
  const w = scanWidths(t, g.head.length), tot = w.reduce((a, b) => a + b, 0), page = t.layout.landscape ? 128 : 88;
  return w.map((x, i) => {
    const need = Math.max(scanVis(g.head[i]), ...g.body.map(r => scanVis(r[i]))) * 1.1 + 2;
    return Math.max(4, x / tot * page, Math.min(need, 16));
  });
}
// 欄寬：有 AI 給的比例就照比例，沒有就看內容長短
function scanWidths(t, total) {
  const L = scanLayout(t), n = t.columns.length;
  const vis = v => [...String(v || '')].reduce((s, ch) => s + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
  let w = L.widths || t.columns.map((c, ci) => Math.min(40, Math.max(4, ...[c, ...t.rows.map(r => r[ci])].map(vis)) + 1));
  return total > n ? [...w, ...w] : w;
}

function scanTableHtml(t, ti) {
  const L = scanLayout(t);
  const ed = (v, attrs) => `<td contenteditable="true" ${attrs}>${esc(v)}</td>`;
  return `<section class="sc-table" data-t="${ti}">
    <div class="sc-thead"><input class="sc-title" data-t="${ti}" value="${esc(t.title)}" aria-label="表格名稱">
      <button type="button" class="btn small" data-deltable="${ti}" title="刪除這個表格">🗑️</button></div>
    ${t.info.length ? `<table class="sc-info"><tbody>${t.info.map(([k, v], ii) => `<tr><th>${esc(k)}</th>${ed(v, `data-info="${ii}"`)}</tr>`).join('')}</tbody></table>` : ''}
    <div class="tbl-wrap"><table class="sc-grid"><thead><tr><th class="sc-n">#</th>${t.columns.map((c, ci) => `<th contenteditable="true" data-col="${ci}">${esc(c)}</th>`).join('')}<th></th></tr></thead>
      <tbody>${t.rows.map((r, ri) => `<tr><td class="sc-n">${ri + 1}</td>${r.map((v, ci) => ed(v, `data-r="${ri}" data-c="${ci}"`)).join('')}<td><button type="button" class="sc-x" data-delrow="${ri}" aria-label="刪除這列">✕</button></td></tr>`).join('')}</tbody></table></div>
    <div class="row-btns"><button type="button" class="btn small" data-addrow="${ti}">＋ 加一列</button><small class="muted">${t.rows.length} 列 · ${t.columns.length} 欄</small></div>
    <details class="sc-lay"${scanOpenLay.has(t.id) ? ' open' : ''} data-lay="${ti}"><summary>📐 版面（照原樣的 Excel 用）</summary>
      <div class="sc-lay-f">
        <label><input type="checkbox" data-l="split"${L.split === 2 ? ' checked' : ''}> 左右兩半</label>
        ${L.split === 2 ? `<label>左半 <input type="number" min="0" max="${t.rows.length}" data-l="leftRows" value="${L.leftRows}"> 列</label>` : ''}
        <label>下面空白 <input type="number" min="0" max="60" data-l="blankRows" value="${L.blankRows}"> 列</label>
        <label><input type="checkbox" data-l="landscape"${L.landscape ? ' checked' : ''}> 橫向紙張</label>
        <label class="sc-lay-wide">表格下方文字 <input type="text" data-l="footer" value="${esc(L.footer)}" placeholder="例：申請人簽名："></label>
      </div>
      <div class="sc-paper${L.landscape ? ' land' : ''}"><div class="sc-sheet">${scanPreviewHtml(t)}</div></div>
    </details>
  </section>`;
}

function scanBindTables() {
  $$('#scTables .sc-table').forEach(sec => {
    const t = scanTables[+sec.dataset.t];
    sec.addEventListener('input', e => {
      const el = e.target, v = el.matches('input') ? el.value : el.innerText.replace(/\n+$/, '');
      if (el.dataset.l) return;   // 版面設定在 change 處理
      if (el.matches('.sc-title')) t.title = v;
      else if (el.dataset.info != null) t.info[+el.dataset.info][1] = v;
      else if (el.dataset.col != null) t.columns[+el.dataset.col] = v;
      else if (el.dataset.r != null) t.rows[+el.dataset.r][+el.dataset.c] = v;
      scanSave();
      clearTimeout(sec._pv); sec._pv = setTimeout(() => { const pv = sec.querySelector('.sc-sheet'); if (pv) pv.innerHTML = scanPreviewHtml(t); }, 400);
    });
    sec.addEventListener('change', e => {
      const el = e.target, k = el.dataset.l; if (!k) return;
      const L = scanLayout(t);
      if (k === 'split') { L.split = el.checked ? 2 : 1; L.leftRows = el.checked ? Math.ceil(t.rows.length / 2) : t.rows.length; }
      else if (k === 'landscape') L.landscape = el.checked;
      else if (k === 'footer') L.footer = el.value;
      else L[k] = Math.max(0, Math.min(+el.max || 60, Math.round(+el.value) || 0));
      scanOpenLay.add(t.id); scanSave(); renderScan();
    });
    sec.querySelector('.sc-lay')?.addEventListener('toggle', e => { e.target.open ? (scanOpenLay.add(t.id), scanFitPaper()) : scanOpenLay.delete(t.id); });
    sec.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.delrow != null) { t.rows.splice(+b.dataset.delrow, 1); }
      else if (b.dataset.addrow != null) { t.rows.push(t.columns.map(() => '')); }
      else if (b.dataset.deltable != null) { if (!confirm(`刪除「${t.title}」？`)) return; scanTables.splice(+b.dataset.deltable, 1); }
      else return;
      scanSave(); renderScan();
    });
  });
}

let xlsxLoading = null;
function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return xlsxLoading || (xlsxLoading = new Promise((ok, no) => {
    const sc = document.createElement('script');
    sc.src = EXCELJS_SRC; sc.onload = () => ok(window.ExcelJS); sc.onerror = () => { xlsxLoading = null; no(new Error('Excel 元件載入失敗，請確認網路')); };
    document.head.appendChild(sc);
  }));
}
const scanVal = v => { const x = String(v ?? '').trim(); return /^-?\d+(\.\d+)?$/.test(x) && !/^-?0\d/.test(x) && x.length < 12 ? Number(x) : String(v ?? ''); };
const FONT = '新細明體';
const thin = { style: 'thin', color: { argb: 'FF000000' } }, med = { style: 'medium', color: { argb: 'FF000000' } };

// 照原樣：標題、表頭資訊、框線、左右兩半、空白列、頁尾、列印設定
function scanSheetCopy(ws, t) {
  const g = scanGrid(t), I = scanInfoParts(t), L = t.layout, N = g.head.length;
  // 欄寬：照比例分配到整張紙，但短欄位（料號、件號…）至少要放得下內容，不讓它被擠成兩行
  const vis = scanVis, cw = scanColWidths(t, g);
  cw.forEach((x, i) => { ws.getColumn(i + 1).width = Math.round(x * 10) / 10; });
  const lines = row => Math.max(1, ...row.map((v, i) => Math.ceil(vis(v) / Math.max(1, cw[i] - 1))));
  const font = (o = {}) => ({ name: FONT, size: 12, ...o });
  let r = 1;
  const line = (text, o = {}) => {   // 一整行合併儲存格
    const [c1, c2] = o.span || [1, N];
    if (c2 > c1) ws.mergeCells(r, c1, r, c2);
    const c = ws.getCell(r, c1); c.value = text; c.font = font(o.font); c.alignment = { vertical: 'middle', horizontal: o.align || 'left', wrapText: true };
  };
  line(t.title, { align: 'center', font: { size: 18, bold: true } }); ws.getRow(r).height = 30; r++;
  const mid = Math.max(1, Math.floor(N * 0.6));
  for (let i = 0; i < Math.max(I.left.length, I.right.length); i++, r++) {
    if (I.right.length) { line(I.left[i] || '', { span: [1, mid] }); line(I.right[i] || '', { span: [mid + 1, N], align: 'right' }); }
    else line(I.left[i] || '');
  }
  const top = r;
  ws.getRow(r).height = 22;
  g.head.forEach((h, i) => { const c = ws.getCell(r, i + 1); c.value = h; c.font = font({ bold: true }); c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
  r++;
  g.body.forEach(row => {
    ws.getRow(r).height = Math.max(21, lines(row) * 16 + 4);
    row.forEach((v, i) => { const c = ws.getCell(r, i + 1); c.value = scanVal(v); c.font = font(); c.alignment = { vertical: 'middle', wrapText: true, horizontal: typeof c.value === 'number' ? 'center' : 'left' }; });
    r++;
  });
  const bottom = r - 1;
  for (let y = top; y <= bottom; y++) for (let x = 1; x <= N; x++) {
    ws.getCell(y, x).border = {
      top: y === top ? med : thin, bottom: y === bottom || y === top ? med : thin,
      left: x === 1 || (L.split === 2 && x === g.half + 1) ? med : thin, right: x === N ? med : thin,
    };
  }
  ws.views = [{ state: 'frozen', ySplit: top }];
  ws.pageSetup = { paperSize: 9, orientation: L.landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: g.body.length <= 45 ? 1 : 0,
    horizontalCentered: true, margins: { left: .4, right: .4, top: .5, bottom: .5, header: .2, footer: .2 }, printTitlesRow: `${top}:${top}` };
  r++;
  I.below.forEach(x => { line(x); r++; });
  if (L.footer) { line(L.footer, { align: 'center' }); ws.getRow(r).height = 26; }
}
// 資料清單：一列一筆，有篩選，方便整理
function scanSheetList(ws, t) {
  const w = scanWidths(t, t.columns.length);
  ws.columns = t.columns.map((c, i) => ({ header: c, width: Math.min(45, Math.max(6, w[i] * (t.layout?.widths ? 1.2 : 1) + 1)) }));
  t.rows.forEach(r => ws.addRow(r.map(scanVal)));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2F7' } };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.columns.length } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (t.info.length) {
    const c = t.columns.length + 2;
    t.info.forEach(([k, v], i) => { ws.getCell(i + 1, c).value = k; ws.getCell(i + 1, c).font = { bold: true }; ws.getCell(i + 1, c + 1).value = v; });
    ws.getColumn(c).width = 10; ws.getColumn(c + 1).width = 30;
  }
}
async function scanDownload(mode, btn) {
  btn.disabled = true;
  try {
    const EX = await loadExcelJS();
    const wb = new EX.Workbook(), used = new Set();
    scanTables.forEach((t, i) => {
      let name = (t.title || `表格${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || `表格${i + 1}`, n = name, k = 2;
      while (used.has(n)) n = `${name.slice(0, 26)}_${k++}`;
      used.add(n);
      const ws = wb.addWorksheet(n);
      mode === 'copy' ? scanSheetCopy(ws, t) : scanSheetList(ws, t);
    });
    const d = new Date(), p = v => String(v).padStart(2, '0');
    const fname = `${scanTables.length === 1 ? scanTables[0].title.replace(/[\\/:*?"<>|]/g, '') : '照片轉檔'}_${mode === 'copy' ? '照原樣' : '清單'}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.xlsx`;
    const blob = new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Excel 下載好了 ✓');
  } catch (e) { toast(e.message, 3600); }
  finally { btn.disabled = false; }
}
