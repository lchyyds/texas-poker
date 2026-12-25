import { RANK_NAMES, SUIT_SYMBOLS, rankOf, suitOf, type Card } from '../engine/cards'
import { useAppStore } from '../store/useAppStore'

const TWO_COLOR = ['text-[#1c1b18]', 'text-[#a8242e]', 'text-[#a8242e]', 'text-[#1c1b18]']
const FOUR_COLOR = ['text-[#1c1b18]', 'text-[#a8242e]', 'text-[#2b5b8a]', 'text-[#1f6b4b]']

export function suitColorClass(suit: number, fourColor: boolean): string {
  return (fourColor ? FOUR_COLOR : TWO_COLOR)[suit] ?? 'text-slate-900'
}

export type CardSize = 'xs' | 'sm' | 'md' | 'lg'

const SIZE_MAP: Record<CardSize, string> = {
  xs: 'w-7 h-10 text-[11px] rounded-[4px]',
  sm: 'w-9 h-[50px] text-xs rounded-[5px]',
  md: 'w-12 h-[66px] text-sm rounded-[6px]',
  lg: 'w-14 h-[78px] sm:w-16 sm:h-[88px] text-base sm:text-lg rounded-[8px]',
}

export function CardView({
  card,
  hidden = false,
  size = 'md',
  highlight = false,
  dim = false,
  className = '',
}: {
  card: Card
  hidden?: boolean
  size?: CardSize
  highlight?: boolean
  dim?: boolean
  className?: string
}) {
  const fourColor = useAppStore((s) => s.settings.fourColor)
  if (hidden) {
    return (
      <div
        className={`${SIZE_MAP[size]} playing-card-back shrink-0 select-none ${dim ? 'opacity-45' : ''} ${className}`}
        aria-label="暗牌"
      />
    )
  }
  const r = rankOf(card)
  const su = suitOf(card)
  const rank = RANK_NAMES[r]
  const sym = SUIT_SYMBOLS[su]
  const color = suitColorClass(su, fourColor)
  return (
    <div
      className={`${SIZE_MAP[size]} playing-card-face ${color} shrink-0 select-none flex flex-col items-center justify-between p-[3px] sm:p-1 font-bold leading-none transition-transform ${
        highlight ? 'ring-2 ring-amber-400 -translate-y-1' : ''
      } ${dim ? 'opacity-45 grayscale-[30%]' : ''} ${className}`}
      aria-label={`${rank}${sym}`}
    >
      <div className="w-full flex items-center justify-between">
        <span className={rank === '10' ? 'tracking-tighter text-[0.9em]' : ''}>{rank}</span>
        <span className="text-[0.82em] opacity-90">{size === 'xs' ? '' : sym}</span>
      </div>
      <div className={size === 'xs' ? 'text-[1.15em] -mt-0.5' : size === 'sm' ? 'text-[1.35em]' : 'text-[1.65em]'}>
        {sym}
      </div>
      <div className="h-[2px]" />
    </div>
  )
}

export function CardPicker({
  used,
  onPick,
  selected,
}: {
  used: Set<number>
  onPick: (card: Card) => void
  selected?: Set<number>
}) {
  const fourColor = useAppStore((s) => s.settings.fourColor)
  // 4 行花色 × 13 列点数（A → 2），自适应宽度避免右侧裁切
  return (
    <div className="w-full space-y-1">
      {[0, 1, 2, 3].map((su) => (
        <div
          key={su}
          className="grid gap-[3px] sm:gap-1"
          style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}
        >
          {[12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((r) => {
            const card = r * 4 + su
            const isSel = selected?.has(card)
            const isUsed = used.has(card) && !isSel
            return (
              <button
                key={card}
                type="button"
                disabled={isUsed}
                onClick={() => onPick(card)}
                className={`h-9 sm:h-10 rounded text-[11px] sm:text-xs font-semibold flex flex-col items-center justify-center leading-none transition ${
                  isSel
                    ? 'bg-amber-300 text-slate-950 ring-2 ring-amber-200'
                    : isUsed
                      ? 'bg-white/5 text-white/20 cursor-not-allowed'
                      : `bg-stone-100 hover:bg-white active:scale-95 ${suitColorClass(su, fourColor)}`
                }`}
              >
                <span>{RANK_NAMES[r] === '10' ? 'T' : RANK_NAMES[r]}</span>
                <span className="text-[9px] sm:text-[10px]">{SUIT_SYMBOLS[su]}</span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}
