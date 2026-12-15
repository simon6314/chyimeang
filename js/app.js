// 零件資料庫：畫面
const ICON = { cust: '👥', docs: '📄', mach: '🛠️', todo: '✅' };
const TITLE = { cust: '客戶紀錄', docs: '零件文件', mach: '機台零件', todo: '待辦事項' };
let route = { tab: 'search', id: '' };
let searchScope = 'all';

// ── 小工具 ──
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}
function busy(on, text, pct) {
  $('#busy').classList.toggle('hidden', !on);
  if (text) $('#busyText').textContent = text;
  $('#busyBar').style.width = (pct == null ? 0 : pct) + '%';
  $('#busyBar').parentElement.classList.toggle('hidden', pct == null);
}
// reuse=false 會換一個新的視窗（清掉舊的事件），同一個視窗重畫內容時用 reuse=true
function openModal(html, cls = '', reuse = false) {
  let s = $('#sheet');
  if (!reuse) { const n = s.cloneNode(false); s.replaceWith(n); s = n; }
  s.className = 'sheet ' + cls; s.innerHTML = html;
  $('#modal').classList.remove('hidden'); document.body.classList.add('locked');
  setTimeout(() => { const f = s.querySelector('[autofocus]'); if (f && matchMedia('(min-width: 760px)').matches) f.focus(); }, 50);
  return s;
}
function closeModal() { $('#modal').classList.add('hidden'); document.body.classList.remove('locked'); $('#sheet').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#dialog').classList.contains('hidden')) return; if (!$('#lightbox').classList.contains('hidden')) closeLightbox(); else if (!$('#modal').classList.contains('hidden')) closeModal(); } });
// 確認／密碼用另一層小視窗，不會把正在編輯的內容關掉
function dialog(html) {
  const d = $('#dialog'); d.innerHTML = `<div class="sheet small">${html}</div>`; d.classList.remove('hidden');
  return d.firstElementChild;
}
function closeDialog() { $('#dialog').classList.add('hidden'); $('#dialog').innerHTML = ''; }
function confirmBox(msg, okText = '刪除') {
  return new Promise(ok => {
    const s = dialog(`<h3>${esc(msg)}</h3><div class="row-btns"><button type="button" data-v="0">取消</button><button type="button" class="danger" data-v="1">${esc(okText)}</button></div>`);
    s.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { closeDialog(); ok(b.dataset.v === '1'); } });
  });
}
async function withAuth(fn) {
  try { return await fn(); } catch (err) {
    if (!err.auth) throw err;
    const pw = await askPassword();
    if (pw == null) throw new Error('需要密碼才能使用');
    Api.token = pw; lsSet(TOKEN_KEY, pw);
    return withAuth(fn);
  }
}
function askPassword() {
  busy(false);
  return new Promise(ok => {
    const s = dialog(`<h3>🔒 請輸入密碼</h3><p class="muted">這個資料庫有設定密碼。</p>
      <input type="password" id="pw" autocomplete="current-password"><div class="row-btns"><button type="button" data-v="0">取消</button><button type="button" class="primary" data-v="1">確定</button></div>`);
    setTimeout(() => $('#pw').focus(), 50);
    const done = v => { const val = $('#pw').value; closeDialog(); ok(v ? val : null); };
    s.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v === '1'); });
    $('#pw').addEventListener('keydown', e => { if (e.key === 'Enter') done(true); });
  });
}
function setSync(state, text) {
  const b = $('#syncBtn'); b.dataset.state = state; $('#syncText').textContent = text;
}
async function sync(quiet) {
  if (!configured()) return;
  setSync('busy', '同步中');
  try { await withAuth(() => Store.refresh()); setSync('ok', '已同步'); render(); }
  catch (err) { setSync('err', Store.loaded ? '離線（顯示上次資料）' : '同步失敗'); if (!quiet) toast('同步失敗：' + err.message); }
}
$('#syncBtn').addEventListener('click', () => sync());

// ── 照片：預覽、放大 ──
function photoStrip(ids, w = 300) {
  if (!ids || !ids.length) return '';
  return `<div class="photos">${ids.map(id => `<button type="button" class="ph" data-zoom="${esc(id)}">${imgTag(id, w)}</button>`).join('')}</div>`;
}
let lbList = [], lbIdx = 0;
function openLightbox(ids, idx) {
  lbList = ids; lbIdx = idx;
  const lb = $('#lightbox');
  lb.innerHTML = `<button type="button" class="lb-x" data-lb="x" aria-label="關閉">✕</button>
    ${ids.length > 1 ? '<button type="button" class="lb-nav l" data-lb="-1">‹</button><button type="button" class="lb-nav r" data-lb="1">›</button>' : ''}
    <div class="lb-img">${imgTag(ids[idx], 1600)}</div>
    <div class="lb-bar"><span>${idx + 1} / ${ids.length}</span><a href="${viewUrl(ids[idx])}" target="_blank" rel="noopener">在 Google Drive 開啟 ↗</a></div>`;
  lb.classList.remove('hidden');
}
function closeLightbox() { $('#lightbox').classList.add('hidden'); $('#lightbox').innerHTML = ''; }
$('#lightbox').addEventListener('click', e => {
  const b = e.target.closest('[data-lb]');
  if (!b) { if (e.target.id === 'lightbox' || e.target.classList.contains('lb-img')) closeLightbox(); return; }
  if (b.dataset.lb === 'x') return closeLightbox();
  openLightbox(lbList, (lbIdx + Number(b.dataset.lb) + lbList.length) % lbList.length);
});
document.addEventListener('click', e => {
  const z = e.target.closest('[data-zoom]'); if (!z) return;
  e.preventDefault(); e.stopPropagation();
  const strip = z.closest('.photos');
  const ids = strip ? $$('[data-zoom]', strip).map(x => x.dataset.zoom) : [z.dataset.zoom];
  openLightbox(ids, ids.indexOf(z.dataset.zoom));
});

// ── 路由 ──
function parseHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  const [tab, ...rest] = h.split('/');
  return { tab: ['search', 'cust', 'docs', 'mach', 'todo', 'scan'].includes(tab) ? tab : 'search', id: rest.join('/') };
}
function go(tab, id = '') { location.hash = '#' + tab + (id ? '/' + encodeURIComponent(id) : ''); }
window.addEventListener('hashchange', () => { if (!$('#modal').classList.contains('hidden')) closeModal(); closeLightbox(); route = parseHash(); render(); window.scrollTo(0, 0); });
function render() {
  route = parseHash();
  ['search', 'cust', 'docs', 'mach', 'todo', 'scan'].forEach(t => $('#v-' + t).classList.toggle('hidden', t !== route.tab));
  $$('[data-tab]').forEach(a => a.classList.toggle('on', a.dataset.tab === route.tab));
  document.body.dataset.tab = route.tab;
  if (route.tab === 'search') renderSearch();
  if (route.tab === 'cust') renderCust();
  if (route.tab === 'docs') renderDocs();
  if (route.tab === 'mach') renderMach();
  if (route.tab === 'todo') renderTodo();
  if (route.tab === 'scan') renderScan();
}

// ═══════════════ 全域搜尋 ═══════════════
const qInput = $('#q');
let qTimer;
let qComposing = false;
qInput.addEventListener('compositionstart', () => { qComposing = true; });
qInput.addEventListener('compositionend', () => { qComposing = false; renderSearch(); });
qInput.addEventListener('input', e => { $('#qClear').classList.toggle('hidden', !qInput.value); if (qComposing || e.isComposing) return; clearTimeout(qTimer); qTimer = setTimeout(renderSearch, 120); });
$('#qClear').addEventListener('click', () => { qInput.value = ''; $('#qClear').classList.add('hidden'); renderSearch(); qInput.focus(); });
$('#scope').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; searchScope = b.dataset.s; $$('#scope button').forEach(x => x.classList.toggle('on', x === b)); renderSearch(); });

const isEvent = k => Parse.EVENT_LABELS.includes(k);
const MULTI_INFO = ['機型', '型號', '序號', '專案代號'];
const recEvent = r => (r.items || []).filter(i => i.key && isEvent(i.key));
function custHit(r, q) {
  const items = (r.items || []).filter(i => !i.key);
  const tokens = tokenize(q);
  const hitItems = items.filter(i => tokens.some(t => norm(itemText(i)).includes(t)));
  const show = (hitItems.length ? hitItems : items).slice(0, 6);
  return `<a class="hit" href="#cust/${encodeURIComponent(r.customer)}" data-rec="${esc(r.id)}">
    <div class="hit-top"><b>${highlight(r.customer || '（未填客戶）', q)}</b><small>${fmtDay(r.time)}</small></div>
    ${show.length ? `<div class="chips">${show.map(i => `<span class="chip">${highlight(itemText(i), q)}</span>`).join('')}${items.length > show.length ? `<span class="chip more">+${items.length - show.length}</span>` : ''}</div>` : ''}
    ${(r.items || []).some(i => i.key && !isEvent(i.key) && MULTI_INFO.includes(i.key)) ? `<div class="chips">${r.items.filter(i => i.key && MULTI_INFO.includes(i.key)).map(i => `<span class="chip info">${esc(i.key)} ${highlight(i.value, q)}</span>`).join('')}</div>` : ''}
    <p class="hit-text">${highlight(recEvent(r).map(i => i.value).join(' ') || r.text, q)}</p>
    ${r.photos && r.photos.length ? `<small class="muted">📷 ${r.photos.length} 張照片</small>` : ''}</a>`;
}
function docHit(d, q) {
  return `<button type="button" class="hit doc-hit" data-doc="${esc(d.id)}">
    <div class="doc-thumb sm">${docThumb(d, 160)}</div>
    <div><div class="hit-top"><b>${highlight(d.name, q)}</b></div>
    <small class="muted">${[d.category, d.tags].filter(Boolean).map(x => highlight(x, q)).join(' · ')}${d.category || d.tags ? ' · ' : ''}${docType(d)} · ${fmtDay(d.time)}</small></div></button>`;
}
function todoHit(t, q) {
  const done = t.done === true || t.done === 'TRUE' || t.done === 'true';
  return `<button type="button" class="hit todo-hit${done ? ' done' : ''}" data-todohit="${esc(t.id)}">
    <div class="hit-top"><span class="tk">${done ? '✓' : ''}</span><b>${highlight(t.text, q)}</b></div>
    <small class="muted">${done ? `✔️ 已完成 · ${fmtDay(t.doneAt || t.updated)}` : `⏳ 未完成 · 建立於 ${fmtDay(t.time)}`}</small></button>`;
}
function machHit(m, q) {
  return `<a class="hit" href="#mach/${encodeURIComponent(m.machine)}">
    <div class="hit-top"><b>${highlight(m.part || m.partNo, q)}</b>${m.qty ? `<span class="qty">合計 ${esc(m.qty)}${esc(m.unit || '')}</span>` : ''}</div>
    <small class="muted">🛠️ ${highlight(m.machine || '（未填機台）', q)}${m.partNo ? ' · 🏷️ ' + highlight(m.partNo, q) : ''}${m.position ? ' · 📍 ' + highlight(m.position, q) : ''}${m.setQty ? ` · ${(m.per && m.per !== '1') ? '每組×' + esc(m.per) + '，' : ''}${esc(m.setQty)}` : ''}${m.photos && m.photos.length ? ' · 📷 ' + m.photos.length : ''}</small></a>`;
}
function renderSearch() {
  const q = qInput.value.trim();
  const box = $('#qResults');
  if (!q) {
    const nCustomers = new Set(Store.cust.map(r => r.customer)).size, nMach = new Set(Store.mach.map(r => r.machine)).size;
    box.innerHTML = `<div class="stats">
      <a href="#cust"><b>${nCustomers}</b><small>位客戶</small><em>${Store.cust.length} 筆紀錄</em></a>
      <a href="#docs"><b>${Store.docs.length}</b><small>份文件</small><em>PDF・圖片</em></a>
      <a href="#mach"><b>${nMach}</b><small>台機台</small><em>${Store.mach.length} 筆零件</em></a></div>
      ${recentHtml()}`;
    return;
  }
  const groups = ['cust', 'docs', 'mach', 'todo'].filter(k => searchScope === 'all' || searchScope === k).map(k => {
    const r = rank(Store[k], q, Fields[k]);
    const render = { cust: custHit, docs: docHit, mach: machHit, todo: todoHit }[k];
    return { k, full: r.full, partial: r.partial, render };
  });
  const total = groups.reduce((n, g) => n + g.full.length, 0);
  // 先只顯示每一類找到幾筆，點了才展開（只看某一類時直接展開）
  const single = searchScope !== 'all';
  box.innerHTML = `<p class="sum">「${esc(q)}」找到 <b>${total}</b> 筆${single ? '' : '，點一類展開'}</p>` + groups.map(g => {
    if (!g.full.length && !g.partial.length) return single ? `<div class="empty">${TITLE[g.k]}裡沒有符合的資料</div>` : `<div class="group g-card empty-g"><div class="g-head"><span>${ICON[g.k]} ${TITLE[g.k]}</span><span class="cnt">0</span></div></div>`;
    const open = single || openGroups.has(g.k);
    const names = g.full.slice(0, 3).map(x => ({ cust: x.customer, docs: x.name, mach: x.part || x.partNo, todo: x.text }[g.k])).filter(Boolean);
    const LIMIT = single ? 200 : 30;
    return `<div class="group g-card${open ? ' open' : ''}">
      ${single ? '' : `<button type="button" class="g-head" data-gtoggle="${g.k}"><span>${ICON[g.k]} ${TITLE[g.k]}</span><span class="cnt">${g.full.length}<small> 筆</small></span>${g.partial.length ? `<span class="pcnt">部分符合 ${g.partial.length}</span>` : ''}<i>${open ? '▾' : '▸'}</i>
        ${!open && names.length ? `<small class="g-peek">${names.map(n => highlight(String(n).split('\n')[0].slice(0, 30), q)).join('、')}${g.full.length > names.length ? '…' : ''}</small>` : ''}</button>`}
      ${open ? `<div class="g-body"><div class="hits">${g.full.slice(0, LIMIT).map(x => g.render(x, q)).join('')}</div>
        ${g.full.length > LIMIT ? `<button type="button" class="more-btn" data-scope="${g.k}">看全部 ${g.full.length} 筆 →</button>` : ''}
        ${g.partial.length ? `<details class="partial"><summary>部分符合 ${g.partial.length} 筆</summary><div class="hits">${g.partial.slice(0, 30).map(x => g.render(x, q)).join('')}</div></details>` : ''}</div>` : ''}</div>`;
  }).join('');
}
const openGroups = new Set();
$('#qResults').addEventListener('click', e => {
  const gt = e.target.closest('[data-gtoggle]');
  if (gt) { const k = gt.dataset.gtoggle; openGroups.has(k) ? openGroups.delete(k) : openGroups.add(k); renderSearch(); return; }
  const m = e.target.closest('[data-scope]');
  if (m) { $$('#scope button').find(b => b.dataset.s === m.dataset.scope).click(); return; }
  const d = e.target.closest('[data-doc]');
  if (d) openDoc(d.dataset.doc);
  const th = e.target.closest('[data-todohit]');
  if (th) { const t = Store.todo.find(x => x.id === th.dataset.todohit); if (t) editTodo(t); }
  const r = e.target.closest('[data-rec]');
  if (r) sessionStorage.setItem('cm_focus', r.dataset.rec);
});
function recentHtml() {
  const all = [
    ...Store.cust.map(x => ({ k: 'cust', t: x.updated || x.time, x })),
    ...Store.docs.map(x => ({ k: 'docs', t: x.time, x })),
    ...Store.mach.map(x => ({ k: 'mach', t: x.updated || x.time, x })),
  ].sort((a, b) => String(b.t).localeCompare(String(a.t))).slice(0, 8);
  if (!all.length) return `<div class="welcome"><h3>開始建立你的資料庫</h3>
    <ol><li><a href="#cust">👥 客戶紀錄</a>：像傳訊息一樣打一段話，記下客戶資料和用了哪些耗材、零件，可以附照片。</li>
    <li><a href="#docs">📄 零件文件</a>：上傳零件的 PDF 或照片，用你取的名字存進 Google Drive。</li>
    <li><a href="#mach">🛠️ 機台零件</a>：打「A機台 用到 B零件 在C位置 總共用到4個」，自動整理成零件表。</li>
    <li>回到這裡搜尋，例如「M20x50L 螺絲」，三邊有用到的都會列出來。</li></ol></div>`;
  return `<h3 class="sec-title">最近更新</h3><div class="hits">${all.map(({ k, x }) => k === 'cust' ? custHit(x, '') : k === 'docs' ? docHit(x, '') : machHit(x, '')).join('')}</div>`;
}

