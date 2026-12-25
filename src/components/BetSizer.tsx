import { useState } from 'react'

export function BetSizer({
  value,
  onChange,
  minTo,
  maxTo,
  currentBet,
  pot,
  toCall,
  step = 1,
}: {
  value: number
  onChange: (v: number) => void
  minTo: number
  maxTo: number
  currentBet: number
  pot: number
  toCall: number
  step?: number
}) {
  const [picked, setPicked] = useState<string>()
  const clamp = (n: number) => Math.max(minTo, Math.min(maxTo, Math.round(n)))
  const basePot = pot + toCall
  const presets = [
    { label: '1/4池', val: clamp(currentBet + basePot * 0.25) },
    { label: '1/3池', val: clamp(currentBet + basePot * 0.33) },
    { label: '1/2池', val: clamp(currentBet + basePot * 0.5) },
    { label: '2/3池', val: clamp(currentBet + basePot * 0.67) },
    { label: '满池', val: clamp(currentBet + basePot) },
    { label: '全下', val: maxTo, danger: true },
  ]
  // 多个比例四舍五入到同一金额时，不重复高亮。
  const matches = presets.filter((item) => item.val === value)
  const selected = matches.find((item) => item.label === picked) ?? matches.find((item) => item.danger) ?? matches[0]

  const manualChange = (next: number) => {
    setPicked(undefined)
    onChange(clamp(next))
  }

  return (
    <div className="bet-sizer">
      <div className="bet-presets grid grid-cols-3 sm:grid-cols-6 gap-2 sm:gap-1.5">
        {presets.map((p) => {
          const active = p === selected
          return (
            <button
              key={p.label}
              type="button"
              aria-pressed={active}
              onClick={() => { setPicked(p.label); onChange(p.val) }}
              className={`bet-preset-btn h-[42px] sm:h-10 rounded-lg flex flex-col items-center justify-center gap-0.5 leading-none transition active:scale-[0.97] cursor-pointer ${
                p.danger
                  ? active
                    ? 'bg-rose-500/35 text-rose-100 ring-1 ring-rose-300/70'
                    : 'bg-rose-950/55 hover:bg-rose-900/60 active:bg-rose-900/75 text-rose-200 ring-1 ring-rose-400/20'
                  : active
                    ? 'bg-[var(--gold)]/22 text-[#f7e4bc] ring-1 ring-[var(--gold)]'
                    : 'bg-white/[0.06] hover:bg-white/[0.11] active:bg-white/[0.15] text-stone-200 ring-1 ring-white/[0.08]'
              }`}
            >
              <span className="text-xs font-medium">{p.label}</span>
              <span className="text-[11px] tabular-nums opacity-80">{p.val}</span>
            </button>
          )
        })}
      </div>

      {/* 滑块 + 微调 + 数字直输 */}
      <div className="bet-slider-row flex items-center gap-2.5 sm:gap-2 min-w-0">
        <button
          type="button"
          onClick={() => manualChange(value - step)}
          className="w-10 h-10 sm:w-8 sm:h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] active:bg-white/[0.22] active:scale-95 text-stone-100 text-lg sm:text-base leading-none flex items-center justify-center cursor-pointer shrink-0 transition"
          aria-label="减少下注额"
        >
          −
        </button>
        <input
          type="range"
          className="poker-slider flex-1 min-w-0"
          aria-label="调整下注金额"
          min={minTo}
          max={maxTo}
          step={step}
          value={value}
          onChange={(e) => manualChange(Number(e.target.value))}
        />
        <button
          type="button"
          onClick={() => manualChange(value + step)}
          className="w-10 h-10 sm:w-8 sm:h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] active:bg-white/[0.22] active:scale-95 text-stone-100 text-lg sm:text-base leading-none flex items-center justify-center cursor-pointer shrink-0 transition"
          aria-label="增加下注额"
        >
          +
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={minTo}
          max={maxTo}
          value={value}
          onChange={(e) => {
            const n = Number(e.target.value)
            if (Number.isFinite(n)) manualChange(n)
          }}
          className="w-20 sm:w-18 h-10 sm:h-8 px-2 rounded-lg bg-black/45 ring-1 ring-[var(--gold)]/45 text-center text-base sm:text-sm font-semibold tabular-nums text-[#f7e4bc] outline-none focus:ring-[var(--gold)] shrink-0"
          aria-label="下注金额"
        />
      </div>
    </div>
  )
}
