import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Calculator, Layers, Lightbulb, Swords, Trophy, Spade, type LucideIcon } from 'lucide-react'
import './study.css'
import { CardView } from '../components/CardView'
import { RangeMatrix } from '../components/RangeMatrix'
import { cardLabel, classIndexOf, classLabel, newDeck, shuffle, type Card } from '../engine/cards'
import { describeHand, evaluate } from '../engine/eval'
import { OPEN_SIZE_BB, POS6, POSITION_CN_MAP, RFI, RFI_TEXT } from './rangeLabels'
import { vsOpenRange } from '../data/ranges'
import { computeOuts, DRAW_TABLE } from '../data/draws'
import { db, todayStr, type DrillType, type WrongItemRow } from '../db/db'
import { clearWrongsSynced, deleteWrongSynced, putWrongSynced, saveDrillSynced } from '../db/cloudSync'
import { useAppStore } from '../store/useAppStore'
import { playSfx } from '../utils/audio'

interface Question {
  promptKey: string
  drill: DrillType
  title: string
  subtitle?: string
  hint: string
  hole?: Card[]
  holeB?: Card[]
  board?: Card[]
  options?: { id: string; label: string }[]
  inputMode?: 'number'
  unit?: string
  tolerance?: number
  correctAnswer: string
  rightLabel: string
  explain: string[]
  matrix?: { pos: string; highlight: number; secondary?: Set<number>; primary?: Set<number> }
  extraCards?: Card[] // 解析时展示的所有 outs
}

function genPreflopQ(): Question {
  const posList = POS6.filter((p) => p !== 'BB') as Exclude<typeof POS6[number], 'BB'>[]
  const pos = posList[Math.floor(Math.random() * posList.length)]
  const deck = shuffle(newDeck())
  const hole = [deck[0], deck[1]]
  const cls = classIndexOf(hole[0], hole[1])
  const lbl = classLabel(cls)
  const inRange = RFI[pos].has(cls)
  return {
    promptKey: `${pos}-${lbl}`,
    drill: 'preflop',
    title: `你在 ${pos}（${POSITION_CN_MAP[pos]}），前面全部弃牌`,
    subtitle: '6 人桌 · 100 BB 有效筹码 · 标准开池范围训练',
    hint: `位置口诀：前位（UTG/HJ）只打约前 15%~20% 的好牌（大对子、AK/AQ/AJ、高张同花）；后位（CO/BTN/SB）范围可放宽到 28%~45%。${lbl.endsWith('s') ? '你的两张牌同花，可玩性更高。' : lbl[0] === lbl[1] ? '你拿到的是口袋对子，大多数位置都能开池。' : '你的两张牌不同花，需要更高的点数才值得开池。'}`,
    hole,
    options: [
      { id: 'fold', label: '弃牌' },
      { id: 'raise', label: `加注开池（${OPEN_SIZE_BB[pos]} BB）` },
    ],
    correctAnswer: inRange ? 'raise' : 'fold',
    rightLabel: inRange ? `加注开池（${OPEN_SIZE_BB[pos]} BB）` : '弃牌',
    explain: [
      `你的手牌是 ${lbl}（${hole.map(cardLabel).join(' ')}）。`,
      inRange
        ? `${lbl} 在 ${pos} 位参考开池范围之内，建议加注到 ${OPEN_SIZE_BB[pos]} BB。`
        : `${lbl} 不在 ${pos} 位参考开池范围之内，直接弃牌。`,
      `${pos} 参考范围：${RFI_TEXT[pos]}`,
    ],
    matrix: { pos, highlight: cls },
  }
}

