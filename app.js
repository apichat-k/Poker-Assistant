import { ranks, suits, hands, calculate, best, why } from './poker.js';
import { known, fmt, btn, esc, face, mini, guide, show } from './view.js';
import { readCards, loadSettings, saveSettings, configured } from './scan.js';

const $ = (s) => document.querySelector(s),
  table = $('#table'),
  modal = $('#sheet'),
  box = $('#content');
const blank = '----------',
  slots = ['Flop', 'Flop', 'Flop', 'Turn', 'River'];
const pairs = (cards) => cards.map((x) => (x == null ? '--' : String(x).padStart(2, '0'))).join('');
const unpack = (s) => s.match(/../g).map((x) => (x === '--' ? null : Number(x)));
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, '0')).join(
    '',
  );
const tiny = (s) => '<div class="rr-hint">' + s + '</div>';
const topbar = (t) =>
  '<div class="rr-line rr-bot"><strong>' + t + '</strong>' + btn('cancel', 'ปิด', 'rr-text') + '</div>';
const field = (label, id, v, min, max) =>
  '<label>' +
  label +
  '<input type="number" required inputmode="numeric" id="' +
  id +
  '" min="' +
  min +
  '" max="' +
  max +
  '" value="' +
  v +
  '"></label>';
const enter = (label) => '<button type="submit" class="rr-action">' + label + '</button>';
const form = (id, content) => '<form id="' + id + '" class="rr-form">' + content + '</form>';
const formName =
  '<label>ชื่อเล่น<input id="nickname" required maxlength="20" autocomplete="nickname" placeholder="ชื่อของคุณ"></label>';
const check = (id, label, on = false) =>
  '<label class="rr-select"><input type="checkbox" id="' +
  id +
  '" ' +
  (on ? 'checked' : '') +
  '><span>' +
  label +
  '</span></label>';
let roomId = '',
  uid = '',
  r = null,
  mode = '',
  owner = false,
  me = null,
  roster = {},
  live = {},
  hole = [null, null],
  hide = false;
let api,
  db,
  online = false,
  offset = 0,
  frozen = false,
  busy = false,
  selected = new Set(),
  manual = [],
  edit,
  cache = {},
  calcTask,
  toastTask;
let waiting = false,
  tabId = random(),
  viewerReady = false;
// Camera scan: { target: 'd' | 'p' | 'm<i>', status, draft, unsure, note, error, photo }
let scan = null,
  scanJob = 0,
  scanAbort = null;
let prefix = 'river.v1.';
const url = () => location.origin + location.pathname + '#' + roomId;
const at = () => Date.now() + offset;
const roomRef = (path) => (path ? api.ref(db, path) : api.ref(db));
const path = (type) => type + '/' + roomId;
const self = (type) => path(type) + '/' + uid;
const send = (changes) => api.update(roomRef(), changes);
const board = () => unpack(r.board);
const watch = (key, cb) =>
  api.onValue(
    roomRef(key),
    (s) => cb(s.val()),
    (e) => fail(e),
  );
