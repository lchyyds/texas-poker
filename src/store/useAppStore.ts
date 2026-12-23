import { create } from 'zustand'
import type { Difficulty } from '../bots/bot'

export type Page = 'home' | 'play' | 'train' | 'tools' | 'review' | 'stats' | 'settings'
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

const KEY = 'poker-settings-v1'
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

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_SETTINGS
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    return DEFAULT_SETTINGS
  }
}

interface AppStore {
  page: Page
  trainSub: TrainSub
  toolSub: ToolSub
  settings: Settings
  setPage: (p: Page) => void
  setTrainSub: (t: TrainSub) => void
  setToolSub: (t: ToolSub) => void
  updateSettings: (patch: Partial<Settings>) => void
  toggleSound: () => void
  resetSettings: () => void
}

export const useAppStore = create<AppStore>((set) => ({
  page: 'home',
  trainSub: 'menu',
  toolSub: 'equity',
  settings: loadSettings(),
  setPage: (page) => set({ page }),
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
}))
