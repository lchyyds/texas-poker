// 牌的编码：0..51，card = rank * 4 + suit
// rank: 0=2, 1=3, ... 8=T, 9=J, 10=Q, 11=K, 12=A
// suit: 0=♠ 1=♥ 2=♦ 3=♣
export type Card = number

export const RANK_CHARS = '23456789TJQKA'
export const SUIT_CHARS = 'shdc'
export const SUIT_SYMBOLS = ['♠', '♥', '♦', '♣']
export const SUIT_NAMES = ['黑桃', '红桃', '方块', '梅花']
export const RANK_NAMES = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']

export const rankOf = (c: Card) => c >> 2
export const suitOf = (c: Card) => c & 3
export const makeCard = (rank: number, suit: number): Card => rank * 4 + suit

export function cardToStr(c: Card): string {
  return RANK_CHARS[rankOf(c)] + SUIT_CHARS[suitOf(c)]
}

export function cardFromStr(s: string): Card {
  const r = RANK_CHARS.indexOf(s[0].toUpperCase())
  const su = SUIT_CHARS.indexOf(s[1].toLowerCase())
  if (r < 0 || su < 0) throw new Error('无效的牌: ' + s)
  return makeCard(r, su)
}

/** "As Kd" -> [card, card] */
export function cardsFromStr(s: string): Card[] {
  return s.trim().split(/\s+/).filter(Boolean).map(cardFromStr)
}

export function cardsToStr(cs: Card[]): string {
  return cs.map(cardToStr).join(' ')
}

/** 显示用：A♠ */
export function cardLabel(c: Card): string {
  return RANK_NAMES[rankOf(c)] + SUIT_SYMBOLS[suitOf(c)]
}

export function newDeck(): Card[] {
  return Array.from({ length: 52 }, (_, i) => i)
}

/** 加密级随机整数 [0, n)，拒绝采样保证无偏 */
const buf = new Uint32Array(1)
export function randInt(n: number): number {
  const limit = Math.floor(0x100000000 / n) * n
  for (;;) {
    crypto.getRandomValues(buf)
    if (buf[0] < limit) return buf[0] % n
  }
}

/** Fisher-Yates 洗牌（原地） */
export function shuffle<T>(arr: T[], rnd: (n: number) => number = randInt): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rnd(i + 1)
    const t = arr[i]
    arr[i] = arr[j]
    arr[j] = t
  }
  return arr
}

/** 简单快速的可复现伪随机（用于大量模拟，非发牌） */
export function xorshift(seed = 0x9e3779b9) {
  let s = seed >>> 0 || 1
  return (n: number) => {
    s ^= s << 13
    s >>>= 0
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s % n
  }
}

// ───────── 169 种起手牌 ─────────
// 13×13 矩阵：行 i、列 j，i/j = 12 - rank（A 在左上）
// i === j 对子；i < j 同花（右上）；i > j 不同花（左下）
export const HAND_CLASS_COUNT = 169

export function classIndexOf(c1: Card, c2: Card): number {
  const r1 = rankOf(c1), r2 = rankOf(c2)
  const hi = Math.max(r1, r2), lo = Math.min(r1, r2)
  const i = 12 - hi, j = 12 - lo
  if (hi === lo) return i * 13 + i
  return suitOf(c1) === suitOf(c2) ? i * 13 + j : j * 13 + i
}

export function classLabel(idx: number): string {
  const i = Math.floor(idx / 13), j = idx % 13
  const a = RANK_CHARS[12 - i], b = RANK_CHARS[12 - j]
  if (i === j) return a + a
  return i < j ? a + b + 's' : b + a + 'o'
}

export function classFromLabel(label: string): number {
  const a = 12 - RANK_CHARS.indexOf(label[0]), b = 12 - RANK_CHARS.indexOf(label[1])
  if (a === b) return a * 13 + a
  const hi = Math.min(a, b), lo = Math.max(a, b)
  return label[2] === 's' ? hi * 13 + lo : lo * 13 + hi
}

export function classKind(idx: number): 'pair' | 'suited' | 'offsuit' {
  const i = Math.floor(idx / 13), j = idx % 13
  return i === j ? 'pair' : i < j ? 'suited' : 'offsuit'
}

export function classComboCount(idx: number): number {
  const k = classKind(idx)
  return k === 'pair' ? 6 : k === 'suited' ? 4 : 12
}

/** 某一类起手牌的所有具体组合 */
export function classCombos(idx: number): [Card, Card][] {
  const i = Math.floor(idx / 13), j = idx % 13
  const out: [Card, Card][] = []
  if (i === j) {
    const r = 12 - i
    for (let s1 = 0; s1 < 4; s1++) for (let s2 = s1 + 1; s2 < 4; s2++) out.push([makeCard(r, s1), makeCard(r, s2)])
  } else if (i < j) {
    const hi = 12 - i, lo = 12 - j
    for (let s = 0; s < 4; s++) out.push([makeCard(hi, s), makeCard(lo, s)])
  } else {
    const hi = 12 - j, lo = 12 - i
    for (let s1 = 0; s1 < 4; s1++) for (let s2 = 0; s2 < 4; s2++) if (s1 !== s2) out.push([makeCard(hi, s1), makeCard(lo, s2)])
  }
  return out
}

/** 1326 种具体手牌组合 */
export function allCombos(): [Card, Card][] {
  const out: [Card, Card][] = []
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) out.push([a, b])
  return out
}