const store = (k, v) => {
  try {
    if (v == null) localStorage.removeItem(prefix + k);
    else localStorage.setItem(prefix + k, JSON.stringify(v));
  } catch {}
};
const load = (k) => {
  try {
    return JSON.parse(localStorage.getItem(prefix + k));
  } catch {
    return null;
  }
};
function toast(msg) {
  clearTimeout(toastTask);
  $('#toast').textContent = msg;
  $('#toast').hidden = false;
  toastTask = setTimeout(() => ($('#toast').hidden = true), 2600);
}
function clearError() {
  $('#error').hidden = true;
  $('#alert').textContent = '';
}
function fail(e) {
  if (frozen) return;
  const msg = String(e?.message || e);
  let text = msg;
  if (/permission.denied/i.test(msg))
    text = 'ไม่มีสิทธิ์เข้าถึงข้อมูล ตรวจว่าห้องยังเปิดอยู่ และติดตั้ง Database Rules แล้ว';
  else if (/auth\/(operation-not-allowed|admin-restricted-operation|configuration-not-found)/.test(msg))
    text = 'กรุณาเปิด Anonymous ใน Firebase Authentication';
  else if (/auth\/invalid-api-key/.test(msg))
    text = 'ตรวจไฟล์ firebase-config.json และ API key ของ Web App';
  else if (/network|fetch|offline/i.test(msg))
    text = 'ติดต่อ Firebase ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง';
  const el = modal.open ? $('#alert') : $('#error');
  el.textContent = text;
  el.hidden = false;
}
function popup(key, content) {
  clearError();
  mode = key;
  box.innerHTML = content;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function dismiss() {
  endScan();
  mode = '';
  modal.close();
  box.innerHTML = '';
  clearError();
}
modal.addEventListener('cancel', (e) => {
  e.preventDefault();
  dismiss();
});
function go(id = '') {
  location.hash = id;
  location.reload();
}
function remember() {
  store('last', { id: roomId, title: owner ? 'Dealer' : me.name, hand: r.round });
}
function home() {
  const last = load('last');
  table.innerHTML =
    '<div class="rr-felt rr-hero"><div class="rr-fan">' +
    [11, 25, 10].map((x) => face(x)).join('') +
    '</div><div class="rr-title">Texas Hold’em</div><div class="rr-caption">เปิดโต๊ะกับเพื่อน · เล่นด้วยไพ่จริง</div></div><div class="rr-body">' +
    (last && /^[a-f0-9]{32}$/.test(last.id)
      ? btn('resume', 'กลับโต๊ะเดิม · ' + esc(last.title), 'rr-action rr-bot')
      : '') +
    form(
      'create',
      '<strong>สร้างโต๊ะสำหรับ Dealer</strong>' +
        field('Big Blind เริ่มต้น', 'bb', 100, 1, 99999999) +
        field('นาทีต่อระดับ', 'minutes', 15, 1, 180) +
        enter('สร้างโต๊ะ'),
    ) +
    '<div class="rr-divider"></div>' +
    tiny('ผู้เล่นสแกน QR หรือเปิดลิงก์จาก Dealer เพื่อเข้าห้อง') +
    btn('guide', 'คู่มือลำดับไพ่', 'rr-full') +
    btn('scanSetup', 'ตั้งค่าสแกนไพ่ด้วยกล้อง', 'rr-full rr-wide') +
    '</div>';
}
function missing() {
  frozen = true;
  dismiss();
  if (load('last')?.id === roomId) store('last', null);
  store('hole.' + roomId, null);
  table.innerHTML =
    '<div class="rr-body"><strong>ห้องปิดแล้ว หรือไม่พบโต๊ะนี้</strong>' +
    tiny('สแกน QR ล่าสุดจาก Dealer เพื่อเข้าห้องใหม่') +
    btn('home', 'กลับหน้าหลัก', 'rr-action') +
    '</div>';
}
function joinScreen() {
  table.innerHTML =
    '<div class="rr-felt"><div class="rr-brand">เข้าร่วมโต๊ะ ' +
    roomId.slice(-5).toUpperCase() +
    '</div><div class="rr-caption">มือ #' +
    r.round +
    ' · BB ' +
    r.bb +
    '</div></div><div class="rr-body">' +
    form(
      'join',
      formName +
        check('joinShare', 'อนุญาตให้ Dealer เรียกไพ่หลัง River เมื่อเลือกเทียบ ยกเว้นมือที่หมอบ') +
        tiny(
          'เลือกใช้ได้ตลอด หากอนุญาต ระบบจะเก็บไพ่ของมือนี้ไว้ใน Firebase จนกว่าจะล้างมือหรือปิดโต๊ะ',
        ) +
        enter('เข้าห้อง'),
    ) +
    '</div>';
}
function emptyProfile(name, share) {
  return { name, share, ready: false, fold: false, round: r.round };
}
function writePlayer(profile, cards) {
  return send({
    [self('profiles')]: profile,
    [self('pockets')]:
      profile.share && profile.ready && !profile.fold
        ? { pair: pairs(cards), round: profile.round }
        : null,
  });
}
function memo() {
  store('hole.' + roomId, { uid, round: r.round, cards: hole, hide });
}
async function savePlayer(cards, opts = {}) {
  const p = { ...me, ...opts, round: r.round, ready: known(cards).length === 2 };
  if (p.fold) {
    p.ready = false;
    cards = [null, null];
  }
  await writePlayer(p, cards);
  if (r.round !== p.round) return;
  me = p;
  hole = cards;
  memo();
  render();
}
async function presence() {
  if (!online || !me || frozen || owner) return;
  const ref = roomRef(self('live') + '/' + tabId);
  await api.onDisconnect(ref).remove();
  if (online && !frozen) await api.set(ref, true);
}
function syncProfile(p) {
  if (!p || frozen || !r) return;
  const prev = me;
  me = p;
  if (p.round !== r.round) {
    me = emptyProfile(p.name, p.share);
    hole = [null, null];
    hide = false;
    memo();
  } else if (!p.ready || p.fold) {
    if (p.fold || prev?.round !== p.round || known(hole).length === 2) hole = [null, null];
  }
  if (!viewerReady) {
    viewerReady = true;
    presence().catch(fail);
  }
  remember();
  render();
}
async function enterPlayer(profile) {
  const saved = load('hole.' + roomId);
  if (saved?.uid === uid && saved.round === r.round && Array.isArray(saved.cards)) {
    hole = saved.cards;
    hide = !!saved.hide;
  }
  if (profile.round !== r.round) {
    hole = [null, null];
    hide = false;
  } else if (profile.share && profile.ready && !profile.fold) {
    const rec = (await api.get(roomRef(self('pockets')))).val();
    if (rec?.round === r.round) hole = unpack(rec.pair);
  }
  me = profile;
  watch(self('profiles'), syncProfile);
}
async function startRoom(state) {
  r = state;
  owner = state.dealer === uid;
  if (owner) {
    remember();
    render();
    watch(path('profiles'), (v) => {
      roster = v || {};
      refreshList();
    });
    watch(path('live'), (v) => {
      live = v || {};
      refreshList();
    });
  } else {
    const p = (await api.get(roomRef(self('profiles')))).val();
    if (p) await enterPlayer(p);
    else joinScreen();
  }
}
function onRoom(state) {
  if (!state) {
    missing();
    return;
  }
  if (frozen) return;
  if (!r) {
    startRoom(state).catch(fail);
    return;
  }
  const changed = r.round !== state.round,
    boardChanged = r.board !== state.board;
  r = state;
  if (changed) {
    dismiss();
    selected.clear();
    manual = [];
    hole = [null, null];
    hide = false;
    cache = {};
    store('hole.' + roomId, null);
    if (me) me = emptyProfile(me.name, me.share);
    toast('เริ่มมือ #' + r.round);
  } else if (boardChanged && mode === 'pick' && edit.side === 'x') drawScan();
  else if (boardChanged && ['pick', 'compare', 'manual', 'results'].includes(mode)) dismiss();
  else if (boardChanged && mode === 'scan') drawScan();
  if (owner || me) {
    remember();
    render();
  }
}
function elapsed() {
  return r.spent + (r.running ? Math.max(0, at() - r.since) : 0);
}
function tick() {
  if (!r || frozen) return;
  const t = elapsed(),
    rem = Math.max(0, Math.ceil(r.sec - (t - r.base) / 1000)),
    txt = fmt(rem);
  const values = {
    left: txt,
    played: 'เล่นแล้ว ' + fmt(t / 1000),
    hint: !rem ? 'รอ Dealer เพิ่ม Blind' : r.running ? 'รอบละ ' + r.sec / 60 + ' นาที' : 'พักเวลา',
    watch: !rem ? '00:00 · รอ Dealer' : (r.running ? 'เหลือ ' : 'พัก · ') + txt,
  };
  for (const [k, val] of Object.entries(values)) {
    const el = $('#' + k);
    if (el) {
      el.textContent = val;
      if (k === 'left' || k === 'hint') el.classList.toggle('rr-status', !rem);
    }
  }
  if ($('#progress')) $('#progress').style.width = 100 - (100 * rem) / r.sec + '%';
}
function banner() {
  const cards = board(),
    n = known(cards).length;
  return (
    '<div class="rr-felt"><div class="rr-line"><div class="rr-brand">' +
    (owner ? 'Dealer' : 'Player') +
    '</div><span class="rr-caption">โต๊ะ ' +
    roomId.slice(-5).toUpperCase() +
    ' · มือ #' +
    r.round +
    '</span></div><div class="rr-line rr-table"><span>ไพ่กลาง</span><span class="rr-stage">' +
    ['Pre-flop', 'Flop 1/3', 'Flop 2/3', 'Flop', 'Turn', 'River'][n] +
    '</span></div><div class="rr-cards">' +
    cards.map((x, i) => face(x, owner ? 'd' + i : '', slots[i])).join('') +
    '</div>' +
    (n ? '<div class="rr-slots"><span>Flop</span><span>Turn</span><span>River</span></div>' : '') +
    (owner
      ? btn('scan_d', '📷 สแกนไพ่กลางด้วยกล้อง', 'rr-ghost rr-wide') +
        '<div class="rr-line rr-actions">' +
        btn('qr', 'แสดง QR Code', 'rr-ghost') +
        btn('settings', 'ตั้งค่า Blind', 'rr-ghost') +
        '</div>'
      : '<div class="rr-line rr-foot"><span>SB ' +
        r.bb / 2 +
        ' / BB ' +
        r.bb +
        '</span><span id="watch"></span></div>') +
    '</div>'
  );
}
function dealer() {
  return (
    '<div class="rr-line"><strong>Level ' +
    r.level +
    '</strong><span class="rr-muted" id="played"></span></div><div class="rr-metrics"><div>Big Blind<div id="rr-big" class="rr-number" style="font-size:' +
    (r.bb >= 100000 ? 23 : 35) +
    'px">' +
    r.bb +
    '</div><span class="rr-muted">SB ' +
    r.bb / 2 +
    '</span></div><div>เวลาคงเหลือ<div class="rr-number" id="left"></div><span class="rr-muted" id="hint"></span></div></div><div class="rr-track"><div id="progress"></div></div><div class="rr-pair">' +
    btn('pause', r.running ? 'พักเวลา' : 'เดินเวลาต่อ') +
    btn('level', 'เพิ่ม Blind', 'rr-action') +
    '</div><div class="rr-pair">' +
    btn('compare', 'เทียบไพ่', 'rr-gold') +
    btn('new', 'เริ่มมือใหม่') +
    '</div><div class="rr-line rr-bottom">' +
    btn('players', 'ผู้เล่น', 'rr-text', 'id="count"') +
    btn('guide', 'คู่มือลำดับไพ่', 'rr-text') +
    '</div><div class="rr-line">' +
    btn('home', 'กลับหน้าหลัก', 'rr-text') +
    btn('end', 'ปิดโต๊ะ', 'rr-text rr-close') +
    '</div>'
  );
}
function player() {
  const clash = known(hole).some((x) => board().includes(x)),
    ok = known(hole).length === 2 && !clash;
  let html =
    '<div class="rr-line"><strong class="rr-name">ไพ่ของ ' +
    esc(me.name) +
    '</strong>' +
    (me.fold ? '' : btn('hide', hide ? 'แสดงไพ่และผล' : 'ซ่อนไพ่และผล', 'rr-text')) +
    '</div>';
  if (me.fold) html += tiny('หมอบแล้ว · รอมือถัดไป');
  else if (hide) html += tiny('ซ่อนไพ่และผลบนจอนี้แล้ว');
  else {
    html +=
      '<div class="rr-pocket">' +
      hole.map((x, i) => face(x, 'p' + i, '+')).join('') +
      '<div><div class="rr-muted">มือตอนนี้</div><div class="rr-hand" id="rr-hand">' +
      (ok ? '…' : '—') +
      '</div></div></div>';
    html += btn('scan_p', '📷 สแกนไพ่ในมือด้วยกล้อง', 'rr-text rr-wide');
    if (clash) html += '<div class="rr-alert">ไพ่ซ้ำกับไพ่กลาง ตรวจไพ่ของคุณอีกครั้ง</div>';
    else if (!ok) html += tiny('แตะช่องไพ่เพื่อเลือกดอกและหน้าไพ่เอง หรือถ่ายรูปให้ระบบอ่านให้');
    else html += '<div id="rr-results" aria-live="polite">กำลังคำนวณ…</div>';
  }
  if (!me.fold)
    html +=
      '<div class="rr-gap rr-sm">' +
      check('share', 'บันทึกไพ่ให้ Dealer เทียบหลัง River ยกเว้นมือที่หมอบ', me.share) +
      '</div>';
  return (
    html +
    '<div class="rr-line rr-top">' +
    btn('guide', 'คู่มือลำดับไพ่', 'rr-text') +
    (me.fold ? '' : btn('fold', 'หมอบ', 'rr-fold')) +
    '</div><div class="rr-line rr-bottom">' +
    btn('home', 'กลับหน้าหลัก', 'rr-text') +
    btn('rejoin', 'ลิงก์เข้าห้องอีกครั้ง', 'rr-text') +
    '</div>'
  );
}
function render() {
  if (frozen || (!owner && !me)) return;
  clearTimeout(calcTask);
  table.innerHTML = banner() + '<div class="rr-body">' + (owner ? dealer() : player()) + '</div>';
  tick();
  refreshList();
  if ($('#rr-results')) {
    const key = r.board + pairs(hole);
    const draw = () => {
      if (!$('#rr-results') || r.board + pairs(hole) !== key) return;
      if (cache.key !== key) cache = { key, val: calculate(hole, known(board())) };
      show(table, board(), hole, cache.val);
    };
    if (cache.key === key) draw();
    else calcTask = setTimeout(draw, 20);
  }
}
function picker(side, i) {
  const cards =
    side === 'x'
      ? scan.draft
      : side === 'd'
        ? board()
        : side === 'p'
          ? hole
          : manual[+side.slice(1)].cards;
  edit = { side, i, cards, suit: null };
  drawPicker();
}
function drawPicker() {
  const { side, i, cards, suit } = edit;
  const boardSide = side === 'd' || (side === 'x' && scan.target === 'd');
  const used = cards.filter((_, k) => k !== i).concat(boardSide ? [] : board());
  const title = side === 'd' ? slots[i] + ' · ช่อง ' + (i + 1) : 'ไพ่ใบที่ ' + (i + 1);
  const target = side === 'd' || side === 'p' ? side : side[0] === 'm' ? side : '';
  popup(
    'pick',
    topbar(title) +
      (cards[i] != null ? '<div class="rr-bot">' + mini([cards[i]]) + '</div>' : '') +
      '<div class="rr-muted">1 · เลือกดอก</div><div class="rr-suits">' +
      suits
        .map((s, k) => btn('s' + k, s, k % 2 ? 'rr-red' : '', 'aria-pressed="' + (suit === k) + '"'))
        .join('') +
      '</div><div class="rr-muted">2 · เลือกหน้าไพ่</div><div class="rr-ranks">' +
      ranks
        .map((_, k) => 12 - k)
        .map((k) =>
          btn(
            'r' + k,
            ranks[k],
            suit % 2 ? 'rr-red' : '',
            suit == null || used.includes(k + 13 * suit) ? 'disabled' : '',
          ),
        )
        .join('') +
      '</div>' +
      (cards[i] != null ? btn('remove', 'นำไพ่ออกจากช่องนี้', 'rr-rm') : '') +
      (target ? btn('scan_' + target, '📷 สแกนทั้งชุดด้วยกล้องแทน', 'rr-text rr-wide') : ''),
  );
}
async function changeCard(card) {
  const { side, i, cards } = edit;
  const next = cards.slice();
  next[i] = card;
  if (side === 'x') {
    scan.draft = next;
    drawScan();
    return;
  }
  if (side === 'd') {
    await patch({ board: pairs(next) });
    manual = [];
    selected.clear();
  } else if (side === 'p') await savePlayer(next);
  else {
    manual[+side.slice(1)].cards = next;
    compareScreen();
    return;
  }
  dismiss();
}
// ---- Camera scan: photo -> Claude -> cards to confirm -> board / hand / manual player ----
const scanLimit = (target) => (target === 'd' ? 5 : 2);
function scanCurrent(target) {
  if (target === 'd') return board();
  if (target === 'p') return hole;
  return manual[+target.slice(1)]?.cards || [null, null];
}
function scanTitle(target) {
  if (target === 'd') return 'สแกนไพ่กลาง';
  if (target === 'p') return 'สแกนไพ่ในมือ';
  return 'สแกนไพ่ของ ' + esc(manual[+target.slice(1)]?.name || '');
}
function scanStart(target) {
  if (target[0] === 'm' && !manual[+target.slice(1)]) return;
  endScan();
  scan = { target, status: 'pick', draft: [], unsure: [], note: '', error: '', photo: '' };
  if (configured()) drawScan();
  else scanSettings();
}
function endScan() {
  scanJob++;
  scanAbort?.abort();
  scanAbort = null;
  if (scan?.photo) URL.revokeObjectURL(scan.photo);
  scan = null;
}
function scanSettings() {
  const s = loadSettings();
  popup(
    'scanSetup',
    topbar('ตั้งค่าสแกนไพ่ด้วยกล้อง') +
      tiny(
        'ระบบส่งรูปไปให้ Claude (AI ของ Anthropic) อ่านดอกและหน้าไพ่ ต้องมี API key หรือ Proxy ที่ผู้ดูแลเว็บตั้งไว้ ค่าที่ใส่เก็บไว้ในเครื่องนี้เท่านั้น ไม่ส่งขึ้น Firebase',
      ) +
      form(
        'scanCfg',
        '<label>Claude API key<input id="apikey" type="password" autocomplete="off" spellcheck="false" placeholder="' +
          (s.key ? 'บันทึกไว้แล้ว · เว้นว่างเพื่อใช้ค่าเดิม' : 'sk-ant-…') +
          '"></label>' +
          '<label>หรือ Proxy URL (ไม่ต้องใช้ API key)<input id="proxy" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://….workers.dev" value="' +
          esc(s.proxy || '') +
          '"></label>' +
          tiny(
            'ถ้าใส่ Proxy URL ระบบจะใช้ Proxy ก่อน · ขอ API key ได้ที่ platform.claude.com · ใช้เครื่องร่วมกับคนอื่น ให้ใช้ Proxy แทนการใส่ key',
          ) +
          enter('บันทึก'),
      ) +
      (s.key || s.proxy ? btn('scanForget', 'ลบการตั้งค่าในเครื่องนี้', 'rr-rm') : ''),
  );
}
function scanProblems() {
  const { target, draft } = scan;
  const cards = known(draft),
    limit = scanLimit(target);
  const errors = [];
  if (!cards.length) errors.push('ยังไม่มีไพ่ แตะช่องว่างเพื่อเพิ่มเอง หรือถ่ายใหม่');
  if (cards.length > limit)
    errors.push('มีไพ่ ' + cards.length + ' ใบ เกิน ' + limit + ' ใบ แตะใบที่ไม่ใช่แล้วกด “นำไพ่ออก”');
  if (new Set(cards).size !== cards.length) errors.push('มีไพ่ซ้ำกัน');
  if (target !== 'd') {
    const taken = new Set(board());
    if (target[0] === 'm')
      manual.forEach((m, k) => k !== +target.slice(1) && m.cards.forEach((x) => taken.add(x)));
    if (cards.some((x) => taken.has(x)))
      errors.push(target === 'p' ? 'ไพ่ซ้ำกับไพ่กลาง' : 'ไพ่ซ้ำกับไพ่กลางหรือผู้เล่นอื่น');
  }
  return errors;
}
function drawScan() {
  if (!scan) return;
  const { target, status, draft, unsure, note, error, photo } = scan;
  const shot = photo ? '<img class="rr-shot" src="' + photo + '" alt="รูปที่ถ่าย">' : '';
  const file = (capture, label, cl) =>
    '<label class="rr-file ' +
    cl +
    '"><input type="file" accept="image/*" hidden' +
    (capture ? ' capture="environment"' : '') +
    '>' +
    label +
    '</label>';
  const choose =
    '<div class="rr-pair">' +
    file(true, '📷 ถ่ายรูป', 'rr-action') +
    file(false, '🖼️ เลือกรูป', '') +
    '</div>';
  let html = topbar(scanTitle(target));
  if (status === 'pick') {
    html +=
      tiny(
        target === 'd'
          ? 'วางไพ่กลางเรียงจากซ้ายไปขวา (Flop → Turn → River) ถ่ายให้เห็นมุมไพ่ทุกใบชัด ๆ ไม่มีแสงสะท้อน'
          : 'ถ่ายไพ่ 2 ใบให้เห็นมุมไพ่ชัด ๆ ระวังอย่าให้คนอื่นเห็นจอ',
      ) +
      (known(scanCurrent(target)).length ? tiny('ไพ่ที่สแกนได้จะแทนที่ไพ่เดิมหลังกดยืนยัน') : '') +
      choose +
      btn('scanSetup', 'ตั้งค่าการสแกน', 'rr-text rr-wide');
  } else if (status === 'busy') {
    html +=
      shot +
      '<div class="rr-line rr-scanning" aria-live="polite"><span>กำลังอ่านไพ่จากรูป…</span></div>' +
      btn('scanAgain', 'ยกเลิกแล้วถ่ายใหม่', 'rr-text rr-wide');
  } else if (status === 'error') {
    html +=
      shot +
      '<div class="rr-alert" role="alert">' +
      esc(error) +
      '</div>' +
      choose +
      btn('scanSetup', 'ตั้งค่าการสแกน', 'rr-text rr-wide');
  } else {
    const problems = scanProblems();
    html +=
      shot +
      '<div class="rr-muted">ตรวจให้ตรงกับไพ่จริง แตะไพ่เพื่อแก้ · กรอบแดงคือใบที่ระบบไม่มั่นใจ</div>' +
      '<div class="rr-draft">' +
      draft
        .map((x, k) =>
          face(x, 'x' + k, target === 'd' ? slots[k] || '+' : '+').replace(
            'class="cursor-interaction rr-face',
            'class="cursor-interaction rr-face' + (x != null && unsure.includes(x) ? ' rr-unsure' : ''),
          ),
        )
        .join('') +
      '</div>' +
      (note ? tiny(esc(note)) : '') +
      problems.map((t) => '<div class="rr-alert">' + t + '</div>').join('') +
      '<div class="rr-pair">' +
      btn('scanAgain', 'ถ่ายใหม่') +
      btn('scanUse', 'ใช้ไพ่ชุดนี้', 'rr-action', problems.length ? 'disabled' : '') +
      '</div>';
  }
  popup('scan', html);
}
async function recognize(file) {
  const s = scan,
    job = ++scanJob;
  scanAbort?.abort();
  scanAbort = new AbortController();
  if (s.photo) URL.revokeObjectURL(s.photo);
  Object.assign(s, { status: 'busy', error: '', photo: URL.createObjectURL(file) });
  drawScan();
  try {
    const out = await readCards(file, s.target === 'd' ? 'board' : 'hand', scanAbort.signal);
    if (job !== scanJob || scan !== s) return;
    const cards = out.cards.map((c) => c.card),
      size = Math.max(scanLimit(s.target), cards.length);
    Object.assign(s, {
      status: 'done',
      draft: Array.from({ length: size }, (_, k) => cards[k] ?? null),
      unsure: out.cards.filter((c) => !c.sure).map((c) => c.card),
      note: out.note,
    });
  } catch (e) {
    if (job !== scanJob || scan !== s) return;
    Object.assign(s, { status: 'error', error: String(e?.message || e) });
  }
  if (mode === 'scan') drawScan();
}
async function useScan() {
  if (!scan || scan.status !== 'done' || scanProblems().length) return;
  const { target } = scan,
    cards = known(scan.draft),
    fill = (n) => Array.from({ length: n }, (_, k) => cards[k] ?? null);
  if (target === 'd') {
    await patch({ board: pairs(fill(5)) });
    manual = [];
    selected.clear();
    dismiss();
    toast('ใส่ไพ่กลาง ' + cards.length + ' ใบแล้ว');
  } else if (target === 'p') {
    await savePlayer(fill(2));
    dismiss();
  } else {
    const m = manual[+target.slice(1)];
    if (m) m.cards = fill(2);
    endScan();
    compareScreen();
  }
}
function qr() {
  popup(
    'qr',
    topbar('เข้าห้อง ' + roomId.slice(-5).toUpperCase()) +
      '<div class="rr-invite"><canvas id="code" aria-label="สแกนเพื่อเข้าห้อง"></canvas>' +
      tiny('สแกนด้วยกล้องมือถือ แล้วเปิดใน Safari หรือ Chrome') +
      '<input id="invite" aria-label="ลิงก์เข้าห้อง" readonly value="' +
      esc(url()) +
      '">' +
      btn('copy', 'คัดลอกลิงก์', 'rr-action rr-top') +
      '</div>',
  );
  const c = $('#code'),
    qr = window.qrcode(0, 'M');
  qr.addData(url());
  qr.make();
  const n = qr.getModuleCount(),
    s = 10;
  c.width = c.height = (n + 8) * s;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#092e25';
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) if (qr.isDark(i, j)) ctx.fillRect((j + 4) * s, (i + 4) * s, s, s);
}
function unavailable(p) {
  if (p.round !== r.round) return 'ยังไม่ลงไพ่';
  if (p.fold) return 'หมอบแล้ว';
  if (!p.share) return 'ไม่ได้อนุญาต';
  if (!p.ready) return 'ไพ่ไม่ครบ';
  return '';
}
function label(id) {
  const name = roster[id].name;
  return (
    esc(name) +
    (Object.values(roster).filter((p) => p.name === name).length > 1 ? ' · ' + esc(id.slice(-5)) : '')
  );
}
function listHTML(compare) {
  const rows = Object.entries(roster);
  return (
    rows
      .map(([id, p]) => {
        const status = unavailable(p);
        const text =
          label(id) + '<div class="rr-muted">' + (live[id] ? 'ออนไลน์' : 'ออฟไลน์') + '</div>';
        return (
          '<label class="rr-select">' +
          (compare
            ? '<input type="checkbox" data-player="' +
              esc(id) +
              '" ' +
              (status ? 'disabled ' : '') +
              (selected.has(id) ? 'checked' : '') +
              '>'
            : '') +
          '<span>' +
          text +
          '</span><small>' +
          (status || 'พร้อมเทียบ') +
          '</small></label>'
        );
      })
      .join('') || tiny('ยังไม่มีผู้เล่นที่เข้าผ่าน QR')
  );
}
function refreshList() {
  for (const id of selected) if (!roster[id] || unavailable(roster[id])) selected.delete(id);
  if ($('#count'))
    $('#count').textContent =
      'ผู้เล่นออนไลน์ ' +
      Object.keys(roster).filter((id) => live[id]).length +
      '/' +
      Object.keys(roster).length;
  if (mode === 'players' || mode === 'compare') {
    if ($('#list')) $('#list').innerHTML = listHTML(mode === 'compare');
    updateCount();
  }
}
function updateCount() {
  const n = selected.size + manual.length,
    button = $('#results');
  if (button) {
    button.disabled = n < 2 || manual.some((p) => known(p.cards).length !== 2) || waiting;
    button.textContent = 'ดูผลเทียบไพ่ (' + n + ')';
  }
}
function compareScreen() {
  if (board().includes(null)) {
    popup('wait', topbar('เทียบไพ่') + tiny('ลงไพ่กลางครบ 5 ใบก่อนเทียบไพ่'));
    return;
  }
  popup(
    'compare',
    topbar('เทียบไพ่ · มือ #' + r.round) +
      tiny('เลือกผู้เล่นที่ยังอยู่ในมืออย่างน้อย 2 คน') +
      '<div id="list">' +
      listHTML(true) +
      '</div>' +
      manual
        .map(
          (p, i) =>
            '<div class="rr-result"><strong class="rr-word">' +
            esc(p.name) +
            ' · กรอกเอง</strong><div class="rr-inline">' +
            p.cards.map((v, k) => face(v, 'm' + i + '_' + k, '+')).join('') +
            btn('scan_m' + i, '📷 สแกน', 'rr-text', 'aria-label="สแกนไพ่ของ ' + esc(p.name) + '"') +
            btn('del' + i, 'ลบ', 'rr-text rr-close') +
            '</div></div>',
        )
        .join('') +
      btn('manual', '+ เพิ่มคนที่ไม่ได้ใช้เว็บ', 'rr-text rr-top') +
      btn('results', 'ดูผลเทียบไพ่', 'rr-action', 'id="results"'),
  );
  updateCount();
}
async function results() {
  const ids = [...selected],
    round = r.round,
    b = r.board;
  const rows = manual.map((m) => ({ name: esc(m.name) + ' (กรอกเอง)', cards: m.cards.slice() }));
  if (rows.length + ids.length < 2 || board().includes(null)) return;
  waiting = true;
  updateCount();
  try {
    if (ids.length) {
      const requests = Object.fromEntries(
        ids.map((id) => [id, { board: b, round, at: api.serverTimestamp() }]),
      );
      await api.set(roomRef(path('asks')), requests);
      try {
        const fetched = await Promise.all(
          ids.map(async (id) => {
            const val = (await api.get(roomRef(path('pockets') + '/' + id))).val();
            if (val?.round !== round || !roster[id] || unavailable(roster[id]))
              throw Error('ไพ่เปลี่ยนแล้ว โปรดเลือกใหม่');
            return { name: label(id), cards: unpack(val.pair) };
          }),
        );
        rows.push(...fetched);
      } finally {
        await api.remove(roomRef(path('asks')));
      }
    }
    if (mode !== 'compare' || round !== r.round || b !== r.board) return;
    const seen = new Set(board());
    for (const p of rows)
      for (const card of p.cards) {
        if (card == null || seen.has(card))
          throw Error('พบไพ่ซ้ำหรือไพ่ไม่ครบ ตรวจไพ่กลางและไพ่ของผู้เล่นที่เลือก');
        seen.add(card);
      }
    const all = rows
      .map((p) => ({ ...best(board().concat(p.cards)), p }))
      .sort((a, b) => b.value - a.value);
    const win = all.filter((x) => x.value === all[0].value);
    const title =
      win.length > 1 ? 'เสมอ · ' + win.map((x) => x.p.name).join(' และ ') : all[0].p.name + ' ชนะ';
    popup(
      'results',
      topbar('ผลเทียบไพ่ · มือ #' + r.round) +
        '<div class="rr-score rr-word"><div class="rr-winner">' +
        title +
        '</div>' +
        why(all[0], all[1]) +
        '</div>' +
        tiny('กรอบทองคือไพ่ในมือที่ใช้ในชุด 5 ใบ') +
        all
          .map(
            (row) =>
              '<div class="rr-result"><div class="rr-line"><strong class="rr-word ' +
              (win.includes(row) ? 'rr-mark' : '') +
              '">' +
              row.p.name +
              ' · ' +
              hands[row.cat] +
              '</strong><span class="rr-muted">ในมือ ' +
              row.p.cards.map((x) => ranks[x % 13] + suits[Math.floor(x / 13)]).join(' ') +
              '</span></div>' +
              mini(row.five, row.p.cards) +
              '</div>',
          )
          .join('') +
        '<div class="rr-pair">' +
        btn('back', 'เลือกใหม่') +
        btn('new', 'เริ่มมือใหม่', 'rr-action') +
        '</div>',
    );
  } finally {
    waiting = false;
    updateCount();
  }
}
function confirmAction(action, title, description, yes) {
  popup('confirm', topbar(title) + tiny(description) + btn(action, yes, 'rr-action'));
}
const patch = (data) => api.update(roomRef(path('rooms')), data);
function timer(bb, minutes) {
  return {
    bb,
    level: 1,
    sec: minutes * 60,
    running: true,
    since: api.serverTimestamp(),
    spent: 0,
    base: 0,
  };
}
async function submit(formId, submitter) {
  switch (formId) {
    case 'create': {
      const id = random();
      await api.set(roomRef('rooms/' + id), {
        dealer: uid,
        round: 1,
        board: blank,
        ...timer(+$('#bb').value, +$('#minutes').value),
      });
      store('last', { id, title: 'Dealer', hand: 1 });
      go(id);
      return;
    }
    case 'join': {
      const name = $('#nickname').value.trim();
      if (!name) throw Error('กรุณาใส่ชื่อเล่น');
      const profile = emptyProfile(name, $('#joinShare').checked);
      await writePlayer(profile, [null, null]);
      await enterPlayer(profile);
      return;
    }
    case 'config':
      await patch(timer(+$('#bb').value, +$('#minutes').value));
      dismiss();
      return;
    case 'next': {
      const t = elapsed(),
        bb = +$('#newbb').value;
      await patch({
        bb,
        level: r.level + 1,
        base: t,
        spent: t,
        running: true,
        since: api.serverTimestamp(),
      });
      dismiss();
      return;
    }
    case 'extra': {
      const name = $('#nickname').value.trim();
      if (!name) throw Error('กรุณาใส่ชื่อ');
      if (manual.some((m) => m.name === name)) throw Error('ชื่อนี้มีแล้ว กรุณาใช้ชื่ออื่น');
      manual.push({ name, cards: [null, null] });
      if (submitter?.dataset.scan) scanStart('m' + (manual.length - 1));
      else compareScreen();
      return;
    }
    case 'scanCfg': {
      const key = $('#apikey').value.trim(),
        proxy = $('#proxy').value.trim().replace(/\/+$/, '');
      const old = loadSettings();
      if (proxy && !/^https:\/\/[^\s/]+/i.test(proxy) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(proxy))
        throw Error('Proxy URL ต้องขึ้นต้นด้วย https://');
      if (key && !/^sk-ant-/.test(key)) throw Error('API key ของ Claude ขึ้นต้นด้วย sk-ant-');
      const next = { key: key || old.key || '', proxy };
      if (!next.key && !next.proxy) throw Error('ใส่ API key หรือ Proxy URL อย่างน้อยหนึ่งอย่าง');
      saveSettings(next);
      toast('บันทึกการตั้งค่าสแกนแล้ว');
      if (scan) drawScan();
      else dismiss();
      return;
    }
  }
}
async function action(a) {
  if (/^d[0-4]$|^p[01]$/.test(a)) {
    picker(a[0], +a[1]);
    return;
  }
  if (/^m[0-9]+_[01]$/.test(a)) {
    const [side, k] = a.split('_');
    picker(side, +k);
    return;
  }
  if (/^scan_(d|p|m[0-9]+)$/.test(a)) {
    scanStart(a.slice(5));
    return;
  }
  if (/^x[0-9]$/.test(a)) {
    picker('x', +a[1]);
    return;
  }
  if (/^del[0-9]+$/.test(a)) {
    manual.splice(+a.slice(3), 1);
    compareScreen();
    return;
  }
  if (/^s[0-3]$/.test(a)) {
    edit.suit = +a[1];
    drawPicker();
    return;
  }
  if (/^r[0-9]+$/.test(a)) {
    await changeCard(edit.suit * 13 + Number(a.slice(1)));
    return;
  }
  switch (a) {
    case 'cancel':
      if (mode === 'pick' && edit.side === 'x') drawScan();
      else if (mode === 'scanSetup' && scan) drawScan();
      else if ((mode === 'scan' || mode === 'scanSetup') && scan?.target[0] === 'm') {
        endScan();
        compareScreen();
      } else if (mode === 'manual' || (mode === 'pick' && edit.side[0] === 'm')) compareScreen();
      else dismiss();
      break;
    case 'scanSetup':
      scanSettings();
      break;
    case 'scanForget':
      saveSettings(null);
      toast('ลบการตั้งค่าสแกนแล้ว');
      scanSettings();
      break;
    case 'scanAgain':
      if (!scan) break;
      scanAbort?.abort();
      scanJob++;
      Object.assign(scan, { status: 'pick', error: '' });
      drawScan();
      break;
    case 'scanUse':
      await useScan();
      break;
    case 'home':
      go();
      break;
    case 'resume':
      go(load('last').id);
      break;
    case 'guide':
      popup('guide', guide('d'));
      break;
    case 'qr':
    case 'rejoin':
      qr();
      break;
    case 'copy':
      try {
        await navigator.clipboard.writeText(url());
        box.querySelector('[data-do="copy"]').textContent = 'คัดลอกแล้ว';
      } catch {
        $('#invite').select();
        throw Error('กดค้างที่ลิงก์แล้วเลือกคัดลอก');
      }
      break;
    case 'settings':
      popup(
        'config',
        topbar('ตั้งค่า Blind') +
          form(
            'config',
            field('BB เริ่มต้น', 'bb', r.bb, 1, 99999999) +
              field('นาทีต่อระดับ', 'minutes', r.sec / 60, 1, 180) +
              tiny('เริ่มเวลาใหม่ที่ Level 1 โดยไม่ล้างไพ่ · SB = BB ÷ 2') +
              enter('บันทึกและเริ่มเวลา'),
          ),
      );
      break;
    case 'pause':
      await patch({ spent: elapsed(), since: api.serverTimestamp(), running: !r.running });
      break;
    case 'level':
      popup(
        'level',
        topbar('เพิ่ม Blind') +
          form(
            'next',
            field('BB ใหม่ · ตอนนี้ ' + r.bb, 'newbb', '', 1, 99999999) +
              tiny('เริ่มนับถอยหลังใหม่ ' + r.sec / 60 + ' นาทีเมื่อยืนยัน') +
              enter('ยืนยัน BB ใหม่'),
          ),
      );
      $('#newbb').focus();
      break;
    case 'remove':
      await changeCard(null);
      break;
    case 'new':
      confirmAction(
        'nextHand',
        'เริ่มมือใหม่?',
        'ล้างไพ่ทุกคนและไพ่กลาง โดย BB และเวลายังเหมือนเดิม',
        'เริ่มมือใหม่',
      );
      break;
    case 'nextHand':
      await send({
        [path('rooms') + '/round']: r.round + 1,
        [path('rooms') + '/board']: blank,
        [path('asks')]: null,
        [path('pockets')]: null,
      });
      dismiss();
      break;
    case 'end':
      confirmAction(
        'closeTable',
        'ปิดโต๊ะนี้?',
        'ลบข้อมูลห้องและไพ่ที่ส่งมา ทุกคนจะใช้ลิงก์นี้ต่อไม่ได้ หากแค่พักให้ปิดแท็บแทน',
        'ยืนยันปิดโต๊ะ',
      );
      break;
    case 'closeTable':
      await send(
        Object.fromEntries(['rooms', 'profiles', 'asks', 'pockets', 'live'].map((k) => [path(k), null])),
      );
      go();
      break;
    case 'players':
      popup(
        'players',
        topbar('ผู้เล่นในห้อง') +
          '<div id="list">' +
          listHTML(false) +
          '</div>' +
          btn('qr', 'แสดง QR Code', 'rr-action rr-top'),
      );
      break;
    case 'compare':
      selected.clear();
      manual = [];
      compareScreen();
      break;
    case 'back':
      compareScreen();
      break;
    case 'manual':
      popup(
        'manual',
        topbar('เพิ่มผู้เล่น') +
          form(
            'extra',
            formName +
              '<button type="submit" class="rr-action" data-scan="1">เพิ่มและสแกนไพ่ด้วยกล้อง</button>' +
              '<button type="submit">เพิ่มและกรอกไพ่เอง</button>',
          ),
      );
      break;
    case 'results':
      await results();
      break;
    case 'hide':
      hide = !hide;
      memo();
      render();
      break;
    case 'fold':
      confirmAction(
        'confirmFold',
        'หมอบมือนี้?',
        'ไพ่ในมือจะถูกล้าง และ Dealer จะเรียกไพ่ชุดนี้ไม่ได้',
        'ยืนยันหมอบ',
      );
      break;
    case 'confirmFold':
      await savePlayer([null, null], { fold: true });
      dismiss();
      break;
  }
}
async function run(fn, local = false) {
  if (busy) return;
  clearError();
  if (!online && !local) {
    fail('ยังไม่ได้เชื่อมต่อ รอให้ขึ้นว่าออนไลน์แล้วลองใหม่');
    return;
  }
  busy = true;
  try {
    await fn();
  } catch (e) {
    fail(e);
    if (!frozen && r) render();
  } finally {
    busy = false;
  }
}
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const id = e.target.id;
  run(() => submit(id, e.submitter), id === 'scanCfg');
});
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-do]');
  if (!btn || btn.disabled) return;
  const a = btn.dataset.do;
  const local =
    ['guide', 'cancel', 'home', 'hide', 'resume', 'copy', 'qr', 'rejoin'].includes(a) ||
    /^(scan(?!Use)|x[0-9])/.test(a) ||
    (mode === 'pick' && edit?.side === 'x' && /^(s[0-3]|r[0-9]+|remove)$/.test(a));
  run(() => action(a), local);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.type === 'file') {
    const file = el.files?.[0];
    el.value = '';
    if (file && scan) recognize(file);
  } else if (el.id === 'share') {
    const share = el.checked;
    el.checked = me.share;
    run(() => savePlayer(hole, { share }));
  } else if (el.dataset.player) {
    if (el.checked) selected.add(el.dataset.player);
    else selected.delete(el.dataset.player);
    updateCount();
  }
});
async function boot() {
  window.started = true;
  const res = await fetch('./firebase-config.json', { cache: 'no-store' });
  if (!res.ok)
    throw Error('ไม่พบ firebase-config.json กรุณาทำขั้นตอนตั้งค่า Firebase แล้วอัปโหลดไฟล์นี้');
  const cfg = await res.json();
  if (!cfg.apiKey || !cfg.projectId || !cfg.appId || !cfg.databaseURL || cfg.private_key)
    throw Error('ตรวจ Web App Config อีกครั้ง ต้องมี apiKey, projectId, appId และ databaseURL');
  const cdn = 'https://www.gstatic.com/firebasejs/12.7.0/firebase-';
  const [core, authLib, dbLib] = await Promise.all(
    ['app', 'auth', 'database'].map((k) => import(cdn + k + '.js')),
  );
  api = dbLib;
  const app = core.initializeApp(cfg, 'river-room'),
    auth = authLib.getAuth(app);
  db = api.getDatabase(app);
  // Firebase connection
  await auth.authStateReady();
  uid = (auth.currentUser || (await authLib.signInAnonymously(auth)).user).uid;
  prefix += cfg.projectId + '.' + uid + '.';
  roomId = location.hash.slice(1);
  watch('.info/serverTimeOffset', (n) => {
    offset = n || 0;
    tick();
  });
  watch('.info/connected', (yes) => {
    online = !!yes;
    $('#status').textContent = online ? '● ออนไลน์' : '○ กำลังเชื่อมต่อ';
    $('#status').className = online ? 'ok' : 'off';
    if (online) {
      clearError();
      presence().catch(fail);
    }
  });
  if (!roomId) home();
  else if (!/^[a-f0-9]{32}$/.test(roomId)) missing();
  else watch(path('rooms'), onRoom);
  setInterval(tick, 500);
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
  window.addEventListener('hashchange', () => location.reload());
}
boot().catch((e) => {
  table.innerHTML =
    '<div class="rr-body">เปิดโต๊ะไม่สำเร็จ ' + btn('home', 'ลองอีกครั้ง', 'rr-text') + '</div>';
  fail(e);
});
