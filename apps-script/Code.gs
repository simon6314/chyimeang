/**
 * 零件資料庫 後端（Google Apps Script）
 * - 資料存在這份 Google 試算表的三張工作表
 * - 照片、PDF 存在 Google Drive 的「零件資料庫」資料夾
 *
 * 指令碼屬性（專案設定 → 指令碼屬性，可不設）：
 *   TOKEN      存取密碼。有設定的話，網頁第一次使用要輸入這組密碼
 *   ROOT_ID    放檔案的 Drive 資料夾 ID（不設會自動建立「零件資料庫」資料夾）
 *   SHARE_LINK 設為 true 時，上傳的檔案會開成「知道連結的人可檢視」（照片載入較快；預設不開）
 */

const SHEETS = {
  cust: { name: '客戶紀錄', keys: ['id', 'time', 'customer', 'text', 'items', 'photos', 'updated'],
          headers: ['id', '時間', '客戶', '內容', '項目', '照片', '更新時間'] },
  docs: { name: '零件文件', keys: ['id', 'name', 'category', 'tags', 'fileId', 'fileName', 'mime', 'size', 'time'],
          headers: ['id', '名稱', '分類', '關鍵字', '檔案ID', '檔名', '類型', '大小', '上傳時間'] },
  // 新欄位一律加在最後面，已經在用的試算表才不會錯位
  mach: { name: '機台零件', keys: ['id', 'time', 'machine', 'part', 'position', 'qty', 'unit', 'note', 'text', 'photos', 'updated', 'partNo', 'group', 'per', 'setQty'],
          headers: ['id', '時間', '機台', '零件', '位置', '數量', '單位', '備註', '原文', '照片', '更新時間', '料號', '組別', '每組數量', '組數'] },
  todo: { name: '待辦事項', keys: ['id', 'time', 'text', 'done', 'doneAt', 'updated'],
          headers: ['id', '建立時間', '內容', '已完成', '完成時間', '更新時間'] },
  cmod: { name: '客戶機種', keys: ['id', 'time', 'customer', 'model', 'shipDate', 'note', 'updated', 'projectNo', 'orderDate'],
          headers: ['id', '建立時間', '客戶', '機種', '出貨日期', '備註', '更新時間', '專案代號', '受訂日期'] },
};
const JSON_KEYS = ['items', 'photos'];
const MAX_UPLOAD = 25 * 1024 * 1024;