// ═══════════════ 聊天輸入框（客戶、機台共用）═══════════════
function composer(el, { placeholder, kind, onSend }) {
  el.innerHTML = `<div class="att hidden"></div>
    <div class="comp-row">
      <label class="cam" title="加照片"><input type="file" accept="image/*" multiple hidden><span>📷</span></label>
      <textarea rows="1" placeholder="${esc(placeholder)}" enterkeyhint="send"></textarea>
      <button type="button" class="send" aria-label="送出">➤</button>
    </div>`;
  const ta = $('textarea', el), att = $('.att', el), fileIn = $('input', el);
  let files = [];
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
  const paint = () => {
    att.classList.toggle('hidden', !files.length);
    att.innerHTML = files.map((f, i) => `<span class="att-item"><img src="${f.url}" alt=""><button type="button" data-rm="${i}" aria-label="移除">✕</button></span>`).join('');
  };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) { e.preventDefault(); send(); } });
  fileIn.addEventListener('change', () => { [...fileIn.files].forEach(f => files.push({ file: f, url: URL.createObjectURL(f) })); fileIn.value = ''; paint(); });
  att.addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { files.splice(+b.dataset.rm, 1); paint(); } });
  const send = () => {
    const text = ta.value.trim();
    if (!text && !files.length) { ta.focus(); return; }
    onSend(text, files.slice(), () => { ta.value = ''; files = []; paint(); grow(); });
  };
  $('.send', el).addEventListener('click', send);
}
// 預覽視窗裡的照片（新加的＋已經存好的）
function photoEditor(existing, pending) {
  return `<div class="field"><label>照片</label><div class="pe">
    ${existing.map((id, i) => `<span class="att-item">${imgTag(id, 200)}<button type="button" data-rmold="${i}" aria-label="移除">✕</button></span>`).join('')}
    ${pending.map((f, i) => `<span class="att-item"><img src="${f.url}" alt=""><button type="button" data-rmnew="${i}" aria-label="移除">✕</button></span>`).join('')}
    <label class="add-ph"><input type="file" accept="image/*" multiple hidden data-addph>＋ 照片</label></div></div>`;
}
function bindPhotoEditor(sheet, st, repaint) {
  sheet.addEventListener('click', e => {
    const a = e.target.closest('[data-rmold]'), b = e.target.closest('[data-rmnew]');
    if (a) { st.removed.push(st.photos.splice(+a.dataset.rmold, 1)[0]); repaint(); }
    if (b) { st.pending.splice(+b.dataset.rmnew, 1); repaint(); }
  });
  sheet.addEventListener('change', e => {
    if (!e.target.matches('[data-addph]')) return;
    [...e.target.files].forEach(f => st.pending.push({ file: f, url: URL.createObjectURL(f) }));
    repaint();
  });
}
async function uploadPhotos(pending, kind, prefix) {
  const ids = [];
  for (let i = 0; i < pending.length; i++) {
    busy(true, `上傳照片 ${i + 1} / ${pending.length}`, Math.round(i / pending.length * 100));
    const stamp = nowIso().replace(/[-:T]/g, '').slice(0, 12);
    const r = await withAuth(() => uploadFile(pending[i].file, kind, `${prefix}_${stamp}_${i + 1}.jpg`));
    ids.push(r.id);
  }
  return ids;
}

