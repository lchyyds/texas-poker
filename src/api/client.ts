// 前端 API 与 WebSocket 封装（自动适配 /poker/ 子路径）
const API_BASE = `${import.meta.env.BASE_URL}api`
const TOKEN_KEY = 'poker-auth-token-v1'

export interface UserInfo {
  id: number
  username: string
  displayName: string
  role: 'player' | 'admin'
  chips: number
  handsPlayed: number
  netChips: number
  banned?: boolean
}

export function getToken(): string {
  try { return localStorage.getItem(TOKEN_KEY) || '' } catch { return '' }
}
export function setToken(token: string) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {}
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken()
  const headers: Record<string, string> = {}
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${API_BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || `请求失败 (${res.status})`)
  return data as T
}

export function wsUrl(roomCode: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const base = import.meta.env.BASE_URL.replace(/\/$/, '')
  return `${proto}//${window.location.host}${base}/ws?room=${encodeURIComponent(roomCode)}&token=${encodeURIComponent(getToken())}`
}
