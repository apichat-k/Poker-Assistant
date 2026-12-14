import { ranks, suits, hands, examples, guideExamples, best } from './poker.js';
const known = (values) => values.filter((x) => x != null);
const fmt = (s) =>
  String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const btn = (id, label, cl = '', attr = '') =>
  '<button type="button" class="cursor-interaction ' +
  cl +
  '" data-do="' +
  id +
  '" ' +
  attr +
  '>' +
  label +
  '</button>';
const esc = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function face(x, action, empty, active = false) {
  const present = x != null,
    txt = present
      ? '<span>' + ranks[x % 13] + '</span><span>' + suits[Math.floor(x / 13)] + '</span>'
      : '<span>' + empty + '</span>';
  const cl =
    'rr-face' +
    (present ? (Math.floor(x / 13) % 2 ? ' rr-r' : '') : ' rr-empty') +
    (active ? ' rr-active' : '');
  return action
    ? btn(
        action,
        txt,
        cl,
        'aria-label="' +
          (action[0] === 'p' ? 'ไพ่ส่วนตัว' : 'ไพ่กลาง') +
          ' ช่อง ' +
          (+action[1] + 1) +
          (present ? ' ' + ranks[x % 13] + suits[Math.floor(x / 13)] : ' ว่าง') +
          '"',
      )
    : '<div class="' + cl + '">' + txt + '</div>';
}
function mini(cards, own = []) {
  return (
    '<div class="rr-mini">' +
    cards
      .map(
        (x) =>
          '<b class="' +
          (Math.floor(x / 13) % 2 ? 'rr-heart ' : '') +
          (own.includes(x) ? 'rr-own' : '') +
          '">' +
          ranks[x % 13] +
          suits[Math.floor(x / 13)] +
          '</b>',
      )
      .join('') +
    '</div>'
  );
}
function guide(side) {
  const close = btn('cancel', 'กลับ', 'rr-text');
  return (
    '<div class="rr-line"><strong>ลำดับไพ่ · สูงไปต่ำ</strong>' +
    close +
    '</div><div class="rr-hint">เลือก 5 ใบที่ดีที่สุดจาก 7 ใบ ใช้ไพ่ในมือได้ 0–2 ใบ ดอกไพ่มีค่าเท่ากัน</div>' +
    examples
      .map((_, j) => 9 - j)
      .map(
        (i) =>
          '<div class="rr-guide"><div class="rr-line"><strong>' +
          (10 - i) +
          '. ' +
          hands[i] +
          '</strong><span class="rr-muted">' +
          guideExamples[i][2] +
          '</span></div>' +
          mini(examples[i]) +
          '<div class="rr-muted">' +
          guideExamples[i][3] +
          '</div></div>',
      )
      .join('') +
    '<div class="rr-hint">ถ้าทั้ง 5 ใบมีค่าเท่ากัน ถือว่าเสมอ ไม่ใช้ใบที่ 6 หรือ 7 ตัดสิน</div>' +
    close
  );
}
function pct(n, total) {
  let v = (n * 100) / total;
  return v > 0 && v < 0.01
    ? '&lt;0.01%'
    : v > 99.99 && v < 100
      ? '&gt;99.99%'
      : Number(v.toFixed(2)) + '%';
}
function show(P, board, hole, { count, total, current, n, four }) {
  P.querySelector('#rr-hand').textContent = current;
  const order = hands
    .map((_, k) => k)
    .filter((k) => count[k] || ([4, 5, 6].includes(k) && total > 1))
    .sort((a, b) => count[b] - count[a]);
  const draw =
    four >= 0 && total > 1
      ? '<div class="rr-score"><div class="rr-line"><strong>ลุ้น Flush <span class="' +
        (four % 2 ? 'rr-red' : '') +
        '">' +
        suits[four] +
        '</span></strong><span class="rr-muted">เหลือ ' +
        (13 - 4) +
        ' จาก ' +
        n +
        ' ใบ</span></div><div class="rr-draw"><div><span class="rr-muted">ใบถัดไป</span><b>' +
        pct(9, n) +
        '</b></div><div><span class="rr-muted">ภายใน River</span><b>' +
        pct(count[5] + count[8] + count[9], total) +
        '</b></div></div></div>'
      : '';
  P.querySelector('#rr-results').innerHTML =
    total === 1
      ? '<div class="rr-result"><div class="rr-line rr-muted">ไพ่ดีที่สุด 5 ใบ · กรอบทองคือไพ่ในมือ</div>' +
        mini(best(board.concat(hole)).five, hole) +
        '</div>'
      : draw +
        '<div class="rr-divider"></div><div class="rr-line"><strong>มือดีที่สุดเมื่อจบ River</strong><span class="rr-muted">' +
        total.toLocaleString('en-US') +
        ' แบบ</span></div><div class="rr-odds">' +
        order
          .map(
            (k) =>
              '<span class="' +
              (count[k] ? '' : 'rr-zero') +
              '">' +
              hands[k] +
              '</span><div class="rr-track"><div style="width:' +
              (100 * count[k]) / total +
              '%"></div></div><span>' +
              pct(count[k], total) +
              '</span>',
          )
          .join('') +
        '</div>';
}

export { known, fmt, btn, esc, face, mini, guide, show };
