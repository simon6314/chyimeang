// 照片轉 Excel：不用 API 金鑰。
// 流程：選照片 → 連同提示詞分享（或複製）給 Claude / ChatGPT → 把回覆貼回來 → 檢查、修改表格 → 下載 .xlsx
// 資料只留在這台裝置（草稿存在瀏覽器），不會上傳到試算表。
const SCAN_DRAFT = 'cm_scan_draft_v1';
const XLSX_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
const SCAN_PROMPT = `請把照片裡的表格「完整」轉成 JSON，我要匯入 Excel。規則：
1. 只回覆一個 JSON 程式碼區塊，不要其他說明。格式：
{"tables":[{"title":"表格標題","info":{"項目":"內容"},"columns":["欄1","欄2"],"rows":[["值","值"]]}]}
2. 每張照片（或照片裡每個獨立的表格）是一個 table，照片順序 = tables 順序。
3. title：表格上方的標題，例如「冷作消耗品申請單」「圖面索引清冊」。
4. info：表格外面的資訊，例如公司、機種、頁次、製表人、日期，以及寫在表格外的手寫字。沒有就給 {}。
5. columns 照表頭原文。如果表格左右兩半是重複的同一組欄位（例如左右各一組 料號／品名／數量／單位），合併成一組欄位：先列完左半，再接右半。
6. rows：一列一筆，順序照原表，整列空白的不要；每列的格數要跟 columns 一樣，空格填 ""。
7. 手寫的內容也要抄：寫在格子裡的放進該欄；被劃掉改寫的，該欄放新的值。寫在旁邊、或劃掉的原值，另外加一欄「手寫註記」說明（例如「原：SC46」）。
8. 照片如果是橫的或倒的，先轉正再讀。看不清楚的字用 ? 代替，不要猜。
9. 料號、數字、英文大小寫照原樣，不要翻譯、不要補字。`;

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
    ${scanTables.length ? `<div class="sc-dl"><button type="button" class="btn sc-go" id="scXlsx">⬇️ 下載 Excel（${scanTables.length} 個工作表）</button>
      <p class="hint">下載前可以直接點表格裡的字修改。每個表格會變成 Excel 裡的一個工作表。</p></div>` : ''}`;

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
  $('#scXlsx')?.addEventListener('click', scanDownload);
  scanBindTables();
}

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
    rows = rows.map(r => Array.from({ length: width }, (_, k) => r && r[k] != null ? String(r[k]) : ''))
      .filter(r => r.some(v => v.trim()));
    const info = x.info && typeof x.info === 'object'
      ? (Array.isArray(x.info) ? x.info : Object.entries(x.info)).map(([k, v]) => [String(k), v == null ? '' : String(v)]) : [];
    return { id: uid(), title: String(x.title || `表格 ${scanTables.length + i + 1}`), info, columns: cols, rows };
  });
}

function scanTableHtml(t, ti) {
  const ed = (v, attrs) => `<td contenteditable="true" ${attrs}>${esc(v)}</td>`;
  return `<section class="sc-table" data-t="${ti}">
    <div class="sc-thead"><input class="sc-title" data-t="${ti}" value="${esc(t.title)}" aria-label="表格名稱">
      <button type="button" class="btn small" data-deltable="${ti}" title="刪除這個表格">🗑️</button></div>
    ${t.info.length ? `<table class="sc-info"><tbody>${t.info.map(([k, v], ii) => `<tr><th>${esc(k)}</th>${ed(v, `data-info="${ii}"`)}</tr>`).join('')}</tbody></table>` : ''}
    <div class="tbl-wrap"><table class="sc-grid"><thead><tr><th class="sc-n">#</th>${t.columns.map((c, ci) => `<th contenteditable="true" data-col="${ci}">${esc(c)}</th>`).join('')}<th></th></tr></thead>
      <tbody>${t.rows.map((r, ri) => `<tr><td class="sc-n">${ri + 1}</td>${r.map((v, ci) => ed(v, `data-r="${ri}" data-c="${ci}"`)).join('')}<td><button type="button" class="sc-x" data-delrow="${ri}" aria-label="刪除這列">✕</button></td></tr>`).join('')}</tbody></table></div>
    <div class="row-btns"><button type="button" class="btn small" data-addrow="${ti}">＋ 加一列</button><small class="muted">${t.rows.length} 列 · ${t.columns.length} 欄</small></div>
  </section>`;
}

function scanBindTables() {
  $$('#scTables .sc-table').forEach(sec => {
    const t = scanTables[+sec.dataset.t];
    sec.addEventListener('input', e => {
      const el = e.target, v = el.matches('input') ? el.value : el.innerText.replace(/\n+$/, '');
      if (el.matches('.sc-title')) t.title = v;
      else if (el.dataset.info != null) t.info[+el.dataset.info][1] = v;
      else if (el.dataset.col != null) t.columns[+el.dataset.col] = v;
      else if (el.dataset.r != null) t.rows[+el.dataset.r][+el.dataset.c] = v;
      scanSave();
    });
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
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return xlsxLoading || (xlsxLoading = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = XLSX_SRC; s.onload = () => ok(window.XLSX); s.onerror = () => { xlsxLoading = null; no(new Error('Excel 元件載入失敗，請確認網路')); };
    document.head.appendChild(s);
  }));
}
async function scanDownload() {
  const btn = $('#scXlsx'); btn.disabled = true;
  try {
    const X = await loadXlsx();
    const wb = X.utils.book_new(), used = new Set();
    scanTables.forEach((t, i) => {
      const aoa = [[t.title]];
      t.info.forEach(([k, v]) => aoa.push([k, v]));
      aoa.push([], t.columns, ...t.rows.map(r => r.map(v => /^-?\d+(\.\d+)?$/.test(v.trim()) && !/^0\d/.test(v.trim()) ? Number(v) : v)));
      const ws = X.utils.aoa_to_sheet(aoa);
      ws['!cols'] = t.columns.map((c, ci) => ({ wch: Math.min(40, Math.max(6, ...[c, ...t.rows.map(r => r[ci])].map(v => [...String(v || '')].reduce((s, ch) => s + (ch.charCodeAt(0) > 255 ? 2 : 1), 0) + 2))) }));
      let name = (t.title || `表格${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || `表格${i + 1}`, n = name, k = 2;
      while (used.has(n)) n = `${name.slice(0, 26)}_${k++}`;
      used.add(n);
      X.utils.book_append_sheet(wb, ws, n);
    });
    const d = new Date(), p = v => String(v).padStart(2, '0');
    const fname = `照片轉檔_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.xlsx`;
    const blob = new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Excel 下載好了 ✓');
  } catch (e) { toast(e.message, 3600); }
  finally { btn.disabled = false; }
}
