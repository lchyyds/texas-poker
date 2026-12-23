// IndexedDB 本地数据库（D6 手牌历史 + 训练记录 + 错题本）
// 借鉴大型数据库索引思路：按日期/位置/盈亏/标签建立复合与单列索引，查询秒出不遍历全表
import Dexie, { type Table } from 'dexie'
import type { ActionRecord, HandResult, Street } from '../engine/game'
import type { Card } from '../engine/cards'
import type { Style } from '../bots/bot'

export interface HandHistoryRow {
  id?: number
  ts: number
  date: string // YYYY-MM-DD（索引）
  playersCount: number
  button: number
  sb: number
  bb: number
  heroSeat: number
  heroPos: string // 索引
  heroHole: Card[]
  heroNet: number // 索引
  heroNetBB: number
  board: Card[]
  streetReached: Street
  players: { id: number; name: string; style?: Style; hole: Card[]; startStack: number }[]
  actions: ActionRecord[]
  botReasons: Record<number, string> // action index -> reason
  result: HandResult
  tags: string[] // 多值索引
  note: string
  flagged?: boolean // 是否存在可疑决策
}

export type DrillType = 'preflop' | 'threebet' | 'odds' | 'outs' | 'rank'

export interface DrillAttemptRow {
  id?: number
  ts: number
  date: string
  drill: DrillType
  correct: boolean
  elapsedMs: number
  promptKey: string
  questionText: string
  userAnswer: string
  rightAnswer: string
  explain: string
  reviewed?: boolean
}

export interface WrongItemRow {
  key: string // drill + ':' + promptKey
  drill: DrillType
  ts: number
  questionText: string
  userAnswer: string
  rightAnswer: string
  explain: string
  missCount: number
}

class PokerDB extends Dexie {
  hands!: Table<HandHistoryRow, number>
  drills!: Table<DrillAttemptRow, number>
  wrongs!: Table<WrongItemRow, string>

  constructor() {
    super('texas-poker-trainer-v1')
    this.version(1).stores({
      hands: '++id, ts, date, heroPos, heroNet, *tags, flagged',
      drills: '++id, ts, date, drill, correct, [drill+date]',
      wrongs: 'key, drill, ts, missCount',
    })
  }
}

export const db = new PokerDB()

export function todayStr(ts = Date.now()): string {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export async function exportAllData(): Promise<string> {
  const [hands, drills, wrongs] = await Promise.all([
    db.hands.toArray(),
    db.drills.toArray(),
    db.wrongs.toArray(),
  ])
  const settings = localStorage.getItem('poker-settings-v1')
  return JSON.stringify(
    { version: 1, exportedAt: new Date().toISOString(), settings: settings ? JSON.parse(settings) : null, hands, drills, wrongs },
    null,
    2,
  )
}

export async function importAllData(jsonText: string): Promise<{ hands: number; drills: number; wrongs: number }> {
  const data = JSON.parse(jsonText)
  if (!data || typeof data !== 'object') throw new Error('备份文件格式不正确')
  const hands = Array.isArray(data.hands) ? data.hands : []
  const drills = Array.isArray(data.drills) ? data.drills : []
  const wrongs = Array.isArray(data.wrongs) ? data.wrongs : []
  await db.transaction('rw', db.hands, db.drills, db.wrongs, async () => {
    await db.hands.clear()
    await db.drills.clear()
    await db.wrongs.clear()
    if (hands.length) await db.hands.bulkAdd(hands.map((h: HandHistoryRow) => ({ ...h, id: undefined })))
    if (drills.length) await db.drills.bulkAdd(drills.map((d: DrillAttemptRow) => ({ ...d, id: undefined })))
    if (wrongs.length) await db.wrongs.bulkPut(wrongs)
  })
  if (data.settings) localStorage.setItem('poker-settings-v1', JSON.stringify(data.settings))
  return { hands: hands.length, drills: drills.length, wrongs: wrongs.length }
}
