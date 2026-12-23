import { create } from 'zustand'
import type { Difficulty, Style, StyleParams } from '../bots/bot'

export type Space = 'player' | 'admin'
export type PlayerPage = 'lobby' | 'play' | 'train' | 'tools'
export type AdminPage = 'overview' | 'hands' | 'bots' | 'database' | 'settings'
export type TrainSub = 'menu' | 'preflop' | 'odds' | 'outs' | 'rank'
export type ToolSub = 'equity' | 'matrix'

export interface Settings {
  fourColor: boolean
  sound: boolean
  showAdvisor: boolean
  animSpeed: 'fast' | 'normal' | 'slow'
  defaultSeats: 2 | 6
  defaultDifficulty: Difficulty
  defaultStackBB: number
  bbAmount: number
}

export type BotOverrides = Partial<Record<Style, Partial<StyleParams>>>

const KEY = 'poker-settings-v1'
const BOT_KEY = 'poker-bot-overrides-v1'

const DEFAULT_SETTINGS: Settings = {
  fourColor: true,
  sound: true,
  showAdvisor: true,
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
  space: Space
  playerPage: PlayerPage
  adminPage: AdminPage
  trainSub: TrainSub
  toolSub: ToolSub
  settings: Settings
  botOverrides: BotOverrides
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
  space: 'player',
  playerPage: 'lobby',
  adminPage: 'overview',
  trainSub: 'menu',
  toolSub: 'equity',
  settings: loadJson<Settings>(KEY, DEFAULT_SETTINGS),
  botOverrides: loadJson<BotOverrides>(BOT_KEY, {}),
  setSpace: (space) => set({ space }),
  setPlayerPage: (playerPage) => set({ space: 'player', playerPage }),
  setAdminPage: (adminPage) => set({ space: 'admin', adminPage }),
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
