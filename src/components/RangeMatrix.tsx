import { classLabel } from '../engine/cards'

export function RangeMatrix({
  highlightIdx,
  activeSet,
  secondarySet,
  heatValues,
  onSelect,
  compact = false,
}: {
  highlightIdx?: number
  activeSet?: Set<number> // 主色（如开池/3bet）
  secondarySet?: Set<number> // 辅色（如跟注）
  heatValues?: number[] // 0..1 胜率热力
  onSelect?: (idx: number) => void
  compact?: boolean
}) {
  const heatColor = (v: number) => {
    // 0.3 -> 深青，0.5 -> 橄榄，0.85 -> 暖金
    const t = Math.max(0, Math.min(1, (v - 0.3) / 0.55))
    const hue = 185 - t * 145
    const sat = 35 + t * 35
    const light = 22 + t * 24
    return `hsl(${hue} ${sat}% ${light}%)`
  }

  return (
    <div
      className={`grid grid-cols-13 gap-[2px] select-none ${compact ? 'max-w-[340px]' : 'max-w-[560px]'} w-full mx-auto`}
      style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}
    >
      {Array.from({ length: 169 }, (_, idx) => {
        const label = classLabel(idx)
        const isHi = idx === highlightIdx
        const inA = activeSet?.has(idx)
        const inB = secondarySet?.has(idx)
        const hv = heatValues?.[idx]
        const i = Math.floor(idx / 13), j = idx % 13
        let bg = i === j ? 'bg-white/[0.10]' : i < j ? 'bg-white/[0.06]' : 'bg-white/[0.03]'
        let txt = 'text-stone-400'
        let style: React.CSSProperties | undefined
        if (hv !== undefined) {
          bg = ''
          txt = hv >= 0.58 ? 'text-stone-950 font-semibold' : 'text-stone-100'
          style = { backgroundColor: heatColor(hv) }
        } else if (inA) {
          bg = 'bg-amber-500/80'
          txt = 'text-stone-950 font-semibold'
        } else if (inB) {
          bg = 'bg-emerald-500/65'
          txt = 'text-stone-950 font-semibold'
        }
        return (
          <button
            key={idx}
            type="button"
            disabled={!onSelect}
            onClick={() => onSelect?.(idx)}
            style={style}
            title={hv !== undefined ? `${label}: ${(hv * 100).toFixed(1)}%` : label}
            className={`aspect-square rounded-[2px] flex flex-col items-center justify-center leading-none transition ${bg} ${txt} ${
              onSelect ? 'hover:brightness-125 cursor-pointer' : 'cursor-default'
            } ${isHi ? 'ring-2 ring-white z-10 scale-110 shadow-lg' : ''}`}
          >
            <span className={compact ? 'text-[8px] sm:text-[9px]' : 'text-[9px] sm:text-[11px]'}>{label}</span>
            {hv !== undefined && !compact && (
              <span className="hidden sm:block text-[8px] opacity-80 tabular-nums">{(hv * 100).toFixed(0)}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
