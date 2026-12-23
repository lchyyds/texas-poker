import { useCallback, useEffect, useRef, useState } from 'react'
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

const DRILL_META: { id: DrillType; title: string; desc: string }[] = [
  { id: 'preflop', title: '翻前起手牌（开池）', desc: '前面全部弃牌时，对照 6 人桌 100bb 开池表判对错，解析附 13×13 范围矩阵。' },
  { id: 'threebet', title: '面对加注（3bet / 防守）', desc: '前位开池后你在后位，决定弃牌 / 跟注 / 3bet 再加注，覆盖实战最容易亏钱的节点。' },
  { id: 'odds', title: '底池赔率计算', desc: '给出底池与下注额，心算跟注盈亏平衡所需胜率，训练实战数学直觉。' },
  { id: 'outs', title: 'Outs 计数', desc: '给出手牌、对手明牌和公共牌，数出反超牌张数，系统精确穷举列出每一张。' },
  { id: 'rank', title: '牌型比大小', desc: '快速判断 7 选 5 最佳组合胜负与平局，热身巩固基础。' },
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
  const [showWrongs, setShowWrongs] = useState(false)
  const [showDrawCheat, setShowDrawCheat] = useState(false)
  const startRef = useRef(Date.now())

  const loadWrongs = useCallback(async () => {
    const list = await db.wrongs.orderBy('ts').reverse().limit(100).toArray()
    setWrongs(list)
  }, [])

  useEffect(() => {
    loadWrongs()
  }, [loadWrongs, trainSub])

  useEffect(() => {
    if (trainSub === 'menu') {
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
    setShowHint(drillHints)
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
    if (trainSub === 'menu') return
    setQ(makeQuestion(trainSub))
    setInputVal('')
    setFeedback(null)
    setShowHint(drillHints)
    startRef.current = Date.now()
  }

  if (trainSub === 'menu') {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-8 sm:pt-12 pb-12 space-y-10">
        <div className="flex items-end justify-between gap-4 border-b hairline pb-5">
          <div>
            <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Skill Drills</p>
            <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal">专项特训</h1>
            <p className="mt-1.5 text-xs text-stone-400">判题全部来自精确数据库与数学公式，错题自动收入错题本。</p>
          </div>
          <button
            type="button"
            onClick={() => setShowWrongs((v) => !v)}
            className="text-xs text-[var(--gold-bright)] hover:underline cursor-pointer shrink-0 pb-1"
          >
            错题本（{wrongs.length}）
          </button>
        </div>

        <div className="divide-y hairline border-b hairline">
          {DRILL_META.map((d, i) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setTrainSub(d.id)}
              className="w-full py-5 flex items-center justify-between gap-6 text-left hover:bg-white/[0.025] px-2 -mx-2 rounded-lg transition cursor-pointer group"
            >
              <div className="flex items-baseline gap-5 min-w-0">
                <span className="text-xs font-mono text-[var(--gold)]/75 shrink-0">0{i + 1}</span>
                <div className="min-w-0">
                  <div className="text-lg font-medium text-[#f5f1e8] group-hover:text-[var(--gold-bright)] transition">{d.title}</div>
                  <p className="mt-1 text-xs text-stone-400 leading-relaxed">{d.desc}</p>
                </div>
              </div>
              <span className="text-stone-500 group-hover:text-[var(--gold-bright)] group-hover:translate-x-1 transition shrink-0">→</span>
            </button>
          ))}
        </div>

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
              <p className="text-xs text-stone-500 py-4">暂时没有错题，去刷几道吧。</p>
            ) : (
              <div className="divide-y hairline border-y hairline">
                {wrongs.map((w) => (
                  <div key={w.key} className="py-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-stone-200">{w.questionText}</span>
                      <span className="text-rose-300/90 shrink-0">错 {w.missCount} 次</span>
                    </div>
                    <div className="text-stone-400">
                      你的回答：<span className="text-rose-300">{w.userAnswer}</span> · 正确：<span className="text-emerald-300">{w.rightAnswer}</span>
                    </div>
                    <div className="text-stone-500 whitespace-pre-line">{w.explain}</div>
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
    <div className="max-w-2xl mx-auto px-4 pt-5 pb-10 space-y-5">
      <div className="flex items-center justify-between text-xs gap-2">
        <button
          type="button"
          onClick={() => setTrainSub('menu')}
          className="text-stone-300 hover:text-amber-200 cursor-pointer"
        >
          ← 返回训练列表
        </button>
        <div className="flex items-center gap-3 tabular-nums text-stone-400">
          <span>本组 {sessionRight}/{sessionTotal}（{acc}%）</span>
          <span className="text-amber-300">连对 {streak}</span>
        </div>
      </div>

      {q && (
        <div className="space-y-6 pt-2">
          <div className="border-b hairline pb-4 space-y-2">
            <h2 className="font-display text-xl sm:text-2xl font-normal text-[#f7f3ea]">{q.title}</h2>
            {q.subtitle && <p className="text-xs text-stone-400">{q.subtitle}</p>}
            {!feedback && (
              <div className="pt-1 flex items-center gap-3 text-xs">
                <button type="button" onClick={() => setShowHint((v) => !v)} className="text-[var(--gold-bright)] hover:underline cursor-pointer">
                  {showHint ? '隐藏新手提示' : '需要提示？'}
                </button>
                <button type="button" onClick={() => updateSettings({ drillHints: !drillHints })} className="text-stone-500 hover:text-stone-300 cursor-pointer">
                  {drillHints ? '（默认开启）' : '（设为默认开启）'}
                </button>
              </div>
            )}
            {!feedback && showHint && (
              <div className="text-xs text-[#e8d9b5] bg-amber-400/[0.07] border-l-2 border-[var(--gold)] px-3 py-2 leading-relaxed">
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
                      className="py-3 rounded-xl bg-white/[0.08] hover:bg-amber-400 hover:text-[#101c16] text-sm font-medium transition cursor-pointer"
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
                  <div className="relative flex-1">
                    <input
                      type="number"
                      step="any"
                      inputMode="decimal"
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
                    className="px-6 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#101c16] font-semibold text-sm cursor-pointer"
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
              <div className={`text-base font-semibold ${feedback.correct ? 'text-emerald-400' : 'text-rose-400'}`}>
                {feedback.correct ? '回答正确' : `答错了（你答 ${feedback.userAnswer}，正确答案：${q.rightLabel}）`}
              </div>

              <div className="space-y-1 text-xs text-stone-300 leading-relaxed">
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
                className="btn-gold w-full py-3 rounded-full font-semibold text-sm tracking-wider cursor-pointer"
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