// 篩選框：打字時只更新下面的結果，不重建輸入框；注音選字中不篩選（iPhone 才不會直接送出注音）
function mountFilter(pane, view, head, results, inputId, onChange, count) {
  if (pane.dataset.view === view && $('#' + inputId, pane)) {
    $('.f-results', pane).innerHTML = results;
    if (count != null) { const c = $('.f-count', pane); if (c) c.textContent = count; }
    return;
  }
  pane.dataset.view = view;
  pane.innerHTML = head + `<div class="f-results">${results}</div>`;
  const f = $('#' + inputId, pane);
  let composing = false;
  f.addEventListener('compositionstart', () => { composing = true; });
  f.addEventListener('compositionend', () => { composing = false; onChange(f.value); });
  f.addEventListener('input', e => { if (composing || e.isComposing) return; onChange(f.value); });
}
// ═══════════════ 1. 客戶紀錄 ═══════════════
// 客戶 → 機台（機種＋專案代號，同一個機種可以有好幾台）→ 每一台的事件紀錄、零件耗材
const MODEL_KEYS = ['機型', '型號', '機種'];
const PROJ_KEYS = ['專案代號', '專案', '工號'];
const recModel = r => ((r.items || []).find(i => i.key && MODEL_KEYS.includes(i.key)) || {}).value || '';
const recProj = r => ((r.items || []).find(i => i.key && PROJ_KEYS.includes(i.key)) || {}).value || '';
const unitKey = (model, proj) => norm(model) + '|' + norm(proj);
const unitLabel = u => u.model + (u.proj ? ' · ' + u.proj : '');
function customers() {
  const map = {};
  Store.cust.forEach(r => {
    const k = r.customer || '（未填客戶）';
    const c = map[k] || (map[k] = { name: k, recs: [], last: '' });
    c.recs.push(r);
    if (String(r.time) > c.last) c.last = String(r.time);
  });
  Store.cmod.forEach(c => { if (c.customer && !map[c.customer]) map[c.customer] = { name: c.customer, recs: [], last: String(c.updated || c.time || '') }; });
  return Object.values(map).sort((a, b) => b.last.localeCompare(a.last));
}
// 客戶資料（電話、地址…），機種／專案／事件不算
function custInfo(recs) {
  const info = {};
  recs.slice().sort((a, b) => String(a.time).localeCompare(String(b.time))).forEach(r => (r.items || []).forEach(it => {
    if (!it.key || isEvent(it.key) || it.key === '日期' || MODEL_KEYS.includes(it.key) || PROJ_KEYS.includes(it.key)) return;
    if (it.key === '序號') { const a = (info[it.key] || '').split('、').filter(Boolean); if (!a.includes(it.value)) a.push(it.value); info[it.key] = a.join('、'); }
    else info[it.key] = it.value;
  }));
  return info;
}
// 零件耗材彙整：同一個料號／名稱／規格算一種
function partsOf(recs) {
  const parts = {};
  recs.slice().sort((a, b) => String(a.time).localeCompare(String(b.time))).forEach(r => (r.items || []).forEach(it => {
    if (it.key) return;
    const k = norm((it.partNo || '') + '|' + it.name + '|' + it.spec);
    const p = parts[k] || (parts[k] = { partNo: it.partNo || '', name: it.name, spec: it.spec, times: 0, qty: '', unit: '', last: '' });
    p.times++; if (it.qty) { p.qty = it.qty; p.unit = it.unit || ''; } p.last = r.time;
  }));
  return Object.values(parts).sort((a, b) => String(b.last).localeCompare(String(a.last)));
}
// 這位客戶的每一台機台
function custUnits(customer, recs) {
  const map = {};
  const get = (model, proj) => { const k = unitKey(model, proj); return map[k] || (map[k] = { key: k, model, proj, rec: null, recs: [], first: '' }); };
  Store.cmod.filter(c => c.customer === customer && c.model).forEach(c => { get(c.model, c.projectNo || '').rec = c; });
  recs.forEach(r => { const m = recModel(r); if (!m) return; const u = get(m, recProj(r)); u.recs.push(r); if (!u.first || String(r.time) < u.first) u.first = String(r.time); });
  const d = u => String((u.rec && (u.rec.orderDate || u.rec.shipDate)) || u.first || '9');
  return Object.values(map).sort((a, b) => d(a).localeCompare(d(b)) || a.model.localeCompare(b.model));
}
const fmtD = v => v ? fmtDay(String(v).slice(0, 10)) : '';
function recBubble(r) {
  const chips = (r.items || []).filter(i => i.key && !isEvent(i.key));
  return `<div class="bubble" id="rec-${esc(r.id)}">
    <div class="b-top"><small>📅 ${fmtDay(r.time)}</small><span><button type="button" class="link" data-edit-cust="${esc(r.id)}">編輯</button></span></div>
    ${chips.length ? `<div class="chips">${chips.map(i => `<span class="chip info">${esc(i.key)}：${esc(i.value)}</span>`).join('')}</div>` : ''}
    ${recEvent(r).map(i => `<div class="event"><b>${esc(i.key)}</b><p>${esc(i.value)}</p></div>`).join('') || (r.text ? `<p>${esc(r.text)}</p>` : '')}
    ${(r.items || []).some(i => !i.key) ? `<div class="chips">${r.items.filter(i => !i.key).map(i => `<span class="chip">${i.partNo ? `<em class="pn">${esc(i.partNo)}</em> ` : ''}${esc(itemText(i))}</span>`).join('')}</div>` : ''}
    ${recEvent(r).length && r.text ? `<details class="orig-d"><summary>原文</summary><p>${esc(r.text)}</p></details>` : ''}
    ${photoStrip(r.photos)}</div>`;
}
function partsTable(parts) {
  // 手機用清單、電腦用表格
  return `<div class="plist-m">${parts.map(x => `<div class="pm"><div><b>${esc(x.name)}</b>${x.spec ? ` <span>${esc(x.spec)}</span>` : ''}${x.qty ? `<em class="qty">${esc(x.qty)}${esc(x.unit)}</em>` : ''}</div>
    <small class="muted">${x.partNo ? `料號 <span class="pn">${esc(x.partNo)}</span> · ` : ''}${x.times} 次 · 最後 ${fmtDay(x.last)}</small></div>`).join('')}</div>
  <div class="tbl-wrap tbl-d"><table class="tbl"><thead><tr><th>料號</th><th>名稱</th><th>規格</th><th>數量</th><th>次數</th><th>最後</th></tr></thead><tbody>
    ${parts.map(x => `<tr><td class="pn">${esc(x.partNo || '—')}</td><td><b>${esc(x.name)}</b></td><td>${esc(x.spec)}</td><td class="num">${esc(x.qty)}${esc(x.unit)}</td><td>${x.times}</td><td class="nowrap">${fmtDay(x.last)}</td></tr>`).join('')}</tbody></table></div>`;
}
let custFilter = '', custOpenUnit = '';
function renderCust() {
  // 換到別的客戶頁面時，輸入框的客戶跟著換
  if (renderCust.last !== route.id) { if (!(custPicked && custPicked === route.id)) custUnit = null; custPicked = ''; custOpenUnit = ''; renderCust.last = route.id; }
  paintCustPick();
  const pane = $('#custPane');
  const name = route.id;
  if (!name) {
    const list = customers();
    const shown = custFilter ? rank(list, custFilter, c => [[c.name, 3], [c.recs.map(r => (r.items || []).map(i => i.key ? i.value : itemText(i) + ' ' + (i.partNo || '')).join(' ')).join(' ') + ' ' + Store.cmod.filter(x => x.customer === c.name).map(x => x.model + ' ' + (x.projectNo || '')).join(' '), 1]]).full : list;
    mountFilter(pane, 'custList', `<div class="pane-head"><h2>👥 客戶紀錄</h2><span class="muted f-count">${list.length} 位客戶 · ${Store.cust.length} 筆</span></div>
      <div class="filter"><input type="search" id="custFilter" placeholder="篩選客戶、機種、專案代號、零件…" value="${esc(custFilter)}"></div>`,
      `${shown.length ? `<div class="cards">${shown.map(c => {
        const units = custUnits(c.name, c.recs);
        return `<a class="card cust-card" href="#cust/${encodeURIComponent(c.name)}">
          <div class="avatar">${esc([...c.name][0] || '?')}</div>
          <div class="cc-main"><b>${highlight(c.name, custFilter)}</b>
          <small class="muted">${units.length} 台機台 · ${c.recs.length} 筆紀錄${c.last ? ' · ' + fmtDay(c.last) : ''}</small>
          ${units.length ? `<div class="chips">${units.slice(0, 4).map(u => `<span class="chip">🛠️ ${highlight(unitLabel(u), custFilter)}</span>`).join('')}${units.length > 4 ? `<span class="chip more">+${units.length - 4}</span>` : ''}</div>` : ''}</div></a>`;
      }).join('')}</div>` : `<div class="empty">${custFilter ? '沒有符合的客戶' : '<b>還沒有客戶紀錄</b><br>在下面先選客戶、機台，再輸入事件。'}</div>`}`,
      'custFilter', v => { custFilter = v; renderCust(); }, `${list.length} 位客戶 · ${Store.cust.length} 筆`);
    return;
  }
  const recs = Store.cust.filter(r => (r.customer || '（未填客戶）') === name).sort((a, b) => String(b.time).localeCompare(String(a.time)));
  const info = custInfo(recs);
  const units = custUnits(name, recs);
  const loose = recs.filter(r => !recModel(r));
  // 從搜尋點進來的紀錄：自動展開它那一台
  const focus = sessionStorage.getItem('cm_focus');
  if (focus) { const fr = recs.find(r => r.id === focus); if (fr && recModel(fr)) custOpenUnit = unitKey(recModel(fr), recProj(fr)); }
  pane.dataset.view = '';
  pane.innerHTML = `<div class="pane-head"><a class="back" href="#cust">‹ 客戶列表</a></div>
    <div class="profile"><div class="avatar lg">${esc([...name][0] || '?')}</div><div><h2>${esc(name)}</h2><small class="muted">${units.length} 台機台 · ${recs.length} 筆紀錄</small></div></div>
    ${Object.keys(info).length ? `<div class="box"><h3>客戶資料</h3><dl class="info">${Object.entries(info).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${/電話|手機|市話/.test(k) ? `<a href="tel:${esc(v.replace(/[^\d+]/g, ''))}">${esc(v)}</a>` : esc(v)}</dd>`).join('')}</dl></div>` : ''}
    <div class="box units"><h3>機台 <small>${units.length}</small><button type="button" class="link h-act" data-addunit>＋ 機台</button></h3>
      ${units.length ? `<div class="u-head"><span>機種</span><span>專案代號</span><span>出貨日期</span></div>
      ${units.map(u => {
        const open = custOpenUnit === u.key;
        const parts = partsOf(u.recs);
        const recsSorted = u.recs.slice().sort((a, b) => String(b.time).localeCompare(String(a.time)));
        return `<div class="unit${open ? ' open' : ''}">
          <button type="button" class="u-row" data-unit="${esc(u.key)}"><b>🛠️ ${esc(u.model)}</b><span>${u.proj ? esc(u.proj) : '<span class="muted">—</span>'}</span><span>${u.rec && u.rec.shipDate ? esc(fmtD(u.rec.shipDate)) : '<span class="fill-me">未填</span>'}</span><i>${open ? '▾' : '▸'}</i>
            <small class="u-sub muted">${u.recs.length} 筆紀錄${parts.length ? ` · ${parts.length} 種零件耗材` : ''}${u.rec && u.rec.orderDate ? ` · 受訂 ${esc(fmtD(u.rec.orderDate))}` : ''}</small></button>
          ${open ? `<div class="u-body">
            <div class="u-meta"><span>受訂日期 <b>${u.rec && u.rec.orderDate ? esc(fmtD(u.rec.orderDate)) : '未填'}</b></span><span>出貨日期 <b>${u.rec && u.rec.shipDate ? esc(fmtD(u.rec.shipDate)) : '未填'}</b></span>${u.rec && u.rec.note ? `<span>備註 <b>${esc(u.rec.note)}</b></span>` : ''}
              <button type="button" class="link" data-editunit="${esc(u.key)}">✏️ 編輯機台資料</button><button type="button" class="link" data-addrec="${esc(u.key)}">＋ 這台新增紀錄</button></div>
            ${parts.length ? `<h4>零件・耗材清單 <small>${parts.length}</small></h4>${partsTable(parts)}` : ''}
            <h4>事件紀錄 <small>${recsSorted.length}</small></h4>
            ${recsSorted.length ? `<div class="timeline">${recsSorted.map(recBubble).join('')}</div>` : '<p class="muted small">這台還沒有紀錄，按「＋ 這台新增紀錄」開始記。</p>'}
          </div>` : ''}</div>`;
      }).join('')}` : '<p class="muted small">還沒有機台。按「＋ 機台」新增，或在下面選好機台後輸入事件。</p>'}
    </div>
    ${loose.length ? `<h3 class="sec-title">其他紀錄 <small class="muted">（沒有指定機台）</small></h3>${partsOf(loose).length ? `<div class="box"><h3>零件・耗材清單 <small>${partsOf(loose).length}</small></h3>${partsTable(partsOf(loose))}</div>` : ''}<div class="timeline">${loose.map(recBubble).join('')}</div>` : ''}`;
  if (focus) { sessionStorage.removeItem('cm_focus'); const el = document.getElementById('rec-' + focus); if (el) { setTimeout(() => el.scrollIntoView({ block: 'center' }), 50); el.classList.add('flash'); } }
}
$('#custPane').addEventListener('click', e => {
  if (e.target.closest('[data-zoom]')) return;
  if (e.target.closest('[data-addunit]')) return editUnit(route.id, null);
  const eu = e.target.closest('[data-editunit]'); if (eu) return editUnit(route.id, eu.dataset.editunit);
  const ar = e.target.closest('[data-addrec]');
  if (ar) {
    const u = custUnits(route.id, Store.cust.filter(r => r.customer === route.id)).find(x => x.key === ar.dataset.addrec);
    if (u) { custUnit = { model: u.model, proj: u.proj }; paintCustPick(); const ta = $('#custComposer textarea'); ta.focus(); }
    return;
  }
  const ur = e.target.closest('[data-unit]'); if (ur) { custOpenUnit = custOpenUnit === ur.dataset.unit ? '' : ur.dataset.unit; renderCust(); return; }
  const b = e.target.closest('[data-edit-cust]'); if (b) editCust(Store.cust.find(r => r.id === b.dataset.editCust));
});
// 機台資料：機種、專案代號、受訂日期、出貨日期、備註（日期之後再補也可以）
function editUnit(customer, key) {
  const recs = Store.cust.filter(r => r.customer === customer);
  const u = key ? custUnits(customer, recs).find(x => x.key === key) : null;
  const rec = u && u.rec;
  let model = u ? u.model : '';
  const val = (k, d = '') => String((rec && rec[k]) || d).slice(0, k.endsWith('Date') ? 10 : 999);
  const s = openModal(`<div class="sheet-head"><h3>${u ? '機台資料' : '新增機台'}</h3><button type="button" class="x" data-close aria-label="關閉">✕</button></div>
    <p class="muted small">客戶：${esc(customer)}</p>
    <div class="field"><label>機種</label><button type="button" class="pick-field${model ? '' : ' empty'}" data-pm>${model ? `<span>🛠️</span><b>${esc(model)}</b>` : '<span>點這裡選擇機種</span>'}<i>▾</i></button></div>
    <div class="field"><label>專案代號 <small class="muted">同一個機種有好幾台時用來分辨</small></label><input id="uProj" value="${esc(u ? u.proj : '')}" placeholder="例：2614A"></div>
    <div class="field two-col"><div><label>受訂日期</label><input type="date" id="uOrder" value="${esc(val('orderDate'))}"></div><div><label>出貨日期</label><input type="date" id="uShip" value="${esc(val('shipDate'))}"></div></div>
    <p class="muted small">日期還不知道可以先空著，之後再填。</p>
    <div class="field"><label>備註</label><input id="uNote" value="${esc(val('note'))}" placeholder="例：序號、保固到期…"></div>
    <div class="row-btns">${rec ? '<button type="button" class="danger ghost" data-udel>清除機台資料</button>' : ''}<button type="button" class="primary" data-usave>💾 儲存</button></div>`, 'small');
  s.addEventListener('click', async e => {
    if (e.target.closest('[data-pm]')) {
      const v = await pickModel(customer, model);
      if (v != null) { model = v; const b = $('[data-pm]', s); b.classList.remove('empty'); b.innerHTML = `<span>🛠️</span><b>${esc(v)}</b><i>▾</i>`; }
      return;
    }
    if (e.target.closest('[data-udel]')) {
      if (!(await confirmBox('清除這台的專案、日期和備註？（事件紀錄不會被刪）', '清除'))) return;
      busy(true, '處理中…');
      try { await withAuth(() => Store.del('cmod', [rec.id])); closeModal(); render(); } catch (err) { toast('失敗：' + err.message); } finally { busy(false); }
      return;
    }
    if (e.target.closest('[data-usave]')) {
      if (!model) return toast('請選擇機種');
      const proj = $('#uProj').value.trim();
      const nk = unitKey(model, proj);
      if (nk !== (u && u.key) && custUnits(customer, recs).some(x => x.key === nk)) return toast('這位客戶已經有同一台（機種＋專案代號相同）');
      const row = { ...(rec || { id: '', time: '' }), customer, model, projectNo: proj, orderDate: $('#uOrder').value, shipDate: $('#uShip').value, note: $('#uNote').value.trim() };
      busy(true, '儲存中…');
      try {
        await withAuth(() => Store.save('cmod', [row]));
        // 改了機種或專案代號：這台的事件紀錄也跟著改
        if (u && nk !== u.key && u.recs.length) {
          const upd = u.recs.map(r => ({ ...r, items: [{ key: '機型', value: model }, ...(proj ? [{ key: '專案代號', value: proj }] : []), ...(r.items || []).filter(i => !(i.key && (MODEL_KEYS.includes(i.key) || PROJ_KEYS.includes(i.key))))] }));
          await withAuth(() => Store.save('cust', upd));
        }
        custOpenUnit = nk; closeModal(); toast('已儲存'); render();
      } catch (err) { toast('儲存失敗：' + err.message, 4000); } finally { busy(false); }
    }
  });
}
// 通用的列表選單：可搜尋、可新增。items: [{ v: 值, sub: 小字, icon: 圖示 }]
function pickFrom({ title, items, current, placeholder, newText = v => `＋ 新增「${v}」`, empty = '還沒有資料，在上面輸入就能新增。' }) {
  return new Promise(ok => {
    const d = dialog(`<div class="sheet-head"><h3>${esc(title)}</h3><button type="button" class="x" data-pv="__cancel" aria-label="關閉">✕</button></div>
      <input type="search" id="pkQ" placeholder="${esc(placeholder || '搜尋或輸入新的')}" autocomplete="off">
      <div class="pk-list" id="pkList"></div>`);
    d.classList.add('picker');
    const paint = () => {
      const q = $('#pkQ').value.trim();
      const shown = q ? rank(items, q, it => [[it.v, 2], [it.sub || '', 1]]).full : items;
      const exact = items.some(it => norm(it.v) === norm(q));
      $('#pkList').innerHTML = (q && !exact ? `<button type="button" class="pk-item new" data-pv="${esc(q)}">${esc(newText(q))}</button>` : '')
        + shown.slice(0, 200).map(it => `<button type="button" class="pk-item${it.v === current ? ' on' : ''}" data-pv="${esc(it.v)}"><span class="avatar sm${it.sq ? ' sq' : ''}">${esc(it.icon || [...it.v][0] || '?')}</span><span><b>${highlight(it.v, q)}</b>${it.sub ? `<small class="muted">${highlight(it.sub, q)}</small>` : ''}</span>${it.hit ? '<em class="new-tag">相符</em>' : ''}${it.v === current ? '<i>✓</i>' : ''}</button>`).join('')
        + (!q && !items.length ? `<p class="muted small" style="padding:10px">${esc(empty)}</p>` : '');
    };
    paint();
    setTimeout(() => { if (matchMedia('(hover: hover)').matches) $('#pkQ').focus(); }, 50);
    let composing = false;
    $('#pkQ').addEventListener('compositionstart', () => { composing = true; });
    $('#pkQ').addEventListener('compositionend', () => { composing = false; paint(); });
    $('#pkQ').addEventListener('input', e => { if (!composing && !e.isComposing) paint(); });
    $('#pkQ').addEventListener('keydown', e => { if (e.key === 'Enter' && $('#pkQ').value.trim()) { const first = $('#pkList [data-pv]'); closeDialog(); ok(first ? first.dataset.pv : $('#pkQ').value.trim()); } });
    d.addEventListener('click', e => { const b = e.target.closest('[data-pv]'); if (!b) return; closeDialog(); ok(b.dataset.pv === '__cancel' ? null : b.dataset.pv); });
  });
}
function pickCustomer(current) {
  return pickFrom({ title: '選擇客戶', current, placeholder: '搜尋或輸入新客戶名稱', newText: v => `＋ 新增客戶「${v}」`, empty: '還沒有客戶，在上面輸入名稱就能新增。',
    items: customers().map(c => ({ v: c.name, sub: `${c.recs.length} 筆 · ${fmtDay(c.last)}` })) });
}
let custPicked = '';   // 輸入框上方選好的客戶（空白＝從打的字判斷）
let custUnit = null;   // 輸入框上方選好的機台 { model, proj }
// 機種選單：這位客戶用過的排最前面，再來是機台零件裡的機種、其他客戶的機種
function pickModel(customer, current) {
  const seen = new Set(), items = [];
  const add = (v, sub, icon) => { const k = norm(v); if (!v || seen.has(k)) return; seen.add(k); items.push({ v, sub, icon, sq: true }); };
  custUnits(customer, Store.cust.filter(r => r.customer === customer)).forEach(u => add(u.model, '這位客戶的機種', '⭐'));
  machines().forEach(m => add(m.name, `機台零件：${m.rows.length} 個料號`, '🛠️'));
  Store.cust.forEach(r => { const m = recModel(r); if (m) add(m, `客戶：${r.customer}`, '🏭'); });
  Store.cmod.forEach(c => add(c.model, `客戶：${c.customer}`, '🏭'));
  return pickFrom({ title: '選擇機種', items, current, placeholder: '搜尋或輸入新機種', newText: v => `＋ 新機種「${v}」`, empty: '還沒有機種，在上面輸入就能新增。' });
}
// 機台選單（機種＋專案代號）：先列這位客戶的每一台，再列其他機種（選了就是這個機種的新機台）
function pickUnit(customer, current) {
  const units = custUnits(customer, Store.cust.filter(r => r.customer === customer));
  const items = units.map(u => ({ v: unitLabel(u), sub: [u.rec && u.rec.shipDate ? '出貨 ' + fmtD(u.rec.shipDate) : '', `${u.recs.length} 筆紀錄`].filter(Boolean).join(' · '), icon: '⭐', sq: true, unit: { model: u.model, proj: u.proj } }));
  const seen = new Set(units.map(u => norm(u.model)));
  const more = m => { if (!m || seen.has(norm(m))) return; seen.add(norm(m)); items.push({ v: m, sub: '其他機種（新機台，專案代號可之後補）', icon: '🛠️', sq: true, unit: { model: m, proj: '' } }); };
  machines().forEach(m => more(m.name));
  Store.cust.forEach(r => more(recModel(r)));
  Store.cmod.forEach(c => more(c.model));
  return pickFrom({ title: '選擇機台', items, current: current ? unitLabel(current) : '', placeholder: '搜尋機種、專案代號，或輸入「機種 專案代號」', newText: v => `＋ 新機台「${v}」`, empty: '還沒有機台，在上面輸入「機種 專案代號」就能新增。' })
    .then(v => {
      if (v == null) return null;
      const hit = items.find(i => i.v === v); if (hit) return hit.unit;
      // 新輸入：「VS720-2EC 2614A」→ 機種 VS720-2EC、專案代號 2614A
      const parts = v.split(/\s*[·\s]\s*/).filter(Boolean);
      return { model: parts[0], proj: parts.slice(1).join(' ') };
    });
}
composer($('#custComposer'), {
  placeholder: '打一段話記錄',
  onSend: (text, files, reset) => {
    const cur = custPicked || (route.tab === 'cust' ? route.id : '');
    // 選了客戶又在開頭打了客戶名字，就把名字拿掉
    if (cur && text.startsWith(cur)) text = text.slice(cur.length).replace(/^[\s，,：:、]+/, '');
    let parsed;
    const labeled = text.split('\n').filter(l => /^(客戶|機型|型號|機種|專案代號|專案|日期|事件|耗材|零件|電話|地址|聯絡人)\s*[:：]?/.test(l.trim())).length;
    if (custUnit && !labeled && !/^(耗材|零件|材料|更換)\s*[:：]/.test(text)) {
      // 選好客戶、機台之後，輸入框打的就是事件
      parsed = { customer: cur, date: '', info: [{ key: '事件', value: text }], items: [] };
    } else parsed = Parse.parseCustomer(text, cur);
    if (custUnit) {
      parsed.info = parsed.info.filter(i => !MODEL_KEYS.includes(i.key) && !PROJ_KEYS.includes(i.key));
      parsed.info.unshift({ key: '機型', value: custUnit.model }, ...(custUnit.proj ? [{ key: '專案代號', value: custUnit.proj }] : []));
    }
    editCust({ id: '', customer: parsed.customer, date: parsed.date, text, items: [...parsed.info, ...parsed.items], photos: [] }, files, () => { reset(); });
  },
});
(function () {
  const bar = document.createElement('div');
  bar.className = 'comp-pick';
  bar.innerHTML = '<button type="button" id="custPickBtn"></button><button type="button" id="custModelBtn"></button><button type="button" class="link hidden" id="custPickClear">清除</button>';
  $('#custComposer').prepend(bar);
  $('#custPickBtn').addEventListener('click', async () => {
    const v = await pickCustomer(custPicked || route.id);
    if (v != null && v !== (custPicked || route.id)) { custPicked = v; custUnit = null; }
    paintCustPick();
  });
  $('#custModelBtn').addEventListener('click', async () => {
    const cur = custPicked || (route.tab === 'cust' ? route.id : '');
    if (!cur) { toast('請先選客戶'); return $('#custPickBtn').click(); }
    const v = await pickUnit(cur, custUnit);
    if (v != null) { custUnit = v; if (route.tab === 'cust' && route.id === cur) { custOpenUnit = unitKey(v.model, v.proj); renderCust(); } }
    paintCustPick();
    $('#custComposer textarea').focus();
  });
  $('#custPickClear').addEventListener('click', () => { custPicked = ''; custUnit = null; paintCustPick(); });
})();
function paintCustPick() {
  const cur = custPicked || (route.tab === 'cust' ? route.id : '');
  $('#custPickBtn').innerHTML = cur ? `👤 ${esc(cur)} ▾` : '👤 客戶 ▾';
  $('#custPickBtn').classList.toggle('chosen', !!cur);
  $('#custModelBtn').innerHTML = custUnit ? `🛠️ ${esc(unitLabel(custUnit))} ▾` : '🛠️ 機台 ▾';
  $('#custModelBtn').classList.toggle('chosen', !!custUnit);
  $('#custPickClear').classList.toggle('hidden', !(custPicked && custPicked !== route.id) && !custUnit);
  $('#custComposer textarea').placeholder = custUnit ? `輸入事件…` : cur ? `選機台後輸入事件…` : '先選客戶、機台，再輸入事件';
}
// 零件／耗材選單：所有客戶填過的（不分客戶），再加上機台零件（有料號）
function pickItem(current) {
  const map = {};
  Store.cust.forEach(r => (r.items || []).forEach(i => {
    if (i.key || !i.name) return;
    const label = [i.name, i.spec].filter(Boolean).join(' ');
    const k = norm(label);
    const m = map[k] || (map[k] = { v: label, name: i.name, spec: i.spec || '', partNo: '', unit: '', n: 0, cs: new Set(), icon: '🔩', sq: true });
    m.n++; m.cs.add(r.customer); if (i.unit) m.unit = i.unit; if (i.partNo) m.partNo = i.partNo;
  }));
  const items = Object.values(map).sort((a, b) => b.n - a.n).map(m => ({ ...m, sub: `${m.partNo ? '料號 ' + m.partNo + ' · ' : ''}用過 ${m.n} 次 · ${[...m.cs].slice(0, 3).join('、')}${m.cs.size > 3 ? '…' : ''}` }));
  const byLabel = {}; items.forEach(i => { byLabel[norm(i.v)] = i; });
  // 機台零件的品名（例如「M20x50L螺絲」）也拆成名稱＋規格，跟客戶填過的「螺絲 M20x50L」視為同一個，順便補上料號
  Store.mach.forEach(r => {
    if (!r.part) return;
    const ns = Parse.splitNameSpec(r.part), label = [ns.name, ns.spec].filter(Boolean).join(' ');
    const ex = byLabel[norm(label)];
    if (ex) { if (!ex.partNo && r.partNo) { ex.partNo = r.partNo; ex.sub = '料號 ' + r.partNo + ' · ' + ex.sub; } return; }
    const it = { v: label, name: ns.name, spec: ns.spec, partNo: r.partNo || '', unit: '', icon: '🛠️', sq: true, sub: `機台零件${r.partNo ? ' · 料號 ' + r.partNo : ''}` };
    byLabel[norm(label)] = it; items.push(it);
  });
  return pickFrom({ title: '選擇零件／耗材', items, current, placeholder: '搜尋名稱、規格或料號', newText: v => `＋ 新增「${v}」` })
    .then(v => { if (v == null) return null; const hit = items.find(i => i.v === v); if (hit) return hit; const ns = Parse.splitNameSpec(v); return { name: ns.name || v, spec: ns.spec, partNo: '', unit: '' }; });
}
function editCust(rec, newFiles = [], onSaved) {
  const st = { photos: (rec.photos || []).slice(), pending: newFiles.slice(), removed: [] };
  let info = (rec.items || []).filter(i => i.key && !isEvent(i.key)).map(i => ({ ...i }));
  let model = (info.find(i => MODEL_KEYS.includes(i.key)) || {}).value || '';
  let proj = (info.find(i => PROJ_KEYS.includes(i.key)) || {}).value || '';
  info = info.filter(i => !MODEL_KEYS.includes(i.key) && !PROJ_KEYS.includes(i.key));
  let evKey = (recEvent(rec)[0] || {}).key || '事件';
  let event = recEvent(rec).map(i => i.value).join('\n');
  let date = rec.date || String(rec.time || '').slice(0, 10) || nowIso().slice(0, 10);
  let items = (rec.items || []).filter(i => !i.key).map(i => ({ partNo: '', ...i }));
  const names = customers().map(c => c.name);
  const isNew = !rec.id;
  const collect = () => {
    const s = $('#sheet');
    rec.customer = $('#fCust', s).value.trim(); rec.text = $('#fText', s).value.trim();
    date = $('#fDate', s).value || date; event = $('#fEvent', s).value.trim(); proj = $('#fProj', s).value.trim();
    info = $$('[data-info]', s).map(r => ({ key: $('[data-k=key]', r).value.trim(), value: $('[data-k=value]', r).value.trim() })).filter(i => i.key && i.value);
    items = $$('[data-item]', s).map(r => ({ name: $('[data-k=name]', r).value.trim(), spec: $('[data-k=spec]', r).value.trim(), partNo: $('[data-k=partNo]', r).value.trim(), qty: $('[data-k=qty]', r).value.trim(), unit: $('[data-k=unit]', r).value.trim() }));
  };
  let painted = false;
  const paint = () => {
    const projList = custUnits(rec.customer, Store.cust.filter(r => r.customer === rec.customer)).filter(u => !model || norm(u.model) === norm(model)).map(u => u.proj).filter(Boolean);
    const s = openModal(`<div class="sheet-head"><h3>${isNew ? '確認後存檔' : '編輯紀錄'}</h3><button type="button" class="x" data-close aria-label="關閉">✕</button></div>
      <p class="muted small">我把你打的內容整理成下面的欄位，哪裡不對直接改。</p>
      <div class="field"><label>客戶</label><input type="hidden" id="fCust" value="${esc(rec.customer)}">
        <button type="button" class="pick-field${rec.customer ? '' : ' empty'}" data-pickcust>${rec.customer ? `<span class="avatar sm">${esc([...rec.customer][0])}</span><b>${esc(rec.customer)}</b>${names.includes(rec.customer) ? '' : '<em class="new-tag">新客戶</em>'}` : '<span>點這裡選擇客戶</span>'}<i>▾</i></button></div>
      <div class="field two-col"><div><label>機種</label><button type="button" class="pick-field${model ? '' : ' empty'}" data-pickmodel>${model ? `<span>🛠️</span><b>${esc(model)}</b>` : '<span>點這裡選擇機台</span>'}<i>▾</i></button></div>
        <div><label>專案代號</label><input id="fProj" list="projList" value="${esc(proj)}" placeholder="例：2614A"><datalist id="projList">${projList.map(p => `<option value="${esc(p)}">`).join('')}</datalist></div></div>
      <div class="field two-col"><div><label>日期</label><input type="date" id="fDate" value="${esc(date)}"></div><div></div></div>
      <div class="field"><label>${esc(evKey)} <small class="muted">發生什麼事、做了什麼</small></label><textarea id="fEvent" rows="3" placeholder="例：配重原68T改58T，配重銷跟著修改">${esc(event)}</textarea></div>
      <div class="field"><label>零件・耗材 <small class="muted">${items.length} 項</small></label>
        <div class="rows">${items.map((i, ii) => `<div class="erow it" data-item><input type="hidden" data-k="name" value="${esc(i.name)}"><button type="button" class="pick-field sm${i.name ? '' : ' empty'}" data-pickitem="${ii}">${i.name ? `<b>${esc(i.name)}</b>` : '<span>名稱</span>'}<i>▾</i></button><input data-k="spec" value="${esc(i.spec)}" placeholder="規格／型號"><button type="button" class="rm" data-rmrow aria-label="刪除">✕</button><input data-k="partNo" value="${esc(i.partNo || '')}" placeholder="料號"><span class="qu"><input data-k="qty" value="${esc(i.qty)}" placeholder="數量" inputmode="decimal"><input data-k="unit" value="${esc(i.unit)}" placeholder="單位"></span></div>`).join('')}</div>
        <button type="button" class="add" data-additem>＋ 零件／耗材</button></div>
      <div class="field"><label>客戶資料 <small class="muted">電話、地址、聯絡人…</small></label>
        <div class="rows">${info.map(i => `<div class="erow two" data-info><input data-k="key" value="${esc(i.key)}" placeholder="項目"><input data-k="value" value="${esc(i.value)}" placeholder="內容"><button type="button" class="rm" data-rmrow aria-label="刪除">✕</button></div>`).join('')}</div>
        <button type="button" class="add" data-addinfo>＋ 客戶資料</button></div>
      <div class="field"><label>原文／備註</label><textarea id="fText" rows="3">${esc(rec.text)}</textarea></div>
      ${photoEditor(st.photos, st.pending)}
      <div class="row-btns">${isNew ? '' : '<button type="button" class="danger ghost" data-del>刪除這筆</button>'}<button type="button" class="primary" data-save>💾 儲存</button></div>`, 'wide', painted);
    painted = true;
    return s;
  };
  const s0 = paint();
  const repaint = () => { collect(); paint(); };
  bindPhotoEditor(s0, st, repaint);
  s0.addEventListener('click', async e => {
    if (e.target.closest('[data-pickmodel]')) {
      collect();
      if (!rec.customer) return toast('請先選客戶');
      const v = await pickUnit(rec.customer, model ? { model, proj } : null);
      if (v != null) { model = v.model; proj = v.proj; paint(); }
      return;
    }
    if (e.target.closest('[data-pickcust]')) { collect(); const v = await pickCustomer(rec.customer); if (v != null) { rec.customer = v; paint(); } return; }
    if (e.target.closest('[data-addinfo]')) { collect(); info.push({ key: '', value: '' }); paint(); }
    if (e.target.closest('[data-additem]')) {
      collect();
      const v = await pickItem('');
      if (v) { items.push({ name: v.name, spec: v.spec, partNo: v.partNo || '', qty: '', unit: v.unit || '' }); paint(); setTimeout(() => { const q = $$('[data-item] [data-k=qty]'); if (q.length) q[q.length - 1].focus(); }, 50); }
      return;
    }
    const pi = e.target.closest('[data-pickitem]');
    if (pi) {
      collect();
      const it = items[+pi.dataset.pickitem];
      const v = await pickItem(it.name);
      if (v) { it.name = v.name; if (v.spec || !it.spec) it.spec = v.spec; if (v.partNo) it.partNo = v.partNo; if (!it.unit) it.unit = v.unit || ''; paint(); }
      return;
    }
    const rm = e.target.closest('[data-rmrow]'); if (rm) { rm.parentElement.remove(); }
    if (e.target.closest('[data-del]')) {
      if (!(await confirmBox('確定刪除這筆紀錄？照片會一起移到 Drive 垃圾桶。'))) return;
      busy(true, '刪除中…');
      try { await withAuth(() => Store.del('cust', [rec.id])); closeModal(); toast('已刪除'); render(); } catch (err) { toast('刪除失敗：' + err.message); }
      finally { busy(false); }
    }
    if (e.target.closest('[data-save]')) {
      collect();
      if (!rec.customer) { toast('請選擇客戶'); const v = await pickCustomer(''); if (v) { rec.customer = v; paint(); } return; }
      try {
        const ids = await uploadPhotos(st.pending, 'cust', rec.customer);
        busy(true, '儲存中…');
        // 日期用你填的那天，時間沿用原本的（新紀錄用現在時間），同一天的紀錄才排得出先後
        const hms = (String(rec.time || '').split('T')[1] || nowIso().split('T')[1]);
        items = items.filter(i => i.name || i.spec || i.partNo);
        const evItems = event ? [{ key: evKey, value: event }] : [];
        const head = model ? [{ key: '機型', value: model }, ...(proj ? [{ key: '專案代號', value: proj }] : [])] : [];
        const row = { id: rec.id || '', time: `${date}T${hms}`, customer: rec.customer, text: rec.text, items: [...head, ...info, ...evItems, ...items], photos: [...st.photos, ...ids] };
        await withAuth(() => Store.save('cust', [row]));
        if (st.removed.length) Api.post({ action: 'trashFiles', fileIds: st.removed }).catch(() => {});
        if (model) custOpenUnit = unitKey(model, proj);
        closeModal(); if (onSaved) onSaved();
        toast(`已存到「${rec.customer}」`);
        if (route.tab === 'cust' && route.id !== rec.customer) go('cust', rec.customer); else render();
      } catch (err) { toast('儲存失敗：' + err.message, 4000); }
      finally { busy(false); }
    }
  });
}

// ═══════════════ 2. 零件文件 ═══════════════
let docFilter = '', docCat = '';
const isPdf = d => /pdf/i.test(d.mime) || /\.pdf$/i.test(d.fileName);
const docType = d => isPdf(d) ? 'PDF' : /^image\//.test(d.mime) ? '圖片' : '檔案';
function docThumb(d, w = 400) {
  if (!d.fileId) return '<span class="ft">📄</span>';
  return `${imgTag(d.fileId, w)}<span class="ft badge">${isPdf(d) ? 'PDF' : 'JPG'}</span>`;
}
function renderDocs() {
  const pane = $('#docsPane');
  const cats = [...new Set(Store.docs.map(d => d.category).filter(Boolean))].sort();
  let list = Store.docs.filter(d => !docCat || d.category === docCat);
  let partial = [];
  if (docFilter) { const r = rank(list, docFilter, Fields.docs); list = r.full; partial = r.partial; }
  else list = list.slice().sort((a, b) => String(b.time).localeCompare(String(a.time)));
  const fresh = pane.dataset.view !== 'docs';
  mountFilter(pane, 'docs', `<div class="pane-head"><h2>📄 零件文件</h2><button type="button" class="primary" id="upBtn">＋ 上傳文件</button></div>
    <div class="filter"><input type="search" id="docFilter" placeholder="搜尋文件名稱，例：螺帽、M8 螺帽…" value="${esc(docFilter)}"></div>`,
    `${cats.length ? `<div class="scope wrap"><button type="button" data-cat="" class="${docCat ? '' : 'on'}">全部 ${Store.docs.length}</button>${cats.map(c => `<button type="button" data-cat="${esc(c)}" class="${docCat === c ? 'on' : ''}">${esc(c)} ${Store.docs.filter(d => d.category === c).length}</button>`).join('')}</div>` : ''}
    ${docFilter ? `<p class="sum">找到 <b>${list.length}</b> 份${partial.length ? `，部分符合 ${partial.length} 份` : ''}</p>` : ''}
    ${list.length ? `<div class="doc-grid">${list.map(d => docCard(d)).join('')}</div>` : `<div class="empty">${docFilter || docCat ? '沒有符合的文件' : '<b>還沒有文件</b><br>按「＋ 上傳文件」，選 PDF 或照片，取一個好找的名字，例如「M20x50L 六角螺絲 規格書」。'}</div>`}
    ${partial.length ? `<details class="partial"><summary>部分符合 ${partial.length} 份</summary><div class="doc-grid">${partial.map(d => docCard(d)).join('')}</div></details>` : ''}`,
    'docFilter', v => { docFilter = v; renderDocs(); });
  if (fresh) $('#upBtn').addEventListener('click', () => uploadDocs());
}
function docCard(d) {
  return `<button type="button" class="doc-card" data-doc="${esc(d.id)}"><div class="doc-thumb">${docThumb(d)}</div>
    <div class="doc-meta"><b>${highlight(d.name, docFilter)}</b><small class="muted">${d.category ? esc(d.category) + ' · ' : ''}${fmtDay(d.time)}${d.size ? ' · ' + fmtSize(+d.size) : ''}</small></div></button>`;
}
$('#docsPane').addEventListener('click', e => {
  const c = e.target.closest('[data-cat]'); if (c) { docCat = c.dataset.cat; renderDocs(); return; }
  const d = e.target.closest('[data-doc]'); if (d) openDoc(d.dataset.doc);
});
function uploadDocs() {
  let files = [];
  const cats = [...new Set(Store.docs.map(d => d.category).filter(Boolean))];
  const s = openModal(`<div class="sheet-head"><h3>上傳零件文件</h3><button type="button" class="x" data-close aria-label="關閉">✕</button></div>
    <label class="drop" id="drop"><input type="file" id="docFiles" accept="application/pdf,image/*" multiple hidden><b>📎 選擇檔案</b><small>PDF 或照片，可以一次選很多個</small></label>
    <div class="field"><label>名稱 <small class="muted">存到 Drive 的檔名，之後用這個找</small></label><input id="dName" placeholder="例：M20x50L 六角螺絲 規格書" autofocus></div>
    <div id="dList" class="rows"></div>
    <div class="field two-col"><div><label>分類（可不填）</label><input id="dCat" list="catList" placeholder="例：螺絲、軸承、馬達"><datalist id="catList">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
      <div><label>關鍵字（可不填）</label><input id="dTags" placeholder="例：不鏽鋼 SUS304"></div></div>
    <div class="row-btns"><button type="button" data-close>取消</button><button type="button" class="primary" id="dGo">⬆️ 上傳</button></div>`, 'wide');
  const paintList = () => {
    const base = $('#dName').value.trim();
    $('#dList').innerHTML = files.length > 1 ? `<p class="muted small">有 ${files.length} 個檔案，每個檔案的名稱可以分別改：</p>` + files.map((f, i) => `<div class="erow fn"><input data-fname="${i}" value="${esc(f.custom ?? (base ? `${base} (${i + 1})` : f.file.name.replace(/\.[^.]+$/, '')))}"><span class="muted small fsz">${fmtSize(f.file.size)}</span></div>`).join('')
      : files.length ? `<p class="muted small">已選：${esc(files[0].file.name)}（${fmtSize(files[0].file.size)}）</p>` : '';
  };
  $('#docFiles').addEventListener('change', e => {
    files = files.concat([...e.target.files].map(f => ({ file: f })));
    if (!$('#dName').value && files.length) $('#dName').value = files[0].file.name.replace(/\.[^.]+$/, '');
    paintList();
  });
  $('#dName').addEventListener('input', () => { files.forEach(f => delete f.custom); paintList(); });
  s.addEventListener('input', e => { if (e.target.dataset.fname != null) files[+e.target.dataset.fname].custom = e.target.value; });
  $('#dGo').addEventListener('click', async () => {
    const base = $('#dName').value.trim();
    if (!files.length) return toast('請先選擇檔案');
    if (!base && files.length === 1) { toast('請輸入名稱'); return $('#dName').focus(); }
    const cat = $('#dCat').value.trim(), tags = $('#dTags').value.trim();
    const rows = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i].file;
        const name = files.length > 1 ? (files[i].custom ?? (base ? `${base} (${i + 1})` : f.name.replace(/\.[^.]+$/, ''))) : base;
        const ext = (f.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
        busy(true, `上傳 ${i + 1} / ${files.length}：${name}`, Math.round(i / files.length * 100));
        // 文件照片保留比較高的解析度，看得清楚字
        const up = await withAuth(() => uploadFile(f, 'doc', name + (/^image\//.test(f.type) ? '.jpg' : ext), { maxSide: 2600, quality: 0.86 }));
        rows.push({ id: '', name, category: cat, tags, fileId: up.id, fileName: up.name, mime: up.mime, size: up.size });
      }
      busy(true, '儲存中…', 100);
      await withAuth(() => Store.save('docs', rows));
      closeModal(); toast(`已上傳 ${rows.length} 份文件`); renderDocs();
    } catch (err) {
      if (rows.length) { await Store.save('docs', rows).catch(() => {}); renderDocs(); }
      toast('上傳失敗：' + err.message, 4000);
    } finally { busy(false); }
  });
}
function openDoc(id) {
  const d = Store.docs.find(x => x.id === id); if (!d) return;
  const cats = [...new Set(Store.docs.map(x => x.category).filter(Boolean))];
  const s = openModal(`<div class="sheet-head"><h3>${esc(d.name)}</h3><button type="button" class="x" data-close aria-label="關閉">✕</button></div>
    <div class="doc-view">${isPdf(d) ? `<iframe src="${previewUrl(d.fileId)}" title="${esc(d.name)}" loading="lazy"></iframe>` : `<button type="button" class="ph big" data-zoom="${esc(d.fileId)}">${imgTag(d.fileId, 1600)}</button>`}</div>
    <div class="row-btns left"><a class="btn" href="${viewUrl(d.fileId)}" target="_blank" rel="noopener">在 Google Drive 開啟 ↗</a></div>
    <p class="muted small">${docType(d)} · ${fmtSize(+d.size)} · 上傳於 ${fmtDate(d.time)} · Drive 檔名：${esc(d.fileName)}</p>
    <details class="edit-d"><summary>✏️ 修改名稱／分類</summary>
      <div class="field"><label>名稱</label><input id="eName" value="${esc(d.name)}"></div>
      <div class="field two-col"><div><label>分類</label><input id="eCat" list="catList2" value="${esc(d.category)}"><datalist id="catList2">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div><div><label>關鍵字</label><input id="eTags" value="${esc(d.tags)}"></div></div>
      <p class="muted small">改名稱只改資料庫裡的名字，Drive 上的檔名不變。</p>
      <div class="row-btns"><button type="button" class="danger ghost" id="eDel">刪除文件</button><button type="button" class="primary" id="eSave">儲存</button></div></details>`, 'wide');
  $('#eSave', s).addEventListener('click', async () => {
    const row = { ...d, name: $('#eName').value.trim() || d.name, category: $('#eCat').value.trim(), tags: $('#eTags').value.trim() };
    busy(true, '儲存中…');
    try { await withAuth(() => Store.save('docs', [row])); closeModal(); toast('已更新'); render(); } catch (err) { toast('儲存失敗：' + err.message); } finally { busy(false); }
  });
  $('#eDel', s).addEventListener('click', async () => {
    if (!(await confirmBox(`刪除「${d.name}」？檔案會移到 Drive 垃圾桶（30 天內可救回）。`))) return;
    busy(true, '刪除中…');
    try { await withAuth(() => Store.del('docs', [d.id])); closeModal(); toast('已刪除'); render(); } catch (err) { toast('刪除失敗：' + err.message); } finally { busy(false); }
  });
}

// ═══════════════ 3. 機台零件 ═══════════════
// 一「組」＝同一個使用位置、一起用的幾個零件（例如螺絲＋華司＋螺帽×2），數量是「幾組」
let machFilter = '';
function machines() {
  const map = {};
  Store.mach.forEach(r => { const k = r.machine || '（未填機台）'; (map[k] || (map[k] = { name: k, rows: [], last: '' })).rows.push(r); if (String(r.updated || r.time) > map[k].last) map[k].last = String(r.updated || r.time); });
  return Object.values(map).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }));
}
const groupKey = r => r.group || r.id;
function machGroups(rows) {
  const map = {};
  rows.forEach(r => { (map[groupKey(r)] || (map[groupKey(r)] = [])).push(r); });
  return Object.values(map).map(rs => {
    const f = rs[0];
    // 舊資料沒有組數：數量就是組數
    const setQty = f.setQty || (f.group ? '' : [f.qty, f.unit].filter(Boolean).join(''));
    return { key: groupKey(f), rows: rs, machine: f.machine, position: f.position, setQty, note: f.note, photos: [...new Set(rs.flatMap(r => r.photos || []))] };
  }).sort((a, b) => String(a.position).localeCompare(String(b.position), 'zh-Hant', { numeric: true }));
}
const perOf = r => r.group ? (r.per || '1') : '1';
// 同一台機台、同一個使用位置的全部合在一張卡片看（不管是分幾次輸入的）
const splitQty = q => { const m = String(q || '').match(/^\s*(\d+(?:\.\d+)?)\s*(.*)$/); return m ? { n: m[1], u: m[2].trim() } : { n: '', u: String(q || '') }; };
function positionCards(rows) {
  const map = {};
  rows.forEach(r => { const k = norm(r.position) || '__none'; (map[k] || (map[k] = [])).push(r); });
  return Object.values(map).map(rs => {
    rs.sort((a, b) => String(a.time).localeCompare(String(b.time)));
    // 一個位置可以有好幾組（各自的組數、備註、照片）；有組別的照組別分，舊資料（沒有組別）併成一組
    const byG = {}, legacy = [];
    rs.forEach(r => { if (r.group) (byG[r.group] || (byG[r.group] = [])).push(r); else legacy.push(r); });
    const sets = Object.entries(byG).map(([group, gr]) => {
      const setQty = gr[0].setQty || '';
      return { group, rows: gr, setQty, note: gr[0].note || '', photos: [...new Set(gr.flatMap(r => r.photos || []))],
        items: gr.map(r => { const per = r.per || '1', n = parseFloat(r.setQty) || 0; return { r, per, total: n ? n * (parseFloat(per) || 1) : '' }; }) };
    });
    if (legacy.length) {
      // 舊資料只有總數：挑一個組數，讓最多零件的總數剛好是它的倍數（例如 6、6、12 → 6 組）
      const own = r => [r.qty, r.unit].filter(Boolean).join('');
      const cands = [...new Set(legacy.map(own).filter(q => parseFloat(q)))];
      const fit = q => { const n = parseFloat(q); return legacy.filter(r => (parseFloat(r.qty) || 0) % n === 0 && parseFloat(r.qty)).length; };
      const setQty = cands.sort((a, b) => fit(b) - fit(a) || parseFloat(a) - parseFloat(b))[0] || '';
      const sn = parseFloat(setQty) || 0;
      sets.unshift({ group: '', rows: legacy, setQty, note: [...new Set(legacy.map(r => r.note).filter(Boolean))].join('；'), photos: [...new Set(legacy.flatMap(r => r.photos || []))],
        items: legacy.map(r => { const q = parseFloat(r.qty) || 0; const per = sn && q && q % sn === 0 ? String(q / sn) : '1'; return { r, per, total: sn ? sn * (parseFloat(per) || 1) : (q || '') }; }) });
    }
    sets.sort((a, b) => String(a.rows[0].time).localeCompare(String(b.rows[0].time)));
    return { rows: rs, sets, position: rs[0].position, machine: rs[0].machine, photos: [...new Set(rs.flatMap(r => r.photos || []))] };
  }).sort((a, b) => String(a.position).localeCompare(String(b.position), 'zh-Hant', { numeric: true }));
}
function totalOf(r, setQty) {
  const n = parseFloat(setQty), p = parseFloat(perOf(r)) || 1;
  return n ? n * p : '';
}
function renderMach() {
  const pane = $('#machPane');
  const name = route.id;
  if (!name) {
    const list = machines();
    const shown = machFilter ? rank(list, machFilter, m => [[m.name, 3], [m.rows.map(r => [r.part, r.partNo, r.position].join(' ')).join(' '), 1]]).full : list;
    mountFilter(pane, 'machList', `<div class="pane-head"><h2>🛠️ 機台零件</h2><span class="muted f-count">${list.length} 種機台 · ${Store.mach.length} 個料號</span></div>
      <div class="filter"><input type="search" id="machFilter" placeholder="篩選機種、品名、料號…" value="${esc(machFilter)}"></div>`,
      `${shown.length ? `<div class="cards">${shown.map(m => {
        const photos = new Set(m.rows.flatMap(r => r.photos || [])).size;
        const groups = positionCards(m.rows).length;
        return `<a class="card mach-card" href="#mach/${encodeURIComponent(m.name)}"><div class="avatar sq">🛠️</div>
          <div class="cc-main"><b>${highlight(m.name, machFilter)}</b><small class="muted">${groups} 個使用位置 · ${m.rows.length} 個料號${photos ? ` · 📷 ${photos}` : ''} · ${fmtDay(m.last)}</small>
          <div class="chips">${m.rows.slice(0, 4).map(r => `<span class="chip">${highlight(r.part || r.partNo, machFilter)}</span>`).join('')}${m.rows.length > 4 ? `<span class="chip more">+${m.rows.length - 4}</span>` : ''}</div></div></a>`;
      }).join('')}</div>` : `<div class="empty">${machFilter ? '沒有符合的機台' : `<b>還沒有機台零件</b><br>在下面輸入框打，例如：<br><code>機種 PF4A<br>料號 4AA024080<br>品名 M24*80L外六角螺絲<br>使用位置 進料室<br>數量 6組</code>`}</div>`}`,
      'machFilter', v => { machFilter = v; renderMach(); }, `${list.length} 種機台 · ${Store.mach.length} 個料號`);
  } else {
    const rows = Store.mach.filter(r => (r.machine || '（未填機台）') === name);
    const cards = positionCards(rows);
    machCards = cards;
    const photos = [...new Set(rows.flatMap(r => r.photos || []))];
    pane.dataset.view = '';
    pane.innerHTML = `<div class="pane-head"><a class="back" href="#mach">‹ 機台列表</a></div>
      <div class="profile"><div class="avatar lg sq">🛠️</div><div><h2>${esc(name)}</h2><small class="muted">${cards.length} 個使用位置 · ${rows.length} 個料號</small></div></div>
      <div class="filter"><input type="search" id="machRowFilter" placeholder="在這台機台裡找品名、料號、位置…"></div>
      <div class="sets">${cards.map((c, ci) => `<div class="box set" data-s="${esc(norm(c.position + c.sets.map(g => g.note).join('') + c.rows.map(r => r.part + (r.partNo || '')).join('')))}">
        <div class="set-head"><b>📍 ${esc(c.position || '（未填位置）')}</b>${c.sets.length === 1 && c.sets[0].setQty ? `<span class="qty">${esc(c.sets[0].setQty)}</span>` : c.sets.length > 1 ? `<span class="muted small">${c.sets.length} 組</span>` : ''}<button type="button" class="link" data-editpos="${ci}">編輯</button></div>
        ${c.sets.map((g, gi) => `<div class="sub-set${c.sets.length > 1 ? ' multi' : ''}" data-editpos="${ci}" data-gi="${gi}">
          ${c.sets.length > 1 ? `<div class="ss-head"><b>第 ${gi + 1} 組</b>${g.setQty ? `<span class="qty">${esc(g.setQty)}</span>` : ''}<span class="muted small">${g.rows.length} 個料號</span></div>` : ''}
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th>料號</th><th>品名</th><th>每組</th><th>合計</th></tr></thead><tbody>
          ${g.items.map(it => `<tr><td class="pn">${esc(it.r.partNo || '—')}</td><td><b>${esc(it.r.part)}</b></td><td class="num">×${esc(it.per)}</td><td class="num">${it.total !== '' ? esc(it.total) : ''}</td></tr>`).join('')}
          </tbody></table></div>
          ${g.note ? `<p class="ss-note">📝 ${esc(g.note)}</p>` : ''}${photoStrip(g.photos, 200)}</div>`).join('')}
      </div>`).join('')}</div>
      ${photos.length > 1 ? `<div class="box"><h3>所有照片 <small>${photos.length}</small></h3>${photoStrip(photos, 300)}</div>` : ''}`;
    $('#machRowFilter').addEventListener('input', e => { const t = tokenize(e.target.value); $$('.set[data-s]').forEach(el => { el.hidden = t.length && !t.every(x => el.dataset.s.includes(x)); }); });
  }
}
let machCards = [];
$('#machPane').addEventListener('click', e => {
  if (e.target.closest('[data-zoom]')) return;
  const el = e.target.closest('[data-editpos]'); if (!el) return;
  const c = machCards[+el.dataset.editpos]; if (!c) return;
  const sets = c.sets.map(g => { const q = splitQty(g.setQty); return { group: g.group, machine: c.machine, position: c.position, setQty: q.n, setUnit: q.u || (g.rows.length > 1 ? '組' : ''), note: g.note, text: g.rows[0].text, photos: g.photos,
    parts: g.items.map(it => ({ id: it.r.id, time: it.r.time, partNo: it.r.partNo || '', part: it.r.part, per: it.per })) }; });
  editMach(sets, [], null, false, el.dataset.gi != null ? +el.dataset.gi : 0);
});
composer($('#machComposer'), {
  placeholder: '機種／料號／品名／使用位置／數量（一行一欄）',
  onSend: (text, files, reset) => {
    const lastMachine = route.tab === 'mach' ? route.id : '';
    let sets = Parse.parseMachineSets(text, lastMachine);
    if (!sets.length) sets = [{ machine: lastMachine, position: '', setQty: '', setUnit: '組', note: text, text, parts: [{ partNo: '', part: '', per: '1' }] }];
    editMach(sets, files, reset, true);
  },
});
// 料號、品名的選單：從已經存過的資料挑，挑了料號會自動帶出品名（反過來也一樣）
function partIndex() {
  const byNo = {}, byName = {};
  Store.mach.forEach(r => {
    if (r.partNo) { (byNo[r.partNo] || (byNo[r.partNo] = { names: new Set(), machines: new Set() })); if (r.part) byNo[r.partNo].names.add(r.part); byNo[r.partNo].machines.add(r.machine); }
    if (r.part) { (byName[r.part] || (byName[r.part] = { nos: new Set(), machines: new Set() })); if (r.partNo) byName[r.part].nos.add(r.partNo); byName[r.part].machines.add(r.machine); }
  });
  return { byNo, byName };
}
// 編輯一組一組的零件：每一組有自己的使用位置、組數、零件、備註、照片
function editMach(sets, newFiles = [], onSaved, isNew, focusSet = 0) {
  sets = sets.map(g => ({ ...g, photos: (g.photos || []).slice(), pending: [], parts: g.parts.map(p => ({ ...p })) }));
  if (newFiles.length) sets[0].pending = newFiles.slice();   // 輸入框附的照片放在第一組
  let machine = sets[0].machine || '';
  const removed = [];
  const origIds = isNew ? [] : sets.flatMap(g => g.parts.map(p => p.id)).filter(Boolean);
  const collect = () => {
    $$('[data-set]').forEach(el => {
      const g = sets[+el.dataset.set];
      g.position = $('[data-k=position]', el).value.trim();
      g.setQty = $('[data-k=setQty]', el).value.trim();
      g.setUnit = $('[data-k=setUnit]', el).value.trim();
      g.note = $('[data-k=note]', el).value.trim();
      $$('[data-part]', el).forEach(pr => { g.parts[+pr.dataset.part].per = $('[data-k=per]', pr).value.trim() || '1'; });
    });
  };
  const nParts = () => sets.reduce((n, g) => n + g.parts.length, 0);
  const pickBtn = (val, attr, ph) => `<button type="button" class="pick-field sm${val ? '' : ' empty'}" ${attr}>${val ? `<b>${esc(val)}</b>` : `<span>${esc(ph)}</span>`}<i>▾</i></button>`;
  const photosHtml = (g, si) => `<div class="pe">
    ${g.photos.map((id, i) => `<span class="att-item">${imgTag(id, 200)}<button type="button" data-rmold="${si}:${i}" aria-label="移除">✕</button></span>`).join('')}
    ${g.pending.map((f, i) => `<span class="att-item"><img src="${f.url}" alt=""><button type="button" data-rmnew="${si}:${i}" aria-label="移除">✕</button></span>`).join('')}
    <label class="add-ph"><input type="file" accept="image/*" multiple hidden data-addph-set="${si}">📷<br>加照片</label></div>`;
  let painted = false;
  const paint = () => {
    const s = openModal(`<div class="sheet-head"><h3>${isNew ? `確認後存檔（${sets.length} 組 · ${nParts()} 個料號）` : `編輯 ${esc(sets[0].position || '')}`}</h3><button type="button" class="x" data-close aria-label="關閉">✕</button></div>
    ${isNew ? '<p class="muted small">我把你打的內容整理成下面的欄位，哪裡不對直接改。料號、品名、機種都可以點開列表選。</p>' : ''}
    <div class="field"><label>機種／機台</label>${pickBtn(machine, 'data-pickmachine', '點這裡選擇機種')}</div>
    ${sets.map((g, si) => `<div class="mset" data-set="${si}" id="mset-${si}">
      <div class="mset-title"><span class="ms-no">${si + 1}</span><b>第 ${si + 1} 組</b><span class="muted small">${g.parts.length} 個料號${g.setQty ? ` · ${esc(g.setQty)}${esc(g.setUnit || '')}` : ''}</span>${sets.length > 1 || !isNew ? `<button type="button" class="rm" data-rmset="${si}" aria-label="刪除這組">✕</button>` : ''}</div>
      <div class="two-col ms-top"><div><label>使用位置</label><input data-k="position" list="posList" value="${esc(g.position)}" placeholder="例：進料室"></div>
        <div><label>數量 <small class="muted">整組用幾組</small></label><div class="qty-l"><span><input data-k="setQty" value="${esc(g.setQty)}" inputmode="decimal" placeholder="1"><input data-k="setUnit" value="${esc(g.setUnit || '')}" placeholder="組"></span></div></div></div>
      <div class="plist">${g.parts.map((p, pi) => `<div class="prow" data-part="${pi}">
          <div class="prow-main">${pickBtn(p.partNo, `data-pick="partNo" data-si="${si}" data-pi="${pi}"`, '料號')}${pickBtn(p.part, `data-pick="part" data-si="${si}" data-pi="${pi}"`, '品名')}</div>
          <label class="per">每組<input data-k="per" value="${esc(p.per || '1')}" inputmode="decimal"></label>
          <button type="button" class="rm" data-rmpart="${si}:${pi}" aria-label="刪除這個零件">✕</button></div>`).join('')}</div>
      <button type="button" class="add" data-addpart="${si}">＋ 零件</button>
      <div class="ms-extra">
        <label>📝 備註</label><textarea data-k="note" rows="2" placeholder="這一組的說明，例：鎖附扭力、注意事項…">${esc(g.note || '')}</textarea>
        <label>📷 照片 <small class="muted">${g.photos.length + g.pending.length || ''}</small></label>${photosHtml(g, si)}
      </div></div>`).join('')}
    <datalist id="posList">${[...new Set(Store.mach.map(r => r.position).filter(Boolean))].map(p => `<option value="${esc(p)}">`).join('')}</datalist>
    <button type="button" class="add add-set" data-addset>＋ 再加一組</button>
    <div class="row-btns">${isNew ? '' : '<button type="button" class="danger ghost" data-del>全部刪除</button>'}<button type="button" class="primary" data-save>💾 儲存</button></div>`, 'wide', painted);
    painted = true; return s;
  };
  const s0 = paint();
  if (focusSet) setTimeout(() => { const el = document.getElementById('mset-' + focusSet); if (el) el.scrollIntoView({ block: 'start' }); }, 60);
  s0.addEventListener('change', e => {
    const inp = e.target.closest('[data-addph-set]'); if (!inp) return;
    collect();
    const g = sets[+inp.dataset.addphSet];
    [...inp.files].forEach(f => g.pending.push({ file: f, url: URL.createObjectURL(f) }));
    paint();
  });
  s0.addEventListener('click', async e => {
    const ro = e.target.closest('[data-rmold]'); if (ro) { collect(); const [si, i] = ro.dataset.rmold.split(':').map(Number); removed.push(sets[si].photos.splice(i, 1)[0]); paint(); return; }
    const rn = e.target.closest('[data-rmnew]'); if (rn) { collect(); const [si, i] = rn.dataset.rmnew.split(':').map(Number); sets[si].pending.splice(i, 1); paint(); return; }
    if (e.target.closest('[data-pickmachine]')) {
      collect();
      const v = await pickFrom({ title: '選擇機種', current: machine, placeholder: '搜尋或輸入新機種', newText: v => `＋ 新增機種「${v}」`,
        items: machines().map(m => ({ v: m.name, sub: `${m.rows.length} 個料號`, icon: '🛠️', sq: true })) });
      if (v != null) { machine = v; paint(); }
      return;
    }
    const pk = e.target.closest('[data-pick]');
    if (pk) {
      collect();
      const g = sets[+pk.dataset.si], p = g.parts[+pk.dataset.pi], idx = partIndex();
      if (pk.dataset.pick === 'partNo') {
        const v = await pickFrom({ title: '選擇料號', current: p.partNo, placeholder: '搜尋料號或品名', newText: v => `＋ 新料號「${v}」`,
          items: Object.entries(idx.byNo).map(([no, x]) => ({ v: no, sub: [...x.names].join('、') + ' · ' + [...x.machines].join('、'), icon: '🏷️', sq: true, hit: p.part && x.names.has(p.part) })).sort((a, b) => (b.hit - a.hit) || a.v.localeCompare(b.v)) });
        if (v != null) { p.partNo = v; const nm = idx.byNo[v] && [...idx.byNo[v].names]; if (nm && nm.length && !p.part) p.part = nm[0]; }
      } else {
        const v = await pickFrom({ title: '選擇品名', current: p.part, placeholder: '搜尋品名或料號', newText: v => `＋ 新品名「${v}」`,
          items: Object.entries(idx.byName).map(([nm, x]) => ({ v: nm, sub: ([...x.nos].join('、') || '沒有料號') + ' · ' + [...x.machines].join('、'), icon: '🔩', sq: true, hit: p.partNo && x.nos.has(p.partNo) })).sort((a, b) => (b.hit - a.hit) || a.v.localeCompare(b.v, 'zh-Hant')) });
        if (v != null) { p.part = v; const nos = idx.byName[v] && [...idx.byName[v].nos]; if (nos && nos.length === 1 && !p.partNo) p.partNo = nos[0]; }
      }
      paint(); return;
    }
    if (e.target.closest('[data-addpart]')) { collect(); sets[+e.target.closest('[data-addpart]').dataset.addpart].parts.push({ partNo: '', part: '', per: '1' }); paint(); return; }
    const rp = e.target.closest('[data-rmpart]'); if (rp) { collect(); const [si, pi] = rp.dataset.rmpart.split(':').map(Number); sets[si].parts.splice(pi, 1); paint(); return; }
    const rs = e.target.closest('[data-rmset]');
    if (rs) {
      collect();
      const g = sets[+rs.dataset.rmset];
      if ((g.parts.some(p => p.id) || g.photos.length) && !(await confirmBox(`刪除第 ${+rs.dataset.rmset + 1} 組？按「儲存」後才會真的刪除。`))) return;
      removed.push(...g.photos); sets.splice(+rs.dataset.rmset, 1);
      if (!sets.length) sets.push({ position: '', setQty: '', setUnit: '組', note: '', photos: [], pending: [], parts: [{ partNo: '', part: '', per: '1' }] });
      paint(); return;
    }
    if (e.target.closest('[data-addset]')) {
      collect();
      const last = sets[sets.length - 1] || {};
      sets.push({ group: '', position: last.position || '', setQty: '', setUnit: '組', note: '', photos: [], pending: [], parts: [{ partNo: '', part: '', per: '1' }] });
      paint();
      setTimeout(() => { const el = document.getElementById('mset-' + (sets.length - 1)); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);
      return;
    }
    if (e.target.closest('[data-del]')) {
      if (!(await confirmBox(`刪除「${sets[0].position || '這個位置'}」全部 ${origIds.length} 個料號？`))) return;
      busy(true, '刪除中…');
      try { await withAuth(() => Store.del('mach', origIds)); closeModal(); toast('已刪除'); render(); } catch (err) { toast('刪除失敗：' + err.message); } finally { busy(false); }
      return;
    }
    if (e.target.closest('[data-save]')) {
      collect();
      sets.forEach(g => { g.parts = g.parts.filter(p => p.part || p.partNo); });
      const keep = sets.filter(g => g.parts.length);
      if (!keep.length) return toast('至少要填一個料號或品名');
      if (!machine) return toast('請選擇機種／機台');
      try {
        const out = [];
        for (let si = 0; si < keep.length; si++) {
          const g = keep[si];
          const ids = await uploadPhotos(g.pending, 'mach', machine);
          const photos = [...g.photos, ...ids];
          const group = g.group || uid();
          const setQty = g.setQty ? g.setQty + (g.setUnit || '') : '';
          g.parts.forEach(p => {
            const total = parseFloat(g.setQty) ? parseFloat(g.setQty) * (parseFloat(p.per) || 1) : '';
            out.push({ id: p.id || '', time: p.time || '', machine, partNo: p.partNo, part: p.part, position: g.position,
              qty: total === '' ? '' : String(total), unit: g.parts.length === 1 && (p.per || '1') === '1' ? (g.setUnit || '') : '',
              note: g.note || '', text: g.text || '', photos, group, per: p.per || '1', setQty });
          });
        }
        busy(true, '儲存中…');
        await withAuth(() => Store.save('mach', out));
        // 編輯時拿掉的零件或整組，從資料庫刪掉
        const gone = origIds.filter(id => !out.some(r => r.id === id));
        if (gone.length) await withAuth(() => Store.del('mach', gone));
        if (removed.length) {
          const stillUsed = new Set(Store.mach.flatMap(r => r.photos || []));
          const g2 = removed.filter(id => !stillUsed.has(id));
          if (g2.length) Api.post({ action: 'trashFiles', fileIds: g2 }).catch(() => {});
        }
        closeModal(); if (onSaved) onSaved();
        toast(`已存 ${keep.length} 組 · ${out.length} 個料號`);
        if (route.tab === 'mach' && route.id !== machine && isNew) go('mach', machine); else render();
      } catch (err) { toast('儲存失敗：' + err.message, 4000); }
      finally { busy(false); }
    }
  });
}

// ═══════════════ 4. 待辦事項（自己的備忘錄，跟其他頁面無關）═══════════════
let todoView = 'open';
const isDone = t => t.done === true || t.done === 'TRUE' || t.done === 'true';
function renderTodo() {
  const pane = $('#todoPane');
  const open = Store.todo.filter(t => !isDone(t)).sort((a, b) => String(b.time).localeCompare(String(a.time)) || String(b.id).localeCompare(String(a.id)));
  const done = Store.todo.filter(isDone).sort((a, b) => String(b.doneAt || b.updated).localeCompare(String(a.doneAt || a.updated)));
  const list = todoView === 'open' ? open : todoView === 'done' ? done : [...open, ...done];
  pane.innerHTML = `<div class="pane-head"><h2>✅ 待辦事項</h2><span class="muted">未完成 ${open.length} · 已完成 ${done.length}</span></div>
    <form class="todo-add" id="todoForm"><textarea id="todoText" rows="1" placeholder="新增待辦事項…"></textarea><button type="submit" class="primary">＋ 新增</button></form>
    <div class="scope wrap" id="todoTabs">
      <button type="button" data-tv="open" class="${todoView === 'open' ? 'on' : ''}">⏳ 未完成 ${open.length}</button>
      <button type="button" data-tv="done" class="${todoView === 'done' ? 'on' : ''}">✔️ 已完成 ${done.length}</button>
      <button type="button" data-tv="all" class="${todoView === 'all' ? 'on' : ''}">全部 ${Store.todo.length}</button>
    </div>
    ${list.length ? `<div class="todos">${list.map(t => `<div class="todo${isDone(t) ? ' done' : ''}" data-todo="${esc(t.id)}">
      <button type="button" class="tick" data-tick aria-label="${isDone(t) ? '改成未完成' : '標成已完成'}">${isDone(t) ? '✓' : ''}</button>
      <div class="todo-body" data-edit-todo><p>${esc(t.text)}</p><small class="muted">${isDone(t) ? `✔️ 完成於 ${fmtDate(t.doneAt || t.updated)}` : `建立於 ${fmtDate(t.time)}`}</small></div>
    </div>`).join('')}</div>`
      : `<div class="empty">${todoView === 'done' ? '還沒有完成的事項' : todoView === 'open' ? (done.length ? '🎉 全部都完成了！' : '<b>還沒有待辦事項</b><br>在上面輸入要做的事，按「新增」。') : '還沒有待辦事項'}</div>`}`;
  const ta = $('#todoText');
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) { e.preventDefault(); $('#todoForm').requestSubmit(); } });
  $('#todoForm').addEventListener('submit', async e => {
    e.preventDefault();
    const text = ta.value.trim(); if (!text) return ta.focus();
    const row = { id: uid(), time: nowIso(), text, done: false, doneAt: '' };
    Store.upsert('todo', [row]); todoView = todoView === 'done' ? 'open' : todoView; renderTodo(); $('#todoText').focus();
    try { await withAuth(() => Store.save('todo', [row])); } catch (err) { toast('儲存失敗：' + err.message, 4000); }
  });
}
$('#todoPane').addEventListener('click', async e => {
  const tv = e.target.closest('[data-tv]'); if (tv) { todoView = tv.dataset.tv; renderTodo(); return; }
  const item = e.target.closest('[data-todo]'); if (!item) return;
  const t = Store.todo.find(x => x.id === item.dataset.todo); if (!t) return;
  if (e.target.closest('[data-tick]')) {
    // 先在畫面上打勾，再背景存檔，手感比較快
    const row = { ...t, done: !isDone(t), doneAt: isDone(t) ? '' : nowIso() };
    item.classList.toggle('done', row.done); item.classList.add('pop');
    Store.upsert('todo', [row]);
    setTimeout(renderTodo, 350);
    if (row.done) toast('✔️ 已完成');
    try { await withAuth(() => Store.save('todo', [row])); } catch (err) { toast('儲存失敗：' + err.message, 4000); }
    return;
  }
  if (e.target.closest('[data-edit-todo]')) editTodo(t);
});
function editTodo(t) {
  const s = openModal(`<div class="sheet-head"><h3>編輯待辦</h3><button type="button" class="x" data-close aria-label="關閉">✕</button></div>
    <div class="field"><textarea id="tdText" rows="4">${esc(t.text)}</textarea></div>
    <label class="chk"><input type="checkbox" id="tdDone" ${isDone(t) ? 'checked' : ''}> 已完成</label>
    <p class="muted small">建立於 ${fmtDate(t.time)}${isDone(t) ? ` · 完成於 ${fmtDate(t.doneAt)}` : ''}</p>
    <div class="row-btns"><button type="button" class="danger ghost" data-del>刪除</button><button type="button" class="primary" data-save>💾 儲存</button></div>`);
  s.addEventListener('click', async e => {
    if (e.target.closest('[data-del]')) {
      if (!(await confirmBox('刪除這個待辦事項？'))) return;
      busy(true, '刪除中…');
      try { await withAuth(() => Store.del('todo', [t.id])); closeModal(); render(); } catch (err) { toast('刪除失敗：' + err.message); } finally { busy(false); }
    }
    if (e.target.closest('[data-save]')) {
      const text = $('#tdText').value.trim(); if (!text) return toast('內容不能空白');
      const done = $('#tdDone').checked;
      const row = { ...t, text, done, doneAt: done ? (isDone(t) ? t.doneAt : nowIso()) : '' };
      busy(true, '儲存中…');
      try { await withAuth(() => Store.save('todo', [row])); closeModal(); render(); } catch (err) { toast('儲存失敗：' + err.message); } finally { busy(false); }
    }
  });
}

// ═══════════════ 示範模式（還沒設定 Apps Script 時）═══════════════
function enableDemo() {
  $('#demoBar').classList.remove('hidden');
  setSync('demo', '示範模式');
  const mk = (kind, x) => ({ id: uid(), time: nowIso(), ...x });
  Store.cust = [
    mk('cust', { customer: '大明機械', text: '大明機械 電話 04-2345678 耗材：濾心 2個、皮帶 A-42 1條、馬達 3HP 220V', items: [{ key: '電話', value: '04-2345678' }, { name: '濾心', spec: '', qty: '2', unit: '個' }, { name: '皮帶', spec: 'A-42', qty: '1', unit: '條' }, { name: '馬達', spec: '3HP 220V', qty: '', unit: '' }], photos: [] }),
    mk('cust', { customer: '永豐鐵工廠', text: '客戶：永豐鐵工廠，地址 台中市西屯區工業一路5號，M20x50L螺絲 30支，軸承6204 4顆', items: [{ key: '地址', value: '台中市西屯區工業一路5號' }, { name: '螺絲', spec: 'M20x50L', qty: '30', unit: '支' }, { name: '軸承', spec: '6204', qty: '4', unit: '顆' }], photos: [] }),
  ];
  Store.docs = [];
  Store.cmod = [];
  Store.todo = [mk('todo', { text: '跟雄祥確認配重銷尺寸', done: false, doneAt: '' }), mk('todo', { text: '訂 M24 螺帽 50 顆', done: true, doneAt: nowIso() })];
  Store.mach = Parse.parseMachine('A機台 用到 M20x50L螺絲 在主軸底座 總共用到8支\nA機台 用到 軸承6204 在馬達側 2顆\nB機台 用到 M8螺帽 在底座 12顆').map(r => mk('mach', { ...r, partNo: '', note: '', photos: [] }));
  Store.loaded = true;
  Store.saveCache = () => {};
  Api.post = async body => {
    await new Promise(r => setTimeout(r, 150));
    if (body.action === 'upload') { const id = 'demo' + uid(); imgCache[id] = `data:${body.mime};base64,${body.data}`; return { id, name: body.name, mime: body.mime, size: Math.round(body.data.length * 0.75) }; }
    if (body.action === 'save') return body.rows.map(r => ({ ...r, id: r.id || uid(), time: r.time || nowIso(), updated: nowIso() }));
    return true;
  };
  Api.get = async p => { if (p.action === 'img') { const c = imgCache[p.id]; if (!c) throw new Error('沒有圖'); const [h, d] = c.split(','); return { mime: h.slice(5, -7), data: d }; } return { cust: Store.cust, docs: Store.docs, mach: Store.mach, todo: Store.todo, cmod: Store.cmod }; };
}

// ── 開始 ──
if (configured()) { Store.loadCache(); if (Store.loaded) setSync('busy', '同步中'); render(); sync(true); }
else { enableDemo(); render(); }
