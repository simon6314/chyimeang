// 共用：API、資料、搜尋、圖片
const TOKEN_KEY = 'cm_token';
const CACHE_KEY = 'cm_cache_v1';
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 空間不足就算了 */ } };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const nowIso = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
const fmtDate = iso => { if (!iso) return ''; const [d, t] = String(iso).split('T'); return d.replace(/-/g, '/') + (t ? ' ' + t.slice(0, 5) : ''); };
const fmtDay = iso => String(iso || '').slice(0, 10).replace(/-/g, '/');
const fmtSize = n => !n ? '' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const configured = () => typeof API_URL === 'string' && /^https:\/\/script\.google/.test(API_URL);

// ── API ──
const Api = {
  token: lsGet(TOKEN_KEY, ''),
  async get(params) {
    const qs = new URLSearchParams({ ...params, token: this.token || '' });
    const res = await fetch(API_URL + '?' + qs, { redirect: 'follow' });
    return this.unwrap(await res.json());
  },
  async post(body) {
    // text/plain 避免跨網域預檢（Apps Script 不支援 OPTIONS）
    const res = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, token: this.token || '' }) });
    return this.unwrap(await res.json());
  },
  unwrap(j) {
    if (j && j.ok) return j.data;
    const err = new Error(j && j.error || '連線失敗');
    if (j && j.error === 'UNAUTHORIZED') err.auth = true;
    throw err;
  },
};

// ── 資料（全部載到瀏覽器，搜尋在手機上直接做，很快）──
const Store = {
  cust: [], docs: [], mach: [], todo: [], cmod: [],
  loaded: false,
  loadCache() { const c = lsGet(CACHE_KEY, null); if (c) { Object.assign(this, { cust: c.cust || [], docs: c.docs || [], mach: c.mach || [], todo: c.todo || [], cmod: c.cmod || [] }); this.loaded = true; } },
  saveCache() { lsSet(CACHE_KEY, { cust: this.cust, docs: this.docs, mach: this.mach, todo: this.todo, cmod: this.cmod, at: Date.now() }); },
  async refresh() {
    const d = await Api.get({ action: 'list' });
    this.cust = d.cust || []; this.docs = d.docs || []; this.mach = d.mach || []; this.todo = d.todo || []; this.cmod = d.cmod || [];
    this.loaded = true; this.saveCache();
  },
  upsert(kind, rows) {
    rows.forEach(r => { const i = this[kind].findIndex(x => x.id === r.id); if (i >= 0) this[kind][i] = r; else this[kind].push(r); });
    this.saveCache();
  },
  remove(kind, ids) { this[kind] = this[kind].filter(x => !ids.includes(x.id)); this.saveCache(); },
  async save(kind, rows) { const saved = await Api.post({ action: 'save', sheet: kind, rows }); this.upsert(kind, saved); return saved; },
  async del(kind, ids) { await Api.post({ action: 'delete', sheet: kind, ids }); this.remove(kind, ids); },
};

