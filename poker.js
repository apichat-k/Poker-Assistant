const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'],
  suits = ['♠', '♥', '♣', '♦'];
const hands = [
  'High Card',
  'One Pair',
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
  'Royal Flush',
];
const deck = Array.from({ length: 52 }, (_, i) => i);
const top = new Int8Array(8192),
  str = new Int8Array(8192),
  five = new Int32Array(8192);
for (let m = 1; m < 8192; m++) {
  top[m] = 31 - Math.clz32(m);
  let bits = m;
  for (let k = 0; k < 5 && bits; k++) {
    const bit = 1 << top[bits];
    five[m] |= bit;
    bits ^= bit;
  }
  if ((m & 4111) === 4111) str[m] = 3;
  for (let i = 4; i < 13; i++) if (((m >> (i - 4)) & 31) === 31) str[m] = i;
}
const unit = 1048576;
function score(cards) {
  let a = 0,
    b = 0,
    c = 0,
    d = 0,
    p = 0,
    t = 0,
    q = 0,
    m = 0;
  for (let i = 0; i < cards.length; i++) {
    let x = cards[i],
      bit = 1 << x % 13;
    q |= t & bit;
    t |= p & bit;
    p |= m & bit;
    m |= bit;
    if (x < 13) a |= bit;
    else if (x < 26) b |= bit;
    else if (x < 39) c |= bit;
    else d |= bit;
  }
  let f = flushMask(a) || flushMask(b) || flushMask(c) || flushMask(d);
  if (f && str[f]) return (str[f] === 12 ? 9 : 8) * unit + str[f];
  if (q) return 7 * unit + top[q] * 16 + top[m ^ q];
  if (t && p ^ (1 << top[t])) return 6 * unit + top[t] * 16 + top[p ^ (1 << top[t])];
  if (f) return 5 * unit + five[f];
  if (str[m]) return 4 * unit + str[m];
  if (t) {
    let rest = m ^ t;
    return 3 * unit + top[t] * 256 + top[rest] * 16 + top[rest ^ (1 << top[rest])];
  }
  if (p & (p - 1)) {
    let hi = top[p],
      lo = top[p ^ (1 << hi)];
    return 2 * unit + hi * 256 + lo * 16 + top[m ^ (1 << hi) ^ (1 << lo)];
  }
  if (p) {
    let rest = m ^ p,
      x = top[rest];
    rest ^= 1 << x;
    let y = top[rest];
    return unit + top[p] * 4096 + x * 256 + y * 16 + top[rest ^ (1 << y)];
  }
  return five[m];
}
function flushMask(v) {
  let n = v;
  for (let i = 0; i < 4 && n; i++) n &= n - 1;
  return n ? v : 0;
}
function calculate(hole, board) {
  const own = hole.concat(board),
    pool = deck.filter((v) => !own.includes(v)),
    n = pool.length;
  const current =
    own.length >= 5
      ? hands[Math.floor(score(own) / unit)]
      : hole[0] % 13 === hole[1] % 13
        ? 'One Pair'
        : 'High Card';
  const bySuit = suits.map((_, k) => own.filter((v) => Math.floor(v / 13) === k).length);
  const four = bySuit.indexOf(4),
    count = Array(10).fill(0);
  let total = 0;
  function run(pos, start) {
    if (pos === 7) {
      count[Math.floor(score(own) / unit)]++;
      total++;
      return;
    }
    for (let i = start; i <= n - (7 - pos); i++) {
      own[pos] = pool[i];
      run(pos + 1, i + 1);
    }
  }
  run(own.length, 0);
  return { current, count, total, n, four };
}
const guideExamples = [
  ['AK973', 'shcds', 'ไพ่สูง', 'เทียบไพ่สูงสุด แล้วไล่ลงมาทีละใบ'],
  ['AAK94', 'shcds', 'หนึ่งคู่', 'เทียบคู่ก่อน แล้วเทียบไพ่ที่เหลือทีละใบ'],
  ['KK774', 'shcds', 'สองคู่', 'เทียบคู่ใหญ่ คู่เล็ก แล้วจึงเทียบไพ่ใบที่ห้า'],
  ['888A4', 'shcds', 'ตอง', 'เทียบตองก่อน แล้วจึงเทียบไพ่ที่เหลือ'],
  ['98765', 'shcds', 'เรียง', 'เรียง 5 ใบ เทียบใบสูงสุด A–2–3–4–5 นับ 5 สูงสุด'],
  ['AQ953', 'hhhhh', 'สี', 'ดอกเดียวกัน 5 ใบ เทียบจากใบสูงสุดลงมา'],
  ['777KK', 'shchs', 'ฟูลเฮาส์', 'ตองกับคู่ เทียบตองก่อน แล้วค่อยเทียบคู่'],
  ['9999A', 'shcds', 'สี่ใบเหมือน', 'เทียบไพ่สี่ใบก่อน แล้วเทียบไพ่ใบที่ห้า'],
  ['98765', 'ccccc', 'เรียงสี', 'เรียงดอกเดียวกัน เทียบใบสูงสุด'],
  ['AKQJT', 'sssss', 'รอยัลฟลัช', '10 ถึง A ดอกเดียวกัน สูงที่สุด'],
];
const examples = guideExamples.map(([r, s]) =>
  [...r].map((v, i) => '23456789TJQKA'.indexOf(v) + 13 * 'shcd'.indexOf(s[i])),
);
function best(cards) {
  const value = score(cards),
    cat = Math.floor(value / unit);
  for (let i = 0; i < 6; i++)
    for (let j = i + 1; j < 7; j++) {
      let five = cards.filter((_, k) => i !== k && j !== k);
      if (score(five) !== value) continue;
      const freq = Array(13).fill(0);
      for (const x of five) freq[x % 13]++;
      const wheel = (cat === 8 || cat === 4) && freq[12] && freq[3];
      const weight = (x) => (wheel && x % 13 === 12 ? -1 : x % 13);
      five.sort((a, b) => freq[b % 13] - freq[a % 13] || weight(b) - weight(a));
      return { value, cat, five };
    }
}
function why(first, second) {
  if (first.cat !== second.cat) return hands[first.cat] + ' ชนะ ' + hands[second.cat];
  const k = first.five.findIndex((x, i) => x % 13 !== second.five[i] % 13);
  if (k < 0) return 'ไพ่ดีที่สุดทั้ง 5 ใบมีค่าเท่ากัน';
  const cat = first.cat;
  let criterion = [
    'ไพ่สูง',
    k ? 'ไพ่เสริม (Kicker)' : 'คู่',
    k === 0 ? 'คู่ใหญ่' : k === 2 ? 'คู่เล็ก' : 'ไพ่เสริม (Kicker)',
    k ? 'ไพ่เสริม (Kicker)' : 'ตอง',
    'ไพ่สูงสุด',
    'ไพ่สูง',
    k ? 'คู่' : 'ตอง',
    k ? 'ไพ่เสริม (Kicker)' : 'ไพ่สี่ใบ',
    'ไพ่สูงสุด',
    '',
  ][cat];
  return (
    hands[cat] +
    ' เหมือนกัน · ตัดสินที่' +
    criterion +
    ' ' +
    ranks[first.five[k] % 13] +
    ' ชนะ ' +
    ranks[second.five[k] % 13]
  );
}

export { ranks, suits, hands, calculate, score, examples, guideExamples, best, why };
