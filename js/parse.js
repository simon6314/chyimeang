// 把聊天方式打的一段話，整理成結構化資料（存檔前一定會讓你確認、修改）
// 同時給瀏覽器和 node 測試用
(function (root) {
  const CJK = /[㐀-鿿豈-﫿]/;
  const UNITS = '個|顆|支|組|台|臺|條|片|只|捲|卷|桶|包|盒|套|箱|瓶|罐|顆|粒|根|張|米|公尺|公分|mm|cm|m|kg|公斤|L|公升|pcs|PCS|Pcs|pc|PC|EA|ea|set|SET|入|對|副|本|件';
  const QTY_UNIT = new RegExp('(\\d+(?:\\.\\d+)?)\\s*(' + UNITS + ')(?![A-Za-z0-9])');
  const QTY_X = /(?:^|[㐀-鿿\s])[xX×＊*]\s*(\d+(?:\.\d+)?)\s*$/;
  const INFO_KEYS = ['電話', '手機', '市話', '傳真', '地址', '聯絡人', '窗口', '統編', '統一編號', 'Email', 'email', 'E-mail', 'Line', 'LINE', '型號', '專案代號', '專案', '工號', '機型', '序號', '備註'];
  const INFO_RE = new RegExp('^(' + INFO_KEYS.join('|') + ')\\s*[:：]?\\s*(.+)$');
  const LABEL_RE = /^(?:耗材(?:清單)?|零件(?:清單)?|材料|料件|備品|用料|更換|換|有|用|使用|需要|含|包含)\s*[:：]?\s*/;

  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

  // 「馬達 3HP 220V」→ 名稱：馬達，規格：3HP 220V；「M20x50L螺絲」→ 名稱：螺絲，規格：M20x50L
  function splitNameSpec(s) {
    s = clean(s);
    const parts = s.match(/[㐀-鿿豈-﫿（）()]+|[^㐀-鿿豈-﫿\s]+(?:\s+[^㐀-鿿豈-﫿\s]+)*/g) || [];
    const name = parts.filter(p => CJK.test(p)).join('').replace(/^[（(]|[)）]$/g, '');
    const spec = parts.filter(p => !CJK.test(p)).join(' ');
    if (!name) return { name: spec, spec: '' };
    return { name, spec: clean(spec) };
  }

  function takeQty(s) {
    // 找最後一個「數字＋單位」，而且前面不是緊貼著英文字母（避免把 M20x50L、3HP 這類規格當成數量）
    const re = new RegExp(QTY_UNIT.source, 'g');
    let m = null, x;
    while ((x = re.exec(s))) {
      const before = s.slice(0, x.index);
      if (/[A-Za-z0-9\-.xX×*]$/.test(before)) continue;
      m = x;
    }
    if (m) {
      const rest = s.slice(0, m.index) + s.slice(m.index + m[0].length);
      return { qty: m[1], unit: m[2], rest: clean(rest.replace(/(?:共|總共|一共|合計|數量)\s*[:：]?\s*(?=\s|$)/g, '')) };
    }
    const mx = s.match(QTY_X);
    m = mx;
    if (m) return { qty: m[1], unit: '', rest: clean(s.slice(0, m.index + (CJK.test(m[0][0]) ? 1 : 0))) };
    return { qty: '', unit: '', rest: clean(s) };
  }

  // ── 1. 客戶紀錄 ──
  // 例：「大明機械 電話 04-2345678 耗材：濾心 2個、皮帶 A-42 1條、馬達 3HP 220V」
  // 日期：「115.12.8」（民國）、「2026/12/8」、「12/8」→ 2026-12-08
  function parseDate(s) {
    const m = String(s || '').trim().match(/^(\d{2,4})\s*[./\-年]\s*(\d{1,2})\s*[./\-月]\s*(\d{1,2})\s*日?$/) || String(s || '').trim().match(/^()(\d{1,2})\s*[./\-月]\s*(\d{1,2})\s*日?$/);
    if (!m) return '';
    let y = m[1] ? +m[1] : new Date().getFullYear();
    if (y < 1911) y += 1911;
    const mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  // 一行一個欄位的寫法：
  //   客戶 雄祥
  //   機型 VS720-2EC
  //   日期 115.12.8
  //   事件 配重原68T改58T…（下一行沒有欄位名稱，就接在事件後面）
  const EVENT_LABELS = ['事件', '內容', '說明', '處理', '維修', '問題', '狀況', '施工', '保養'];
  const LINE_LABELS = ['客戶', '日期', '耗材', '零件', '材料', '更換', ...EVENT_LABELS, ...INFO_KEYS, '機台', '機號'];
  const LINE_RE = new RegExp('^(' + LINE_LABELS.join('|') + ')\\s*[:：]?\\s*(.*)$');
  function parseLines(text, currentCustomer) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
    let customer = currentCustomer || '', date = '';
    const info = [], items = [], partText = [];
    let last = null;
    lines.forEach(line => {
      const m = line.match(LINE_RE);
      if (!m) {
        // 沒有欄位名稱的行：接在上一個事件／備註後面
        if (last && (EVENT_LABELS.includes(last.key) || last.key === '備註')) last.value += '\n' + line;
        else partText.push(line);
        return;
      }
      const key = m[1], val = clean(m[2]);
      if (key === '客戶') { if (val) customer = val; last = null; return; }
      if (key === '日期') { date = parseDate(val); if (!date && val) info.push(last = { key: '日期', value: val }); return; }
      if (['耗材', '零件', '材料', '更換'].includes(key)) { if (val) partText.push(val); last = null; return; }
      const k = key === '手機' ? '電話' : key === '機台' || key === '機號' ? '機型' : key;
      info.push(last = { key: k, value: val });
    });
    partText.forEach(t => parseCustomer(t, customer || '-').items.forEach(i => items.push(i)));
    return { customer, date, info: info.filter(i => i.value), items };
  }
  function looksLikeLines(text) {
    const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
    return lines.length >= 2 && lines.filter(l => LINE_RE.test(l)).length >= 2;
  }

  function parseCustomer(text, currentCustomer) {
    if (looksLikeLines(text)) return parseLines(text, currentCustomer);
    let t = clean(String(text || '').replace(/\r/g, '').replace(/\n+/g, '，'));
    let customer = '';
    let m = t.match(/^客戶\s*[:：]?\s*([^\s，,、；;：:]+)\s*[，,、；;：:]?\s*/);
    if (m) { customer = m[1]; t = t.slice(m[0].length); }
    else if (currentCustomer) customer = currentCustomer;
    else {
      m = t.match(/^([^\s，,、；;：:]+)\s*[，,、；;：:\s]\s*/);
      if (m && !INFO_RE.test(m[1]) && !LABEL_RE.test(m[1] + '：')) { customer = m[1]; t = t.slice(m[0].length); }
    }
    // 把「電話 xxx」「地址 xxx」先挑出來
    const segs = t.split(/[，,、；;。\n]+|\s+(?=(?:耗材|零件|材料|備品|電話|手機|地址|聯絡人|統編|備註)\s*[:：]?)/).map(clean).filter(Boolean);
    const info = [], items = [];
    segs.forEach(seg => {
      const im = seg.match(INFO_RE);
      if (im) { info.push({ key: im[1].replace(/^手機$/, '電話'), value: clean(im[2]) }); return; }
      seg = seg.replace(LABEL_RE, '');
      if (!seg) return;
      const q = takeQty(seg);
      const ns = splitNameSpec(q.rest);
      if (!ns.name) return;
      items.push({ name: ns.name, spec: ns.spec, qty: q.qty, unit: q.unit });
    });
    return { customer, date: '', info, items };
  }

  // ── 3. 機台零件 ──
  // 例：「A機台 用到 B零件 在C位置 總共用到4個」，一行一筆；下一行沒寫機台就沿用上一行的
  const VERB = /^(.*?)\s*(?:也)?(?:用到|使用了|使用|用了|需要|裝有|裝了|安裝了|安裝|搭配|配有|有用到|用)\s*(.+)$/;
  // 一行一個欄位的寫法：
  //   機種 PF4A
  //   料號 4AA024080
  //   品名 M24*80L外六角螺絲
  //   使用位置 進料室螺絲
  // 空一行、或同一個欄位又出現一次，就算下一筆（機種沒寫就沿用上一筆）
  const M_LABELS = [
    ['machine', ['機種', '機台', '機型', '設備']],
    ['partNo', ['料號', '品號', '零件編號', '編號', 'P/N', 'PN']],
    ['part', ['品名', '零件名稱', '零件', '名稱', '規格']],
    ['position', ['使用位置', '安裝位置', '位置']],
    ['qty', ['數量', '用量', '總數', '個數']],
    ['note', ['備註', '說明']],
  ];
  const M_LINE = new RegExp('^(' + M_LABELS.flatMap(x => x[1]).sort((a, b) => b.length - a.length).map(s => s.replace('/', '\\/')).join('|') + ')(?:\\s*[:：]\\s*|\\s+|$|(?=[^\\u3400-\\u9fff]))(.*)$', 'i');
  const mKey = label => (M_LABELS.find(x => x[1].some(l => l.toLowerCase() === label.toLowerCase())) || [])[0];
  function looksLikeMachineLines(text) {
    const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
    return lines.filter(l => M_LINE.test(l)).length >= 2;
  }
  // 「M24螺帽*2」「4CA024BR*2」→ 每組 2 個；「M8*20」前面是數字，是規格不是數量
  function splitPer(s) {
    const m = String(s || '').match(/^(.*?[^\d\s*xX×＊])\s*[*xX×＊]\s*(\d{1,2})$/);
    return m ? { v: clean(m[1]), per: m[2] } : { v: clean(s), per: '' };
  }
  // 欄位名稱可以自己一行，下面一行一個值；料號、品名依順序一一對應
  //   機種 / PF4A / 料號 / 4AA024080 / 4EC0024B / 4CA024BR*2 / 品名 / … / 使用位置 / 進料室 / 數量 / 6組
  function parseMachineSets(text, lastMachine) {
    if (!looksLikeMachineLines(text)) {
      // 舊寫法「A機台 用到 B零件 在C位置 4個」：一行一組，一組一個零件
      return parseMachine(text, lastMachine).map(r => ({ machine: r.machine, position: r.position, setQty: r.qty, setUnit: r.unit, note: '', text: r.text, parts: [{ partNo: '', part: r.part, per: '1' }] }));
    }
    const sets = [];
    let machine = lastMachine || '', cur = null, key = '', gap = false;
    const fresh = () => ({ machine: [], partNo: [], part: [], position: [], qty: [], note: [], lines: [] });
    const finish = () => {
      if (!cur) return;
      if (cur.machine.length) machine = cur.machine[cur.machine.length - 1];
      const n = Math.max(cur.partNo.length, cur.part.length);
      if (!n) return;
      const parts = [];
      for (let i = 0; i < n; i++) {
        const a = splitPer(cur.partNo[i]), b = splitPer(cur.part[i]);
        parts.push({ partNo: a.v, part: b.v, per: a.per || b.per || '1' });
      }
      let setQty = '', setUnit = '';
      const q = (cur.qty[0] || '').match(new RegExp('^(\\d+(?:\\.\\d+)?)\\s*(' + UNITS + ')?'));
      if (q) { setQty = q[1]; setUnit = q[2] || (n > 1 ? '組' : ''); } else if (cur.qty[0]) setQty = cur.qty[0];
      sets.push({ machine, position: [...new Set(cur.position)].join('、'), setQty, setUnit, note: cur.note.join(' '), text: cur.lines.join('\n'), parts });
    };
    String(text || '').replace(/\r/g, '').split('\n').forEach(raw => {
      const line = raw.trim();
      if (!line) { gap = true; key = ''; return; }
      const m = line.match(M_LINE);
      if (m) {
        const k = mKey(m[1]);
        // 同一個欄位又出現（或空行之後又開始寫）→ 下一組
        if (cur && ((cur[k].length && k !== key && k !== 'note') || (gap && (cur.partNo.length || cur.part.length)))) { finish(); cur = null; }
        if (!cur) cur = fresh();
        key = k; gap = false;
        const v = clean(m[2]);
        if (v) cur[k].push(v);
        cur.lines.push(line);
        return;
      }
      // 沒有欄位名稱：算是上一個欄位的下一個值；最前面的標題行（例如「機台零件區」）略過
      if (cur && key) { cur[key].push(line); cur.lines.push(line); }
    });
    finish();
    return sets;
  }

  function parseMachine(text, lastMachine) {
    const lines = String(text || '').replace(/\r/g, '').split(/[\n；;。]+/).map(clean).filter(Boolean);
    const rows = [];
    let machine = lastMachine || '';
    lines.forEach(line => {
      let rest = line;
      const m = line.match(VERB);
      if (m && m[1]) { machine = clean(m[1].replace(/[，,：:]$/, '')); rest = m[2]; }
      else if (m) rest = m[2];
      rest = clean(rest);
      // 數量：「總共用到4個」「共 4 顆」「x4」
      let qty = '', unit = '';
      let q = rest.match(new RegExp('[，,\\s]*(?:總共|一共|合計|共計|共)?\\s*(?:用到|用了|使用|需要|要|用)?\\s*(\\d+(?:\\.\\d+)?)\\s*(' + UNITS + ')?\\s*$'));
      if (q && (q[2] || /(?:總共|一共|合計|共計|共|用到|用了|使用|需要|要|用)\s*\d/.test(q[0]) || /\s\d+$/.test(rest))) {
        qty = q[1]; unit = q[2] || ''; rest = clean(rest.slice(0, q.index));
      } else if ((q = rest.match(QTY_X))) { qty = q[1]; rest = clean(rest.slice(0, q.index + (CJK.test(q[0][0]) ? 1 : 0))); }
      // 位置：「在C位置」「位置：馬達側」「裝在上蓋」
      let position = '';
      const p = rest.match(/[，,\s]*(?:裝在|位於|位置\s*[:：]?|放在|在|於)\s*(.+)$/);
      if (p && p.index > 0) { position = clean(p[1].replace(/[，,]$/, '')); rest = clean(rest.slice(0, p.index)); }
      const part = clean(rest.replace(/[，,]$/, ''));
      if (!part) return;
      rows.push({ machine, part, position, qty, unit, text: line });
    });
    return rows;
  }

  const api = { parseCustomer, parseMachine, parseMachineSets, splitNameSpec, takeQty, parseDate, EVENT_LABELS };
  if (typeof module !== 'undefined') module.exports = api; else root.Parse = api;
})(this);
