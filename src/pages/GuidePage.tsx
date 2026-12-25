import { useState } from 'react'
import { CardView } from '../components/CardView'
import { cardsFromStr } from '../engine/cards'
import { EXACT_REFERENCE_FACTS, HAND_RANK_PROBS } from '../data/exactStats'
import './study.css'

const HAND_RANKS = [
  { name: '皇家同花顺', en: 'Royal Flush', cards: 'As Ks Qs Js Ts', desc: '同一花色的 A-K-Q-J-10，德州扑克绝对最大牌型。' },
  { name: '同花顺', en: 'Straight Flush', cards: '9h 8h 7h 6h 5h', desc: '同一花色的五张连续牌；A-2-3-4-5 也是最小的同花顺。' },
  { name: '四条（金刚）', en: 'Four of a Kind', cards: 'Qd Qh Qc Qs 7h', desc: '四张相同点数的牌加任意一张踢脚。' },
  { name: '葫芦（满堂红）', en: 'Full House', cards: 'Kh Kd Kc 4s 4d', desc: '三条加一对；比大小时先比三条点数，再比对子。' },
  { name: '同花', en: 'Flush', cards: 'Ad Jd 9d 6d 2d', desc: '五张花色相同的牌，不要求连续；先比最大一张点数。' },
  { name: '顺子', en: 'Straight', cards: 'Tc 9d 8h 7s 6c', desc: '五张点数连续但不同花的牌；A 可作最大（T-J-Q-K-A）或最小（A-2-3-4-5）。' },
  { name: '三条', en: 'Three of a Kind', cards: '8s 8h 8d Kc 3s', desc: '三张相同点数的牌加两张单牌。' },
  { name: '两对', en: 'Two Pair', cards: 'As Ad 9h 9c 5s', desc: '两组不同的对子加一张踢脚；先比大对，再比小对，最后比踢脚。' },
  { name: '一对', en: 'One Pair', cards: 'Jh Jd Ks 7c 2h', desc: '两张相同点数加三张单牌；对子一样大时依次比踢脚。' },
  { name: '高牌', en: 'High Card', cards: 'Ah Qd 9s 6c 3h', desc: '没有构成以上任何牌型，按最大点数依次比较。' },
]

const STRATEGY_TIPS = [
  {
    title: '一、位置越靠后，越可以多打牌',
    cards: 'As 8s',
    board: 'Ac 7d 2s',
    body: '德州扑克最大的优势不是手牌，而是位置。在枪口位（UTG）后面还有很多对手，只玩约前 15% 的好牌；到了庄位（BTN）翻后你永远最后行动，可以放宽到约 45%。',
  },
  {
    title: '二、翻前尽量“加注开池”，少“平跟溜入”',
    cards: 'Kd Qd',
    board: 'Ks 9h 4c',
    body: '决定要玩这手牌时，直接加注到 2.5~3 个大盲（BB）通常比只跟 1 个大盲更好：能提前赶走垃圾牌减少多人混战，也能掌握进攻主动权，在 K 9 4 牌面自然持续下注拿价值。',
  },
  {
    title: '三、学会用底池赔率做数学决策',
    cards: 'Ah Qh',
    board: 'Kh 8h 2c',
    body: '同花听牌在翻牌圈还有约 34.97% 的概率到河牌成花。若对手下注半池（你只需 25% 胜率即可盈亏平衡），因为 35% > 25%，长期跟注就是赚钱的（+EV）。',
  },
  {
    title: '四、听牌用“2/4 法则”心算成牌概率',
    cards: 'Jh Th',
    board: '9c 8s 2d',
    body: 'J T 在 9 8 2 牌面是两头顺听牌（4 张 Q + 4 张 7 = 8 outs）。翻牌圈 8 × 4 ≈ 32%（精确值 31.45%）；转牌圈 8 × 2 ≈ 16%（精确值 17.02%）。',
  },
  {
    title: '五、口袋小对子暗三条打法',
    cards: '7s 7d',
    board: 'Kc 7h 2d',
    body: '口袋对在翻牌击中暗三条的精确概率只有 11.76%（约 8.5 次中 1 次）。没中三条又遇大注果断弃牌；一旦像 K 7 2 这样隐蔽击中暗三条，就能在对手顶对 K 身上赢大底池。',
  },
  {
    title: '六、新手最常见的三个失误',
    cards: 'Kc 4d',
    board: 'Kh 9d 3s',
    body: '① K4o 在 K 9 3 击中顶对但踢脚太小，撞上 AK/KQ/KJ 会持续输光；② 赔率明显不够还强行追听牌；③ 没中牌时盲目一直诈唬，忘了低级别对手喜欢跟注。',
  },
]

