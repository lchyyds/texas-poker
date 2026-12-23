// 轻量 Web Audio 音效（零外部音频文件，兼容 iOS Safari）
// 吸取麻将教训：必须在用户首次点击/触摸时解锁 AudioContext，且在首页和牌桌内都能随时静音
let ctx: AudioContext | null = null
let unlocked = false

function ensureCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx = new AC()
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}

export function unlockAudio() {
  if (unlocked) return
  const c = ensureCtx()
  if (!c) return
  try {
    const buf = c.createBuffer(1, 1, 22050)
    const src = c.createBufferSource()
    src.buffer = buf
    src.connect(c.destination)
    src.start(0)
    unlocked = true
  } catch {
    // 忽略
  }
}

export type SfxKind = 'deal' | 'check' | 'chip' | 'fold' | 'win' | 'correct' | 'wrong' | 'click'

export function playSfx(kind: SfxKind, enabled: boolean) {
  if (!enabled) return
  const c = ensureCtx()
  if (!c) return
  const now = c.currentTime
  const tone = (freq: number, dur: number, vol: number, type: OscillatorType = 'sine', endFreq?: number, delay = 0) => {
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq, now + delay)
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, now + delay + dur)
    g.gain.setValueAtTime(0.0001, now + delay)
    g.gain.linearRampToValueAtTime(vol, now + delay + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur)
    o.connect(g).connect(c.destination)
    o.start(now + delay)
    o.stop(now + delay + dur + 0.02)
  }
  const noiseBurst = (dur: number, vol: number, filterFreq: number, delay = 0) => {
    const len = Math.max(1, Math.floor(c.sampleRate * dur))
    const buf = c.createBuffer(1, len, c.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35))
    const src = c.createBufferSource()
    src.buffer = buf
    const f = c.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.setValueAtTime(filterFreq, now + delay)
    f.Q.setValueAtTime(1.4, now + delay)
    const g = c.createGain()
    g.gain.setValueAtTime(vol, now + delay)
    g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur)
    src.connect(f).connect(g).connect(c.destination)
    src.start(now + delay)
  }

  switch (kind) {
    case 'deal':
      noiseBurst(0.045, 0.14, 1800)
      break
    case 'fold':
      noiseBurst(0.09, 0.11, 900)
      break
    case 'check':
      tone(190, 0.06, 0.14, 'triangle', 110)
      tone(190, 0.06, 0.1, 'triangle', 110, 0.09)
      break
    case 'chip':
      tone(2200, 0.04, 0.05, 'triangle', 1600)
      tone(2900, 0.05, 0.04, 'sine', 2400, 0.025)
      break
    case 'win':
      tone(523.25, 0.14, 0.08, 'triangle', undefined, 0)
      tone(659.25, 0.14, 0.08, 'triangle', undefined, 0.09)
      tone(783.99, 0.28, 0.09, 'triangle', undefined, 0.18)
      break
    case 'correct':
      tone(587.33, 0.1, 0.07, 'sine', undefined, 0)
      tone(880, 0.18, 0.08, 'sine', undefined, 0.07)
      break
    case 'wrong':
      tone(260, 0.13, 0.08, 'sawtooth', 210, 0)
      tone(190, 0.18, 0.07, 'sawtooth', 150, 0.1)
      break
    case 'click':
      tone(900, 0.025, 0.035, 'sine', 600)
      break
  }
}