function doGet(e) {
  const p = e.parameter || {};
  try {
    checkToken(p.token);
    if (p.action === 'list') return out({ ok: true, data: listAll() });
    if (p.action === 'img') return out({ ok: true, data: imageData(p.id) });
    if (p.action === 'ping') return out({ ok: true });
    return out({ ok: false, error: '未知的動作' });
  } catch (err) {
    return out({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) { return out({ ok: false, error: '資料格式錯誤' }); }
  try {
    checkToken(body.token);
    if (body.action === 'upload') return out({ ok: true, data: upload(body) });
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      if (body.action === 'save') return out({ ok: true, data: saveRows(body.sheet, body.rows || []) });
      if (body.action === 'delete') return out({ ok: true, data: deleteRows(body.sheet, body.ids || [body.id]) });
      if (body.action === 'trashFiles') { (body.fileIds || []).forEach(trashFile); return out({ ok: true }); }
    } finally { lock.releaseLock(); }
    return out({ ok: false, error: '未知的動作' });
  } catch (err) {
    return out({ ok: false, error: String(err.message || err) });
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function checkToken(token) {
  const t = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (t && token !== t) throw new Error('UNAUTHORIZED');
}

// ── 工作表 ──
function sheetOf(kind) {
  const def = SHEETS[kind];
  if (!def) throw new Error('沒有這張表：' + kind);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(def.name);
  if (!sh) {
    sh = ss.insertSheet(def.name);
    sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers]).setFontWeight('bold').setBackground('#e8eef7');
    sh.setFrozenRows(1);
    sh.getRange('A:A').setNumberFormat('@');
  } else if (sh.getLastColumn() < def.headers.length) {
    // 舊的表少了新欄位：補上標題
    sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers]).setFontWeight('bold').setBackground('#e8eef7');
  }
  return sh;
}
function readAll(kind) {
  const def = SHEETS[kind], sh = sheetOf(kind);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, def.keys.length).getValues().map(r => {
    const o = {};
    def.keys.forEach((k, i) => {
      let v = r[i];
      if (v instanceof Date) v = Utilities.formatDate(v, 'Asia/Taipei', "yyyy-MM-dd'T'HH:mm:ss");
      if (JSON_KEYS.indexOf(k) >= 0) { try { v = v ? JSON.parse(v) : []; } catch (e) { v = []; } }
      o[k] = v;
    });
    return o;
  }).filter(o => o.id);
}
function listAll() {
  return { cust: readAll('cust'), docs: readAll('docs'), mach: readAll('mach'), todo: readAll('todo'), cmod: readAll('cmod') };
}
function saveRows(kind, rows) {
  const def = SHEETS[kind], sh = sheetOf(kind);
  const last = sh.getLastRow();
  const ids = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0])) : [];
  const now = Utilities.formatDate(new Date(), 'Asia/Taipei', "yyyy-MM-dd'T'HH:mm:ss");
  const saved = [];
  rows.forEach(row => {
    if (!row.id) row.id = Utilities.getUuid().slice(0, 8) + Date.now().toString(36);
    if (!row.time) row.time = now;
    if (def.keys.indexOf('updated') >= 0) row.updated = now;
    const vals = def.keys.map(k => {
      const v = row[k];
      if (JSON_KEYS.indexOf(k) >= 0) return JSON.stringify(v || []);
      return v === undefined || v === null ? '' : v;
    });
    const at = ids.indexOf(String(row.id));
    if (at >= 0) sh.getRange(at + 2, 1, 1, vals.length).setValues([vals]);
    else { sh.appendRow(vals); ids.push(String(row.id)); }
    saved.push(row);
  });
  return saved;
}
function deleteRows(kind, delIds) {
  const def = SHEETS[kind], sh = sheetOf(kind);
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const data = sh.getRange(2, 1, last - 1, def.keys.length).getValues();
  const pi = def.keys.indexOf('photos'), fi = def.keys.indexOf('fileId');
  const parse = v => { try { return v ? JSON.parse(v) : []; } catch (e) { return []; } };
  // 同一則訊息拆成好幾筆時，照片是共用的：只有沒有其他筆在用的照片才丟到垃圾桶
  const keep = {};
  data.forEach(r => { if (delIds.indexOf(String(r[0])) < 0 && pi >= 0) parse(r[pi]).forEach(id => { keep[id] = 1; }); });
  let n = 0;
  for (let i = data.length - 1; i >= 0; i--) {
    if (delIds.indexOf(String(data[i][0])) < 0) continue;
    if (pi >= 0) parse(data[i][pi]).forEach(id => { if (!keep[id]) trashFile(id); });
    if (fi >= 0 && data[i][fi]) trashFile(data[i][fi]);   // 丟到 Drive 垃圾桶，30 天內可救回
    sh.deleteRow(i + 2); n++;
  }
  return n;
}

// ── Drive 檔案 ──
function rootFolder() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('ROOT_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* 重新建立 */ } }
  const f = DriveApp.createFolder('零件資料庫');
  props.setProperty('ROOT_ID', f.getId());
  return f;
}
function subFolder(name) {
  const root = rootFolder();
  const it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}
function upload(body) {
  const bytes = Utilities.base64Decode(body.data || '');
  if (!bytes.length) throw new Error('沒有檔案內容');
  if (bytes.length > MAX_UPLOAD) throw new Error('檔案太大（上限 25MB）');
  const folder = subFolder(body.kind === 'doc' ? '零件文件' : body.kind === 'mach' ? '機台照片' : '客戶照片');
  const name = String(body.name || '未命名').replace(/[\\/:*?"<>|]/g, '_');
  const file = folder.createFile(Utilities.newBlob(bytes, body.mime || 'application/octet-stream', name));
  if (PropertiesService.getScriptProperties().getProperty('SHARE_LINK') === 'true') {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  }
  return { id: file.getId(), name: file.getName(), mime: file.getMimeType(), size: bytes.length };
}
function trashFile(id) {
  if (!id) return;
  try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* 已經不在了 */ }
}
// 照片載入的備援：網頁直接連 Drive 失敗時，改由這裡讀出來
function imageData(id) {
  const file = DriveApp.getFileById(id);
  const mime = file.getMimeType();
  const blob = mime.indexOf('image/') === 0 ? file.getBlob() : file.getThumbnail();
  if (!blob) throw new Error('沒有預覽圖');
  return { mime: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
}

// 第一次部署前可以手動執行一次，先建好工作表和資料夾並完成授權
function setup() {
  Object.keys(SHEETS).forEach(sheetOf);
  ['客戶照片', '零件文件', '機台照片'].forEach(subFolder);
  Logger.log('資料夾：' + rootFolder().getUrl());
}