const POS_EXPLAIN = [
  { pos: 'BTN', cn: '庄位', desc: '翻后永远最后行动，位置最好，开池范围最宽。' },
  { pos: 'CO', cn: '关煞位', desc: '仅次于庄位的好位置，可较积极偷盲与开池。' },
  { pos: 'HJ', cn: '劫位', desc: '中间位置，需收紧到中等偏上牌力。' },
  { pos: 'UTG', cn: '枪口位', desc: '翻前第一个行动，后面人最多，只玩最强牌。' },
  { pos: 'SB', cn: '小盲位', desc: '强制投 0.5 BB，翻后最先行动，最难打的位置。' },
  { pos: 'BB', cn: '大盲位', desc: '强制投 1 BB，已有底池投入，面对小额加注可适度防守。' },
]

const GUIDE_TABS = [
  { id: 'ranks', label: '牌型大小' },
  { id: 'rules', label: '基础规则' },
  { id: 'strategy', label: '推荐打法' },
  { id: 'stats', label: '常用概率' },
] as const

export function GuidePage() {
  const [tab, setTab] = useState<(typeof GUIDE_TABS)[number]['id']>('ranks')

  return (
    <div className="page-wrap">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Rules &amp; Playbook</p>
          <h1 className="page-title">规则与打法</h1>
        </div>
        <div className="study-tabs" role="group" aria-label="指南分类">
          {GUIDE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-pressed={tab === t.id}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'ranks' && (
        <section aria-label="牌型从强到弱排列">
          <div className="hidden lg:grid grid-cols-[12rem_13rem_1fr_7rem] gap-8 pb-3 text-xs tracking-wide text-[var(--muted)]" aria-hidden="true">
            <span>牌型（由强到弱）</span>
            <span>五张牌示例</span>
            <span>判断方法</span>
            <span className="text-right">成牌概率</span>
          </div>
          <ol className="divide-y divide-[var(--line)] border-b border-[var(--line)] lg:border-t">
            {HAND_RANKS.map((h, i) => (
              <li
                key={h.name}
                className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_auto_5.5rem] lg:grid-cols-[12rem_13rem_1fr_7rem] items-center gap-x-3 gap-y-3 sm:gap-x-5 lg:gap-x-8 py-5 lg:py-4 max-lg:first:pt-0"
              >
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className="font-display text-lg text-[var(--gold)] tabular-nums w-6 shrink-0">{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <h2 className="text-base font-medium text-[#f7f3ea]">{h.name}</h2>
                    <p lang="en" className="text-xs text-[var(--muted)]">{h.en}</p>
                  </div>
                </div>
                <div className="flex gap-1.5 col-span-2 sm:col-span-1 sm:row-span-2 lg:row-span-1">
                  {cardsFromStr(h.cards).map((c) => <CardView key={c} card={c} size="sm" />)}
                </div>
                <p className="col-span-2 sm:col-span-1 sm:col-start-1 lg:col-start-auto sm:pl-9 lg:pl-0 text-[13px] sm:text-sm text-stone-300 leading-relaxed">{h.desc}</p>
                <div className="col-start-2 row-start-1 sm:col-start-3 sm:row-[1/3] lg:col-start-4 lg:row-[1/2] text-right">
                  <span className="block lg:sr-only text-xs text-[var(--muted)]">成牌概率</span>
                  <span className="text-sm font-medium text-[var(--gold-bright)] tabular-nums">{HAND_RANK_PROBS[i]}</span>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {tab === 'rules' && (
        <div className="space-y-10">
          <div className="space-y-4">
            <h2 className="text-base font-medium text-stone-100">一局德州扑克的四个阶段</h2>
            <div className="divide-y divide-[var(--line)] border-y border-[var(--line)] text-sm">
              {[
                { stage: '1. 翻前（Preflop）', text: '小盲、大盲先下盲注；每人发 2 张暗牌（底牌）。从大盲左手边（枪口位）开始第一轮下注。' },
                { stage: '2. 翻牌（Flop）', text: '桌上发出 3 张公共牌，所有人可结合自己的 2 张底牌形成牌力。从庄位左手边存活玩家开始下注。' },
                { stage: '3. 转牌（Turn）', text: '发出第 4 张公共牌，进行第三轮下注。' },
                { stage: '4. 河牌（River）与摊牌', text: '发出第 5 张公共牌，最后一轮下注。剩余玩家从 7 张牌中选出最佳 5 张比较大小；平局平分底池。' },
              ].map((s) => (
                <div key={s.stage} className="py-4 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-8">
                  <span className="text-[var(--gold-bright)] font-medium w-44 shrink-0">{s.stage}</span>
                  <span className="text-stone-300 leading-relaxed">{s.text}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-base font-medium text-stone-100">五个基本动作与边池</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4 text-sm text-stone-300 leading-relaxed">
              <div><span className="text-stone-100 font-medium">弃牌（Fold）：</span>放弃本手牌，损失已投入的筹码。</div>
              <div><span className="text-stone-100 font-medium">过牌（Check）：</span>当前没人下注时，不加钱继续看下一张牌。</div>
              <div><span className="text-stone-100 font-medium">跟注（Call）：</span>补齐与当前最大下注相同的筹码。</div>
              <div><span className="text-stone-100 font-medium">下注 / 加注（Bet / Raise）：</span>提高注额，加注幅度至少等于上一次加注的增量。</div>
              <div className="sm:col-span-2"><span className="text-stone-100 font-medium">全下与边池（All-in & Side Pot）：</span>当筹码少于对手全部压上时，主池只包含大家都投入的部分；筹码更多的玩家之间额外比拼边池。本系统自动精确分池。</div>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-base font-medium text-stone-100">6 人桌位置示意图</h2>
            <div className="relative h-56 max-w-md mx-auto rounded-full bg-linear-to-b from-[#173f30] to-[#0f2920] ring-1 ring-[var(--gold)]/50 shadow-inner">
              {[
                { pos: 'BTN', cn: '庄·最佳', x: 50, y: 84, tone: 'bg-[var(--gold)] text-[#14100a]' },
                { pos: 'SB', cn: '小盲', x: 14, y: 66, tone: 'bg-black/70 text-stone-200' },
                { pos: 'BB', cn: '大盲', x: 14, y: 30, tone: 'bg-black/70 text-stone-200' },
                { pos: 'UTG', cn: '枪口·最紧', x: 50, y: 15, tone: 'bg-rose-950/90 text-rose-200' },
                { pos: 'HJ', cn: '劫位', x: 86, y: 30, tone: 'bg-black/70 text-stone-200' },
                { pos: 'CO', cn: '关煞', x: 86, y: 66, tone: 'bg-emerald-950/90 text-emerald-200' },
              ].map((s) => (
                <div
                  key={s.pos}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-full text-center ring-1 ring-white/15 ${s.tone}`}
                  style={{ left: `${s.x}%`, top: `${s.y}%` }}
                >
                  <div className="text-xs font-semibold leading-none">{s.pos}</div>
                  <div className="text-[11px] opacity-90 mt-0.5 whitespace-nowrap">{s.cn}</div>
                </div>
              ))}
              <div className="absolute inset-0 flex items-center justify-center text-xs text-[#e8dfca]/80 tracking-widest pointer-events-none">
                顺时针轮转 →
              </div>
            </div>
            <div className="divide-y divide-[var(--line)] border-y border-[var(--line)] text-sm">
              {POS_EXPLAIN.map((p) => (
                <div key={p.pos} className="py-3 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-6">
                  <span className="w-28 shrink-0 font-medium text-[var(--gold-bright)]">{p.pos} · {p.cn}</span>
                  <span className="text-stone-300">{p.desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'strategy' && (
        <div className="divide-y divide-[var(--line)] border-b border-[var(--line)]">
          {STRATEGY_TIPS.map((tip) => (
            <div key={tip.title} className="py-6 first:pt-0 flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="space-y-2 max-w-xl">
                <h2 className="text-base sm:text-lg font-medium text-[#f7f3ea]">{tip.title}</h2>
                <p className="text-sm text-stone-300 leading-relaxed">{tip.body}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <div className="flex flex-col items-center gap-1">
                  <span className="text-xs text-[var(--muted)]">手牌</span>
                  <div className="flex gap-1">{cardsFromStr(tip.cards).map((c) => <CardView key={c} card={c} size="sm" />)}</div>
                </div>
                <span className="text-[var(--gold)] text-sm mt-4">+</span>
                <div className="flex flex-col items-center gap-1">
                  <span className="text-xs text-[var(--muted)]">翻牌示例</span>
                  <div className="flex gap-1">{cardsFromStr(tip.board).map((c) => <CardView key={c} card={c} size="sm" />)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'stats' && (
        <div className="space-y-4">
          <p className="text-sm text-[var(--muted)]">
            以下概率由组合数学公式计算得出，按牌局场景列出。
          </p>
          <div className="divide-y divide-[var(--line)] border-y border-[var(--line)] text-sm">
            {EXACT_REFERENCE_FACTS.map((f) => (
              <div key={f.spot} className="py-4 grid grid-cols-[1fr_auto] md:grid-cols-[1fr_16rem_5rem] items-center gap-x-4 gap-y-1">
                <span className="text-stone-200">{f.spot}</span>
                <span className="font-mono text-xs text-[var(--muted)] col-start-1 md:col-start-2">{f.formula}</span>
                <span className="text-[var(--gold-bright)] font-semibold tabular-nums col-start-2 row-[1/3] md:col-start-3 md:row-[1/2] text-right">{f.exact}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
