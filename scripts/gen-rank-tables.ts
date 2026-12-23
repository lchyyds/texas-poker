// 离线建库脚本 D1：牌型排名表
// 运行：npx tsx scripts/gen-rank-tables.ts
// 产出 src/data/rankTables.ts（base64 编码的 Uint16 数组）
import { writeFileSync } from 'node:fs'
import { rawKey5, categoryOfRawKey } from '../src/engine/evalSlow'
import { allQuinary, quinaryIndex, CNT } from '../src/engine/quinary'

const t0 = Date.now()

// 1) 收集所有 5 张牌的"强度键"，排序去重 → 7462 个强度等级
const keys = new Set<number>()
const ranksOf = (q: number[]) => {
  const r: number[] = []
  q.forEach((v, i) => { for (let k = 0; k < v; k++) r.push(i) })
  return r
}
for (const q of allQuinary(5)) keys.add(rawKey5(ranksOf(q), false))
const flushMasks: number[] = []
for (let m = 0; m < 8192; m++) {
  let c = 0
  for (let b = 0; b < 13; b++) if (m & (1 << b)) c++
  if (c === 5) { flushMasks.push(m); const r: number[] = []; for (let b = 0; b < 13; b++) if (m & (1 << b)) r.push(b); keys.add(rawKey5(r, true)) }
}
const sorted = [...keys].sort((a, b) => a - b)
if (sorted.length !== 7462) throw new Error('强度等级数量应为 7462，实际 ' + sorted.length)
const strengthOf = new Map<number, number>()
sorted.forEach((k, i) => strengthOf.set(k, i + 1))
const catCounts = new Array(9).fill(0)
for (const k of sorted) catCounts[categoryOfRawKey(k)]++
console.log('7462 个强度等级，各牌型数量：', catCounts.join(','))

// 2) 同花表：13 位点数掩码 → 最强同花/同花顺强度（掩码至少 5 位）
const FLUSH = new Uint16Array(8192)
for (let m = 0; m < 8192; m++) {
  const bits: number[] = []
  for (let b = 0; b < 13; b++) if (m & (1 << b)) bits.push(b)
  if (bits.length < 5) continue
  let best = 0
  const n = bits.length
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
    const s = strengthOf.get(rawKey5([bits[a], bits[b], bits[c], bits[d], bits[e]], true))!
    if (s > best) best = s
  }
  FLUSH[m] = best
}

// 3) 非同花表：k 张牌的点数计数向量 → 最强 5 张的强度
const T5 = new Uint16Array(CNT[13][5])
for (const q of allQuinary(5)) T5[quinaryIndex(q, 5)] = strengthOf.get(rawKey5(ranksOf(q), false))!

function bestSub(q: number[]): number {
  // 枚举所有 5 张子集（计数向量形式）
  let best = 0
  const sub = new Array(13).fill(0)
  const rec = (i: number, left: number) => {
    if (left === 0) { const s = T5[quinaryIndex(sub, 5)]; if (s > best) best = s; return }
    if (i === 13) return
    for (let v = Math.min(q[i], left); v >= 0; v--) { sub[i] = v; rec(i + 1, left - v) }
    sub[i] = 0
  }
  rec(0, 5)
  return best
}
const T6 = new Uint16Array(CNT[13][6])
for (const q of allQuinary(6)) T6[quinaryIndex(q, 6)] = bestSub(q)
const T7 = new Uint16Array(CNT[13][7])
for (const q of allQuinary(7)) T7[quinaryIndex(q, 7)] = bestSub(q)

const b64 = (a: Uint16Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64')
const out = `// 自动生成，请勿手改。生成脚本：scripts/gen-rank-tables.ts
// D1 牌型排名数据库：7462 个强度等级（1 = 最弱的 7-5-4-3-2，7462 = 皇家同花顺）
// 各牌型等级数量：${catCounts.join(',')}
export const CATEGORY_COUNTS = [${catCounts.join(', ')}]
export const FLUSH_B64 = '${b64(FLUSH)}'
export const T5_B64 = '${b64(T5)}'
export const T6_B64 = '${b64(T6)}'
export const T7_B64 = '${b64(T7)}'
`
writeFileSync(new URL('../src/data/rankTables.ts', import.meta.url), out)
console.log(`完成：FLUSH ${FLUSH.length}，T5 ${T5.length}，T6 ${T6.length}，T7 ${T7.length}，耗时 ${Date.now() - t0}ms`)
