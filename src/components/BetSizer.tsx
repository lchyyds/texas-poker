// 高颜值下注尺度选择器：同时显示比例 + 实际筹码数，带 -/+ 微调与可直接输入的数字框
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

  return (
    <div className="space-y-2.5">
      {/* 快捷比例胶囊（清晰显示对应筹码金额，当前选中高亮金边） */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
        {presets.map((p) => {
          const active = value === p.val
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => onChange(p.val)}
              className={`h-10 sm:h-9 rounded-lg flex flex-col sm:flex-row items-center justify-center sm:gap-1.5 leading-none transition cursor-pointer ${
                p.danger
                  ? active
                    ? 'bg-rose-500/35 text-rose-100 ring-1 ring-rose-300/70'
                    : 'bg-rose-950/55 hover:bg-rose-900/60 text-rose-200 ring-1 ring-rose-400/20'
                  : active
                    ? 'bg-[var(--gold)]/22 text-[#f7e4bc] ring-1 ring-[var(--gold)]'
                    : 'bg-white/[0.06] hover:bg-white/[0.11] text-stone-200 ring-1 ring-white/[0.08]'
              }`}
            >
              <span className="text-[11px] font-medium">{p.label}</span>
              <span className="text-[10px] tabular-nums opacity-75">{p.val}</span>
            </button>
          )
        })}
      </div>

      {/* 滑块 + 微调 + 数字直输 */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChange(clamp(value - step))}
          className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-stone-200 text-base leading-none flex items-center justify-center cursor-pointer shrink-0"
          aria-label="减少下注额"
        >
          −
        </button>
        <input
          type="range"
          className="poker-slider flex-1"
          min={minTo}
          max={maxTo}
          step={step}
          value={value}
          onChange={(e) => onChange(clamp(Number(e.target.value)))}
        />
        <button
          type="button"
          onClick={() => onChange(clamp(value + step))}
          className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-stone-200 text-base leading-none flex items-center justify-center cursor-pointer shrink-0"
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
            if (Number.isFinite(n)) onChange(clamp(n))
          }}
          className="w-18 h-8 px-2 rounded-lg bg-black/45 ring-1 ring-[var(--gold)]/45 text-center text-sm font-semibold tabular-nums text-[#f7e4bc] outline-none focus:ring-[var(--gold)] shrink-0"
          aria-label="下注金额"
        />
      </div>
    </div>
  )
}