// ── 模糊搜尋 ──
// 全形轉半形、大小寫不分、× * 當作 x、忽略空白和 - _ / . 等符號
const CJK_RE = /[㐀-鿿豈-﫿]/;
function norm(s) {
  return String(s ?? '').normalize('NFKC').toLowerCase().replace(/[×＊*]/g, 'x').replace(/[\s\-_/\\.,，、:：;；()（）[\]【】'"「」]+/g, '');
}
// 「M20螺絲 六角」→ ["m20", "螺絲", "六角"]：中文和英數字自動切開
function tokenize(q) {
  return String(q || '').normalize('NFKC').trim().split(/\s+/).flatMap(w => w.match(/[㐀-鿿豈-﫿]+|[^㐀-鿿豈-﫿]+/g) || []).map(norm).filter(Boolean);
}
// 單一關鍵字比對：完全包含＝1；
// 中文三個字以上，拆成兩個字一組都找得到＝0.6（例如「六角螺帽」也找得到「螺帽（六角）」，但不會找到「六角螺絲」）
function tokenScore(tok, hay) {
  if (hay.includes(tok)) return 1;
  if (CJK_RE.test(tok) && tok.length >= 3 && /^[\u3400-\u9fff\uf900-\ufaff]+$/.test(tok)) {
    let parts = [];
    if (tok.length === 3) parts = [tok.slice(0, 2), tok.slice(1)];
    else { for (let i = 0; i < tok.length; i += 2) parts.push(tok.slice(i, i + 2)); if (parts[parts.length - 1].length === 1) parts[parts.length - 2] += parts.pop(); }
    if (parts.every(g => hay.includes(g))) return 0.6;
  }
  return 0;
}
// fields: [[文字, 權重], ...]；回傳 { score, all }，all 表示每個關鍵字都有對到
function matchFields(tokens, fields) {
  if (!tokens.length) return { score: 0, all: false, hits: 0 };
  const hays = fields.map(([t, w]) => [norm(t), w]);
  const joined = hays.map(h => h[0]).join('|');
  let score = 0, hits = 0;
  tokens.forEach(tok => {
    const s = tokenScore(tok, joined);
    if (!s) return;
    hits++;
    const best = Math.max(...hays.map(([h, w]) => (h.includes(tok) ? w : 0)), 1);
    score += s * best;
  });
  // 整串連在一起也對得上，加分（越精確越前面）
  const whole = tokens.join('');
  if (whole.length > 1 && joined.includes(whole)) score += 2;
  return { score, all: hits === tokens.length, hits };
}
// 把符合的字標起來
function highlight(text, query) {
  const t = String(text ?? '');
  const words = String(query || '').normalize('NFKC').trim().split(/\s+/).flatMap(w => w.match(/[㐀-鿿豈-﫿]+|[^㐀-鿿豈-﫿]+/g) || []).filter(w => w.length);
  if (!words.length) return esc(t);
  const src = t.normalize('NFKC');
  const marks = new Array(src.length).fill(false);
  words.forEach(w => {
    const lw = w.toLowerCase().replace(/[×＊*]/g, 'x');
    const ls = src.toLowerCase().replace(/[×＊*]/g, 'x');
    let i = ls.indexOf(lw);
    while (i >= 0) { for (let k = i; k < i + lw.length; k++) marks[k] = true; i = ls.indexOf(lw, i + 1); }
  });
  if (src.length !== t.length) return esc(t);
  let html = '', open = false;
  for (let i = 0; i < t.length; i++) {
    if (marks[i] && !open) { html += '<mark>'; open = true; }
    if (!marks[i] && open) { html += '</mark>'; open = false; }
    html += esc(t[i]);
  }
  return html + (open ? '</mark>' : '');
}
// 依搜尋字排序；沒有全部對到的放到「部分符合」
function rank(list, query, fieldsOf) {
  const tokens = tokenize(query);
  if (!tokens.length) return { full: [], partial: [] };
  const scored = list.map(x => ({ x, ...matchFields(tokens, fieldsOf(x)) })).filter(r => r.hits > 0);
  const full = scored.filter(r => r.all).sort((a, b) => b.score - a.score);
  const partial = tokens.length > 1 ? scored.filter(r => !r.all).sort((a, b) => b.hits - a.hits || b.score - a.score) : [];
  return { full: full.map(r => r.x), partial: partial.map(r => r.x) };
}
const itemText = it => [it.name, it.spec, it.qty ? it.qty + (it.unit || '') : ''].filter(Boolean).join(' ');
const Fields = {
  cust: r => [[r.customer, 3], [(r.items || []).filter(i => !i.key).map(i => itemText(i) + ' ' + (i.partNo || '')).join('、'), 2], [(r.items || []).filter(i => i.key).map(i => i.key + i.value).join(' '), 1], [r.text, 1]],
  docs: d => [[d.name, 3], [d.tags, 2], [d.category, 2], [d.fileName, 1]],
  // 同一組的原文包含其他零件，所以有分組的資料不比對原文，不然搜一個料號會跑出整組
  todo: t => [[t.text, 3]],
  mach: m => [[m.part, 3], [m.partNo, 3], [m.machine, 2], [m.position, 1.5], [m.note, 1], [m.group ? '' : m.text, 0.5]],
};

// ── 圖片：上傳前先縮小，照片從 Drive 載入 ──
function fileToDataUrl(file) {
  return new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(file); });
}
async function shrinkImage(file, maxSide = 1600, quality = 0.82) {
  if (!/^image\/(jpeg|png|webp|heic|heif)/i.test(file.type)) return { data: (await fileToDataUrl(file)).split(',')[1], mime: file.type || 'application/octet-stream', size: file.size };
  const url = await fileToDataUrl(file);
  const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; }).catch(() => null);
  if (!img) return { data: url.split(',')[1], mime: file.type, size: file.size };
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const out = c.toDataURL('image/jpeg', quality);
  // 縮完反而變大就用原檔
  if (out.length * 0.75 > file.size && scale === 1 && file.type === 'image/jpeg') return { data: url.split(',')[1], mime: file.type, size: file.size };
  return { data: out.split(',')[1], mime: 'image/jpeg', size: Math.round(out.length * 0.75) };
}
async function uploadFile(file, kind, name, opts = {}) {
  const isImg = /^image\//.test(file.type);
  const packed = isImg ? await shrinkImage(file, opts.maxSide || 1600, opts.quality || 0.82) : await shrinkImage(file);
  if (packed.size > 25 * 1024 * 1024) throw new Error(`「${file.name}」超過 25MB`);
  let fname = name || file.name;
  if (isImg && packed.mime === 'image/jpeg' && !/\.jpe?g$/i.test(fname)) fname = fname.replace(/\.[^.]+$/, '') + '.jpg';
  return Api.post({ action: 'upload', kind, name: fname, mime: packed.mime, data: packed.data });
}
const thumbUrl = (id, w = 600) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}`;
const viewUrl = id => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
const previewUrl = id => `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;
const imgCache = {};
// 直接連 Drive 縮圖失敗（沒登入、或瀏覽器擋 Cookie）時，改由後端讀
async function imgFallback(el) {
  const id = el.dataset.fid;
  if (!id || el.dataset.fb) return;
  el.dataset.fb = '1';
  try {
    if (!imgCache[id]) { const d = await Api.get({ action: 'img', id }); imgCache[id] = `data:${d.mime};base64,${d.data}`; }
    el.src = imgCache[id];
  } catch (e) { el.classList.add('broken'); el.alt = '無法載入'; }
}
document.addEventListener('error', e => { if (e.target.tagName === 'IMG' && e.target.dataset.fid) imgFallback(e.target); }, true);
const imgTag = (id, w = 600, cls = '') => `<img class="${cls}" loading="lazy" data-fid="${esc(id)}" src="${thumbUrl(id, w)}" alt="">`;