function genOddsQ(): Question {
  const pots = [20, 30, 40, 50, 60, 80, 100, 120, 150, 200]
  const pot = pots[Math.floor(Math.random() * pots.length)]
  const fracs = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5]
  const f = fracs[Math.floor(Math.random() * fracs.length)]
  const bet = Math.max(5, Math.round((pot * f) / 5) * 5)
  const potNow = pot + bet
  const totalAfter = potNow + bet
  const req = (bet / totalAfter) * 100
  return {
    promptKey: `p${pot}-b${bet}`,
    drill: 'odds',
    title: `底池 ${pot}，对手下注 ${bet}`,
    subtitle: '问：你跟注后，需要至少多少胜率（%）才能盈亏平衡？（误差 ±2% 算对）',
    hint: `套用公式：跟注额 ÷（原底池 + 对手下注 + 你的跟注）。这里原底池 ${pot}，对手下注 ${bet}，所以你要跟 ${bet}，跟注后总底池是 ${pot} + ${bet} + ${bet} = ${totalAfter}。算 ${bet} ÷ ${totalAfter} 即可！`,
    inputMode: 'number',
    unit: '%',
    tolerance: 2.0,
    correctAnswer: req.toFixed(1),
    rightLabel: `${req.toFixed(1)}%`,
    explain: [
      `你需要跟注：${bet}`,
      `跟注后总底池 = 原底池 ${pot} + 对手下注 ${bet} + 你的跟注 ${bet} = ${totalAfter}`,
      `所需胜率 = ${bet} ÷ ${totalAfter} = ${req.toFixed(1)}%`,
      `底池赔率 = ${potNow} : ${bet}（约 ${(potNow / bet).toFixed(1)} : 1）`,
    ],
  }
}

function genOutsQ(): Question {
  // 构造一个有明确听牌的场景，避免出现 0 outs 或已经领先的局
  for (let tries = 0; tries < 80; tries++) {
    const d = shuffle(newDeck())
    const hero = [d[0], d[1]]
    const villain = [d[2], d[3]]
    const isFlop = Math.random() < 0.65
    const board = isFlop ? d.slice(4, 7) : d.slice(4, 8)
    const hv = evaluate([...hero, ...board])
    const vv = evaluate([...villain, ...board])
    if (hv >= vv) continue
    const res = computeOuts(hero, villain, board)
    if (res.outs.length >= 2 && res.outs.length <= 18) {
      const rulePct = isFlop ? res.outs.length * 4 : res.outs.length * 2
      return {
        promptKey: `${hero.join(',')}-${villain.join(',')}-${board.join(',')}`,
        drill: 'outs',
        title: `数一数你的精确 Outs（下一张牌让你反超的张数）`,
        subtitle: `${isFlop ? '翻牌圈' : '转牌圈'} · 对手亮牌：${villain.map(cardLabel).join(' ')}（${describeHand([...villain, ...board]).name}）`,
        hint: '常见参考：同花听牌约 9 张、两头顺听牌约 8 张、卡顺听牌约 4 张、两张高牌成对约 6 张。注意：如果某张牌同时让对手变成更大的葫芦/同花/顺子，就不能算作你的 outs！可点下方展开参考表。',
        hole: hero,
        holeB: villain,
        board,
        inputMode: 'number',
        unit: '张',
        tolerance: 0,
        correctAnswer: String(res.outs.length),
        rightLabel: `${res.outs.length} 张`,
        explain: [
          `未知牌共 ${res.unseen} 张，精确逐张穷举后共有 ${res.outs.length} 张牌能让你下一张反超${res.ties.length ? `（另有 ${res.ties.length} 张平局）` : ''}。`,
          ...res.byCategory.map((g) => `构成 ${g.name}（${g.cards.length} 张）：${g.cards.map(cardLabel).join(' ')}`),
          `下一张即中的精确概率：${res.outs.length}/${res.unseen} = ${(res.nextCardPct * 100).toFixed(1)}%${res.byRiverPct !== null ? `；到河牌反超的精确胜率：${(res.byRiverPct * 100).toFixed(1)}%` : ''}`,
          `2/4 法则速算：${res.outs.length} × ${isFlop ? 4 : 2} ≈ ${Math.min(100, rulePct)}%`,
        ],
        extraCards: res.outs,
      }
    }
  }
  return genOddsQ()
}

