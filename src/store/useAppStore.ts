import { create } from 'zustand'
import type { Difficulty, Style, StyleParams } from '../bots/bot'
import { api, getToken, setToken, type UserInfo } from '../api/client'

export type Space = 'player' | 'admin'
export type PlayerPage = 'lobby' | 'play' | 'friends' | 'train' | 'tools' | 'guide'
export type AdminPage = 'overview' | 'users' | 'rooms' | 'hands' | 'bots' | 'database' | 'settings'
export type TrainSub = 'menu' | 'preflop' | 'odds' | 'outs' | 'rank'
export type ToolSub = 'equity' | 'matrix'

export interface Settings {
  fourColor: boolean
  sound: boolean
  showAdvisor: boolean
  revealAllAtEnd: boolean
  drillHints: boolean
  animSpeed: 'fast' | 'normal' | 'slow'
  defaultSeats: 2 | 3 | 4 | 5 | 6 | 9
  defaultDifficulty: Difficulty
  defaultStackBB: number
  bbAmount: number
}

export type BotOverrides = Partial<Record<Style, Partial<StyleParams>>>

const KEY = 'poker-settings-v2'
const BOT_KEY = 'poker-bot-overrides-v1'

const DEFAULT_SETTINGS: Settings = {
  fourColor: false, // 正常扑克牌颜色：红桃红、方块红、黑桃黑、梅花黑
  sound: true,
  showAdvisor: true,
  revealAllAtEnd: true,
  drillHints: true,
  animSpeed: 'normal',
  defaultSeats: 6,
  defaultDifficulty: 'normal',
  defaultStackBB: 100,
  bbAmount: 2,
}

function loadJson<T>(k: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(k)
    if (!raw) return fallback
    return typeof fallback === 'object' && fallback !== null
      ? { ...fallback, ...JSON.parse(raw) }
      : JSON.parse(raw)
  } catch {
    return fallback
  }
}

interface AppStore {
  user: UserInfo | null
  authChecked: boolean
  space: Space
  playerPage: PlayerPage
  adminPage: AdminPage
  trainSub: TrainSub
  toolSub: ToolSub
  settings: Settings
  botOverrides: BotOverrides
  checkAuth: () => Promise<void>
  setAuth: (token: string, user: UserInfo) => void
  logout: () => Promise<void>
  setSpace: (sp: Space) => void
  setPlayerPage: (p: PlayerPage) => void
  setAdminPage: (p: AdminPage) => void
  setTrainSub: (t: TrainSub) => void
  setToolSub: (t: ToolSub) => void
  updateSettings: (patch: Partial<Settings>) => void
  toggleSound: () => void
  resetSettings: () => void
  updateBotOverride: (style: Style, patch: Partial<StyleParams>) => void
  resetBotOverride: (style?: Style) => void
}

export const useAppStore = create<AppStore>((set) => ({
  user: null,
  authChecked: false,
  space: 'player',
  playerPage: 'lobby',
  adminPage: 'overview',
  trainSub: 'menu',
  toolSub: 'equity',
  settings: loadJson<Settings>(KEY, DEFAULT_SETTINGS),
  botOverrides: loadJson<BotOverrides>(BOT_KEY, {}),
  checkAuth: async () => {
    const token = getToken()
    if (!token) {
      set({ user: null, authChecked: true })
      return
    }
    try {
      const res = await api<{ user: UserInfo }>('/auth/me')
      set({ user: res.user, authChecked: true })
    } catch {
      setToken('')
      set({ user: null, authChecked: true })
    }
  },
  setAuth: (token, user) => {
    setToken(token)
    set({ user, authChecked: true, space: 'player', playerPage: 'lobby' })
  },
  logout: async () => {
    try { await api('/auth/logout', { method: 'POST' }) } catch {}
    setToken('')
    set({ user: null, space: 'player', playerPage: 'lobby' })
  },
  setSpace: (space) => set((s) => (space === 'admin' && s.user?.role !== 'admin' ? s : { space })),
  setPlayerPage: (playerPage) => set({ space: 'player', playerPage }),
  setAdminPage: (adminPage) => set((s) => (s.user?.role !== 'admin' ? s : { space: 'admin', adminPage })),
  setTrainSub: (trainSub) => set({ trainSub }),
  setToolSub: (toolSub) => set({ toolSub }),
  updateSettings: (patch) =>
    set((s) => {
      const next = { ...s.settings, ...patch }
      try { localStorage.setItem(KEY, JSON.stringify(next)) } catch {}
      return { settings: next }
    }),
  toggleSound: () =>
    set((s) => {
      const next = { ...s.settings, sound: !s.settings.sound }
      try { localStorage.setItem(KEY, JSON.stringify(next)) } catch {}
      return { settings: next }
    }),
  resetSettings: () => {
    try { localStorage.setItem(KEY, JSON.stringify(DEFAULT_SETTINGS)) } catch {}
    set({ settings: DEFAULT_SETTINGS })
  },
  updateBotOverride: (style, patch) =>
    set((s) => {
      const next: BotOverrides = {
        ...s.botOverrides,
        [style]: { ...(s.botOverrides[style] ?? {}), ...patch },
      }
      try { localStorage.setItem(BOT_KEY, JSON.stringify(next)) } catch {}
      return { botOverrides: next }
    }),
  resetBotOverride: (style) =>
    set((s) => {
      let next: BotOverrides
      if (!style) next = {}
      else {
        next = { ...s.botOverrides }
        delete next[style]
      }
      try { localStorage.setItem(BOT_KEY, JSON.stringify(next)) } catch {}
      return { botOverrides: next }
    }),
}))
