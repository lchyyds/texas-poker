// 云端数据同步层：登录时自动上传本机旧记录并拉取服务器 SQLite 最新数据
// 让同一账号（如 admin）在手机、电脑、任何浏览器上都能看到完全一致的牌局、复盘笔记、特训、错题、设置与对手参数
import { api } from '../api/client'
import { db, type DrillAttemptRow, type HandHistoryRow, type WrongItemRow } from './db'
import type { BotOverrides, Settings } from '../store/useAppStore'

export async function pullCloudToLocal(opts: {
  onPrefs?: (settings: Partial<Settings> | null, botOverrides: BotOverrides | null) => void
}): Promise<{ hands: number; drills: number; wrongs: number }> {
  // 1) 若本机 IndexedDB 有旧数据，先幂等上传到云端（服务器用 UNIQUE(user_id, ts) 去重）
  const [localHands, localDrills, localWrongs] = await Promise.all([
    db.hands.toArray(),
    db.drills.toArray(),
    db.wrongs.toArray(),
  ])
  if (localHands.length || localDrills.length || localWrongs.length) {
    await api('/sync/bulk', {
      method: 'POST',
      body: { hands: localHands, drills: localDrills, wrongs: localWrongs },
    }).catch(() => {})
  }

  // 2) 拉取云端权威全量数据并刷新本地缓存
  const cloud = await api<{
    hands: HandHistoryRow[]
    drills: DrillAttemptRow[]
    wrongs: WrongItemRow[]
    settings: Partial<Settings> | null
    botOverrides: BotOverrides | null
  }>('/sync/all')

  await db.transaction('rw', db.hands, db.drills, db.wrongs, async () => {
    await db.hands.clear()
    await db.drills.clear()
    await db.wrongs.clear()
    if (cloud.hands.length) await db.hands.bulkPut(cloud.hands)
    if (cloud.drills.length) await db.drills.bulkPut(cloud.drills)
    if (cloud.wrongs.length) await db.wrongs.bulkPut(cloud.wrongs)
  })

  opts.onPrefs?.(cloud.settings, cloud.botOverrides)
  return { hands: cloud.hands.length, drills: cloud.drills.length, wrongs: cloud.wrongs.length }
}

export async function saveHandSynced(row: HandHistoryRow): Promise<number | undefined> {
  // 先存云端拿到权威 id，失败则退回本地缓存
  try {
    const res = await api<{ id?: number }>('/sync/hands', { method: 'POST', body: row })
    const saved = res.id ? { ...row, id: res.id } : row
    await db.hands.put(saved)
    return res.id
  } catch {
    return db.hands.add(row)
  }
}

export async function updateHandSynced(id: number, patch: { tags?: string[]; note?: string }) {
  await db.hands.update(id, patch)
  api(`/sync/hands/${id}`, { method: 'PATCH', body: patch }).catch(() => {})
}

export async function saveDrillSynced(row: DrillAttemptRow) {
  await db.drills.add(row)
  api('/sync/drills', { method: 'POST', body: row }).catch(() => {})
}

export async function putWrongSynced(row: WrongItemRow) {
  await db.wrongs.put(row)
  api('/sync/wrongs', { method: 'PUT', body: row }).catch(() => {})
}

export async function deleteWrongSynced(key: string) {
  await db.wrongs.delete(key).catch(() => {})
  api(`/sync/wrongs/${encodeURIComponent(key)}`, { method: 'DELETE' }).catch(() => {})
}

export async function clearWrongsSynced() {
  await db.wrongs.clear()
  api('/sync/wrongs', { method: 'DELETE' }).catch(() => {})
}

export async function clearAllCloudSynced() {
  await Promise.all([db.hands.clear(), db.drills.clear(), db.wrongs.clear()])
  api('/sync/all', { method: 'DELETE' }).catch(() => {})
}