function genRankQ(): Question {
  for (let t = 0; t < 40; t++) {
    const d = shuffle(newDeck())
    const A = [d[0], d[1]], B = [d[2], d[3]]
    const board = d.slice(4, 9)
    const va = evaluate([...A, ...board])
    const vb = evaluate([...B, ...board])
    const dA = describeHand([...A, ...board])
    const dB = describeHand([...B, ...board])
    const ans = va > vb ? 'A' : va < vb ? 'B' : 'tie'
    return {
      promptKey: `${A.join(',')}-${B.join(',')}-${board.join(',')}`,
      drill: 'rank',
      title: '河牌摊牌：谁的 5 张最佳牌更大？',
      subtitle: '点击你认为获胜的一方',
      hint: '记住：只选最好的 5 张牌比较（可以只用公共牌形成平局）。牌型顺序：同花顺 > 四条 > 葫芦 > 同花 > 顺子 > 三条 > 两对 > 一对 > 高牌；同牌型再比踢脚。',
      hole: A,
      holeB: B,
      board,
      options: [
        { id: 'A', label: 'A 赢' },
        { id: 'tie', label: '平局分池' },
        { id: 'B', label: 'B 赢' },
      ],
      correctAnswer: ans,
      rightLabel: ans === 'A' ? 'A 赢' : ans === 'B' ? 'B 赢' : '平局分池',
      explain: [
        `A：${dA.name}（${dA.detail}），最佳 5 张：${dA.five.map(cardLabel).join(' ')}`,
        `B：${dB.name}（${dB.detail}），最佳 5 张：${dB.five.map(cardLabel).join(' ')}`,
        `D1 强度等级对比：A = ${va}，B = ${vb} → ${ans === 'A' ? 'A 赢' : ans === 'B' ? 'B 赢' : '完全相同，平分底池'}`,
      ],
    }
  }
  return genOddsQ()
}

function genThreeBetQ(): Question {
  const spots: [string, string][] = [
    ['BTN', 'UTG'], ['BTN', 'CO'], ['CO', 'UTG'], ['BB', 'BTN'], ['BB', 'UTG'], ['BB', 'SB'], ['SB', 'BTN'], ['HJ', 'UTG'],
  ]
  const [hero, opener] = spots[Math.floor(Math.random() * spots.length)]
  const r = vsOpenRange(hero, opener)!
  const deck = shuffle(newDeck())
  const hole = [deck[0], deck[1]]
  const cls = classIndexOf(hole[0], hole[1])
  const lbl = classLabel(cls)
  const is3b = r.threeBet.has(cls)
  const isCall = r.call.has(cls)
  const ans = is3b ? '3bet' : isCall ? 'call' : 'fold'
  const labelMap = { fold: '弃牌', call: '跟注防守', '3bet': '3bet 再加注' }
  return {
    promptKey: `3b-${hero}-${opener}-${lbl}`,
    drill: 'threebet',
    title: `${opener} 开池加注 2.5 BB，你在 ${hero}（${POSITION_CN_MAP[hero]}）`,
    subtitle: '6 人桌 · 100 BB · 面对加注决策训练（3bet / 跟注 / 弃牌）',
    hint: `面对 ${opener} 开池时，你的继续范围要比自己开池更紧！极强牌（如 QQ+/AK）或部分带 A 阻断牌（如 A5s）做 3bet 再加注；中等有潜力的牌（同花连张/口袋对）跟注看翻牌。注意小盲位 SB 建议“要么 3bet 要么弃牌”。`,
    hole,
    options: [
      { id: 'fold', label: '弃牌' },
      { id: 'call', label: '跟注防守' },
      { id: '3bet', label: '3bet 再加注' },
    ],
    correctAnswer: ans,
    rightLabel: labelMap[ans],
    explain: [
      `你的手牌是 ${lbl}（${hole.map(cardLabel).join(' ')}）。`,
      ans === '3bet'
        ? `${lbl} 在 ${hero} 面对 ${opener} 的 3bet 范围之内（琥珀色格子）。`
        : ans === 'call'
          ? `${lbl} 在 ${hero} 面对 ${opener} 的跟注防守范围之内（绿色格子）。`
          : `${lbl} 不在继续范围内，直接弃牌止损。`,
    ],
    matrix: { pos: `${hero} vs ${opener}`, highlight: cls, primary: r.threeBet, secondary: r.call },
  }
}

const DRILL_META: { id: DrillType; title: string; desc: string; icon: LucideIcon }[] = [
  { id: 'preflop', title: '翻前开池', desc: '根据位置和起手牌决定是否加注，再对照六人桌开池范围。', icon: Spade },
  { id: 'threebet', title: '面对加注', desc: '对手率先加注后，在弃牌、跟注和再加注（3-bet）之间做选择。', icon: Swords },
  { id: 'odds', title: '底池赔率', desc: '根据底池和下注额，算出跟注需要的最低胜率。', icon: Calculator },
  { id: 'outs', title: '补牌计数 · Outs', desc: '判断下一张牌有哪些可能帮你反超，逐张核对答案。', icon: Layers },
  { id: 'rank', title: '牌型比大小', desc: '从七张牌中找出最强的五张，判断谁赢或平分底池。', icon: Trophy },
]

