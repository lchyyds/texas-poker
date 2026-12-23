// 牌点"计数向量"的完美哈希（索引）
// 把 k 张牌按点数统计成 13 个计数 q[0..12]（每个 0~4，总和 k），
// 再把所有可能的计数向量按字典序编号为 0..N-1。
// k=5: 6175 种，k=6: 18395 种，k=7: 49205 种。
// 这样"任意 7 张牌（非同花）有多强"就变成一次数组查表。

/** CNT[n][k] = 长度为 n、每项 0~4、总和为 k 的向量个数 */
export const CNT: number[][] = (() => {
  const t: number[][] = []
  for (let n = 0; n <= 13; n++) {
    t.push(new Array(8).fill(0))
    for (let k = 0; k <= 7; k++) {
      if (n === 0) t[n][k] = k === 0 ? 1 : 0
      else for (let v = 0; v <= Math.min(4, k); v++) t[n][k] += t[n - 1][k - v]
    }
  }
  return t
})()

/** OFF[(i*5+q)*8+k]：第 i 个点数取值为 q、剩余总数为 k 时的累计偏移 */
export const OFF: Int32Array = (() => {
  const t = new Int32Array(13 * 5 * 8)
  for (let i = 0; i < 13; i++)
    for (let q = 0; q <= 4; q++)
      for (let k = 0; k <= 7; k++) {
        let s = 0
        for (let v = 0; v < q; v++) if (k - v >= 0) s += CNT[12 - i][k - v]
        t[(i * 5 + q) * 8 + k] = s
      }
  return t
})()

export function quinaryIndex(q: ArrayLike<number>, k: number): number {
  let idx = 0
  for (let i = 0; i < 13 && k > 0; i++) {
    const v = q[i]
    if (v) {
      idx += OFF[(i * 5 + v) * 8 + k]
      k -= v
    }
  }
  return idx
}

/** 枚举所有总和为 k 的计数向量（按索引顺序） */
export function* allQuinary(k: number): Generator<number[]> {
  const q = new Array(13).fill(0)
  function* rec(i: number, left: number): Generator<number[]> {
    if (i === 13) {
      if (left === 0) yield q.slice()
      return
    }
    for (let v = 0; v <= Math.min(4, left); v++) {
      // 剩余位置必须能装下
      if (left - v > (12 - i) * 4) continue
      q[i] = v
      yield* rec(i + 1, left - v)
    }
    q[i] = 0
  }
  yield* rec(0, k)
}