function makeQuestion(drill: DrillType): Question {
  switch (drill) {
    case 'preflop': return genPreflopQ()
    case 'threebet': return genThreeBetQ()
    case 'odds': return genOddsQ()
    case 'outs': return genOutsQ()
    case 'rank': return genRankQ()
  }
}

export function TrainPage() {
  const trainSub = useAppStore((s) => s.trainSub)
  const setTrainSub = useAppStore((s) => s.setTrainSub)
  const sound = useAppStore((s) => s.settings.sound)
  const drillHints = useAppStore((s) => s.settings.drillHints)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const [showHint, setShowHint] = useState(drillHints)

  const [q, setQ] = useState<Question | null>(null)
  const [inputVal, setInputVal] = useState('')
  const [feedback, setFeedback] = useState<{ correct: boolean; userAnswer: string } | null>(null)
  const [streak, setStreak] = useState(0)
  const [sessionRight, setSessionRight] = useState(0)
  const [sessionTotal, setSessionTotal] = useState(0)
  const [wrongs, setWrongs] = useState<WrongItemRow[]>([])
  const showWrongs = trainSub === 'wrongs'
  const [showDrawCheat, setShowDrawCheat] = useState(false)
  const startRef = useRef(0)
  const drillHintsRef = useRef(drillHints)
  useEffect(() => {
    drillHintsRef.current = drillHints
  }, [drillHints])

  const loadWrongs = useCallback(async () => {
    const list = await db.wrongs.orderBy('ts').reverse().limit(100).toArray()
    setWrongs(list)
  }, [])

  useEffect(() => {
    loadWrongs()
  }, [loadWrongs, trainSub])

  useEffect(() => {
    if (trainSub === 'menu' || trainSub === 'wrongs') {
      setQ(null)
      setFeedback(null)
      return
    }
    setStreak(0)
    setSessionRight(0)
    setSessionTotal(0)
    setQ(makeQuestion(trainSub))
    setInputVal('')
    setFeedback(null)
    setShowHint(drillHintsRef.current)
    startRef.current = Date.now()
  }, [trainSub])

  const submit = async (ans: string) => {
    if (!q || feedback) return
    const elapsedMs = Date.now() - startRef.current
    let correct = false
    let displayUser = ans
    if (q.inputMode === 'number') {
      const n = Number(ans)
      if (Number.isNaN(n)) return
      const target = Number(q.correctAnswer)
      correct = Math.abs(n - target) <= (q.tolerance ?? 0)
      displayUser = `${ans}${q.unit ?? ''}`
    } else {
      correct = ans === q.correctAnswer
      displayUser = q.options?.find((o) => o.id === ans)?.label ?? ans
    }

    setFeedback({ correct, userAnswer: displayUser })
    setSessionTotal((x) => x + 1)
    if (correct) {
      setSessionRight((x) => x + 1)
      setStreak((x) => x + 1)
      playSfx('correct', sound)
    } else {
      setStreak(0)
      playSfx('wrong', sound)
    }

    await saveDrillSynced({
      ts: Date.now(),
      date: todayStr(),
      drill: q.drill,
      correct,
      elapsedMs,
      promptKey: q.promptKey,
      questionText: q.title,
      userAnswer: displayUser,
      rightAnswer: q.rightLabel,
      explain: q.explain.join('\n'),
    })

    const wKey = `${q.drill}:${q.promptKey}`
    if (!correct) {
      const prev = await db.wrongs.get(wKey)
      await putWrongSynced({
        key: wKey,
        drill: q.drill,
        ts: Date.now(),
        questionText: q.title,
        userAnswer: displayUser,
        rightAnswer: q.rightLabel,
        explain: q.explain.join('\n'),
        missCount: (prev?.missCount ?? 0) + 1,
      })
    } else {
      await deleteWrongSynced(wKey)
    }
    loadWrongs()
  }

  const next = () => {
    if (trainSub === 'menu' || trainSub === 'wrongs') return
    setQ(makeQuestion(trainSub))
    setInputVal('')
    setFeedback(null)
    setShowHint(drillHints)
    startRef.current = Date.now()
  }

  if (trainSub === 'menu' || showWrongs) {
    return (
      <div className="page-wrap">
        <div className="page-heading">
          <div>
            <p className="eyebrow">Skill Drills</p>
            <h1 className="page-title">专项特训</h1>
          </div>
          <div className="study-tabs" role="group" aria-label="训练内容">
            <button type="button" aria-pressed={!showWrongs} onClick={() => setTrainSub('menu')}>训练项目</button>
            <button type="button" aria-pressed={showWrongs} onClick={() => setTrainSub('wrongs')}>错题本 · {wrongs.length}</button>
          </div>
        </div>

        {!showWrongs && (
          <div className="drill-list">
            {DRILL_META.map(({ id, title, desc, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTrainSub(id)}
                className="drill-row group"
              >
                <span className="drill-icon"><Icon size={21} strokeWidth={1.65} /></span>
                <span>
                  <span className="text-base sm:text-lg font-medium group-hover:text-[var(--gold-bright)]">{title}</span>
                  <span className="block mt-1 text-[13px] sm:text-sm text-[var(--muted)] leading-relaxed">{desc}</span>
                </span>
                <ArrowRight size={19} className="text-[var(--muted)] group-hover:text-[var(--gold-bright)] group-hover:translate-x-1 transition" />
              </button>
            ))}
          </div>
        )}

        {showWrongs && (
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-stone-200">错题本</h2>
              {wrongs.length > 0 && (
                <button
                  type="button"
                  onClick={async () => { await clearWrongsSynced(); loadWrongs() }}
                  className="text-xs text-rose-300/85 hover:text-rose-200 cursor-pointer"
                >
                  清空错题本
                </button>
              )}
            </div>
            {wrongs.length === 0 ? (
              <p className="text-sm text-[var(--muted)] py-4">暂时没有错题。练习中答错的题会自动保存在这里。</p>
            ) : (
              <div className="divide-y hairline border-y hairline">
                {wrongs.map((w) => (
                  <div key={w.key} className="py-5 text-sm space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-stone-200">{w.questionText}</span>
                      <span className="text-rose-300/90 shrink-0">错 {w.missCount} 次</span>
                    </div>
                    <div className="text-stone-400">
                      你的回答：<span className="text-rose-300">{w.userAnswer}</span> · 正确：<span className="text-emerald-300">{w.rightAnswer}</span>
                    </div>
                    <div className="text-[var(--muted)] whitespace-pre-line leading-relaxed">{w.explain}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  const acc = sessionTotal > 0 ? Math.round((sessionRight / sessionTotal) * 100) : 0

  return (
    <div className="max-w-2xl mx-auto px-4 pt-3 sm:pt-7 pb-10 space-y-4">
      <div className="flex items-center justify-between text-xs gap-2">
        <button
          type="button"
          onClick={() => setTrainSub('menu')}
          className="inline-flex gap-1.5 items-center min-h-10 text-stone-300 hover:text-[var(--gold-bright)] cursor-pointer"
        >
          <ArrowLeft size={15} /> 训练列表
        </button>
        <div className="flex items-center gap-3 tabular-nums text-stone-400">
          <span>本组 {sessionRight}/{sessionTotal}（{acc}%）</span>
          <span className="text-[var(--gold-bright)]">连对 {streak}</span>
        </div>
      </div>

      {q && (
        <div className="space-y-6 pt-2">
          <div className="border-b hairline pb-4 space-y-2">
            <p className="eyebrow">{DRILL_META.find((d) => d.id === q.drill)?.title} · 第 {sessionTotal + (feedback ? 0 : 1)} 题</p>
            <h1 className="text-xl sm:text-2xl font-medium text-[#f7f3ea]">{q.title}</h1>
            {q.subtitle && <p className="text-[13px] text-[var(--muted)]">{q.subtitle}</p>}
            {!feedback && (
              <div className="pt-1 flex items-center gap-3 text-xs">
                <button type="button" aria-expanded={showHint} onClick={() => setShowHint((v) => !v)} className="inline-flex gap-1 items-center min-h-9 text-[var(--gold-bright)] hover:underline cursor-pointer">
                  <Lightbulb size={15} />{showHint ? '收起提示' : '查看提示'}
                </button>
                <label className="inline-flex gap-1.5 items-center min-h-9 text-[var(--muted)] cursor-pointer">
                  <input type="checkbox" checked={drillHints} onChange={() => updateSettings({ drillHints: !drillHints })} className="accent-[var(--gold)]" />
                  默认显示
                </label>
              </div>
            )}
            {!feedback && showHint && (
              <div className="text-[13px] text-[#e8d9b5] bg-[var(--gold)]/[0.07] border-l-2 border-[var(--gold)] px-3 py-2 leading-relaxed">
                {q.hint}
              </div>
            )}
          </div>

          {/* 公共牌 */}
          {q.board && q.board.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-stone-400">公共牌</div>
              <div className="flex gap-1.5 flex-wrap">
                {q.board.map((c, i) => <CardView key={i} card={c} size="md" />)}
              </div>
            </div>
          )}

          {/* 手牌 */}
          {q.hole && (
            <div className="flex flex-wrap gap-6 items-start">
              <div className="space-y-1.5">
                <div className="text-[11px] text-stone-400">{q.drill === 'rank' ? '玩家 A' : '你的手牌'}</div>
                <div className="flex gap-1.5">
                  {q.hole.map((c, i) => <CardView key={i} card={c} size="lg" />)}
                </div>
              </div>
              {q.holeB && (
                <div className="space-y-1.5">
                  <div className="text-[11px] text-stone-400">{q.drill === 'rank' ? '玩家 B' : '对手手牌'}</div>
                  <div className="flex gap-1.5">
                    {q.holeB.map((c, i) => <CardView key={i} card={c} size="lg" />)}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 作答区 */}
          {!feedback && (
            <div className="space-y-3 pt-1">
              {q.options && (
                <div className={`grid gap-2 ${q.options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  {q.options.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => submit(opt.id)}
                      className="py-3 px-1 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--gold-bright)] hover:text-[#101c16] text-sm font-medium transition cursor-pointer"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
              {q.inputMode === 'number' && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => { e.preventDefault(); submit(inputVal) }}
                >
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="number"
                      step="any"
                      inputMode="decimal"
                      aria-label={`输入答案，单位${q.unit}`}
                      required
                      value={inputVal}
                      onChange={(e) => setInputVal(e.target.value)}
                      placeholder="输入数字"
                      autoFocus
                      className="w-full h-11 px-3 pr-10 rounded-xl bg-black/30 border border-white/[0.12] text-stone-100 text-base tabular-nums outline-none focus:border-amber-400"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-stone-400">{q.unit}</span>
                  </div>
                  <button
                    type="submit"
                    className="btn-gold px-6 font-semibold text-sm cursor-pointer"
                  >
                    提交
                  </button>
                </form>
              )}
            </div>
          )}

          {/* 判题与详细解析 */}
          {feedback && (
            <div className="space-y-4 pt-2 border-t border-white/[0.08]">
              <div role="status" className={`text-base font-semibold ${feedback.correct ? 'text-emerald-300' : 'text-rose-300'}`}>
                {feedback.correct ? '回答正确' : `答错了（你答 ${feedback.userAnswer}，正确答案：${q.rightLabel}）`}
              </div>

              <div className="space-y-1 text-sm text-stone-300 leading-relaxed">
                {q.explain.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>

              {q.extraCards && q.extraCards.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {q.extraCards.map((c) => <CardView key={c} card={c} size="xs" />)}
                </div>
              )}

              {q.matrix && (
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] text-stone-400">
                    {q.matrix.pos} 参考范围矩阵（白框为你当前手牌，琥珀色为加注/3bet{q.matrix.secondary ? '，绿色为跟注防守' : ''}）
                  </div>
                  <RangeMatrix
                    activeSet={q.matrix.primary ?? RFI[q.matrix.pos]}
                    secondarySet={q.matrix.secondary}
                    highlightIdx={q.matrix.highlight}
                    compact
                  />
                </div>
              )}

              <button
                type="button"
                onClick={next}
                className="btn-gold w-full py-3 font-semibold text-sm tracking-wider cursor-pointer"
              >
                下一题
              </button>
            </div>
          )}
        </div>
      )}

      {trainSub === 'outs' && (
        <div>
          <button
            type="button"
            onClick={() => setShowDrawCheat((v) => !v)}
            className="text-xs text-stone-400 hover:text-stone-200 cursor-pointer"
          >
            {showDrawCheat ? '收起' : '展开'} 常见听牌 Outs 参考表（D5）
          </button>
          {showDrawCheat && (
            <div className="mt-2 rounded-xl bg-white/[0.03] border border-white/[0.06] divide-y divide-white/[0.05] text-xs">
              {DRAW_TABLE.map((d) => (
                <div key={d.name} className="px-3 py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-stone-200">{d.name}</div>
                    <div className="text-[11px] text-stone-500">{d.example}</div>
                  </div>
                  <span className="text-amber-300 font-semibold tabular-nums shrink-0">{d.outs} outs</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
