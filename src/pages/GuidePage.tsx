import { useState } from 'react'
import { CardView } from '../components/CardView'
import { cardsFromStr } from '../engine/cards'
import { EXACT_REFERENCE_FACTS, HAND_RANK_PROBS } from '../data/exactStats'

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
    body: '德州扑克最大的优势不是手牌，而是位置。在枪口位（UTG）后面还有很多对手，只玩约前 15% 的好牌（如大对子、AK/AQ/AJ、同花连张）；到了庄位（BTN）翻后你永远最后行动，可以放宽到约 45%。',
  },
  {
    title: '二、翻前尽量“加注开池”，少“平跟溜入”',
    cards: 'Kd Qd',
    body: '决定要玩这手牌时，直接加注到 2.5~3 个大盲（BB）通常比只跟 1 个大盲更好：能提前赶走垃圾牌减少多人混战，也能掌握进攻主动权。',
  },
  {
    title: '三、学会用底池赔率做数学决策',
    cards: 'Ah Qh',
    body: '对手下注前底池 100，他下注 50（现在底池 150），你要跟注 50，跟注后总底池 200。你需要的最低胜率 = 50 ÷ 200 = 25%。只要实际胜率高于 25%，长期跟注就是赚钱的（+EV）。',
  },
  {
    title: '四、听牌用“2/4 法则”心算成牌概率',
    cards: 'Jh Th',
    body: '翻牌圈（还有两张牌要发）：outs × 4 ≈ 到河牌成牌概率（例如 9 张同花听牌约 36%，精确值 34.97%）。转牌圈（只剩一张）：outs × 2 ≈ 河牌成牌概率（约 18%，精确值 19.15%）。',
  },
  {
    title: '五、常见强牌示例与翻牌警惕',
    cards: '7s 7d',
    body: '口袋小对子在翻牌击中暗三条的精确概率只有 11.76%（约 8.5 次中 1 次）。如果没中三条又面临大额下注，不要舍不得弃牌；反之，击中暗三条往往很隐蔽，能赢大底池。',
  },
  {
    title: '六、新手最常见的三个失误',
    cards: 'Kc 4d',
    body: '① 拿到带 K/Q 的杂色小踢脚（如 K4o、Q3o）舍不得弃，撞上别人更大的 K/Q 被持续榨干；② 赔率明显不够还强行追听牌；③ 没中牌时盲目一直诈唬，忘了低级别对手喜欢跟注。',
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

export function GuidePage() {
  const [tab, setTab] = useState<'ranks' | 'rules' | 'strategy' | 'stats'>('ranks')

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 pt-6 sm:pt-10 pb-14 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b hairline pb-4">
        <div>
          <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Rules & Playbook</p>
          <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal">规则与推荐打法</h1>
        </div>
        <div className="flex flex-wrap gap-5 text-sm">
          {[
            { id: 'ranks' as const, label: '牌型大小' },
            { id: 'rules' as const, label: '规则与位置' },
            { id: 'strategy' as const, label: '推荐打法' },
            { id: 'stats' as const, label: '精确概率表' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`relative pb-1.5 cursor-pointer transition ${
                tab === t.id ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-100'
              }`}
            >
              {t.label}
              {tab === t.id && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
            </button>
          ))}
        </div>
      </div>

      {tab === 'ranks' && (
        <div className="space-y-2 divide-y hairline border-b hairline">
          {HAND_RANKS.map((h, i) => (
            <div key={h.name} className="py-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-4 max-w-md">
                <span className="font-mono text-xs text-[var(--gold)] pt-1 w-6 shrink-0">{i + 1}.</span>
                <div>
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <span className="text-lg font-medium text-[#f7f3ea]">{h.name}</span>
                    <span className="text-xs text-stone-500">{h.en}</span>
                    <span className="text-xs text-emerald-300/85 tabular-nums">精确概率 {HAND_RANK_PROBS[i]}</span>
                  </div>
                  <p className="mt-1 text-xs text-stone-400 leading-relaxed">{h.desc}</p>
                </div>
              </div>
              <div className="flex gap-1.5 pl-10 md:pl-0">
                {cardsFromStr(h.cards).map((c) => <CardView key={c} card={c} size="sm" />)}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'rules' && (
        <div className="space-y-10">
          <div className="space-y-4">
            <h2 className="text-base font-medium text-stone-100">一局德州扑克的四个阶段</h2>
            <div className="divide-y hairline border-y hairline text-sm">
              {[
                { stage: '1. 翻前（Preflop）', text: '小盲、大盲先下盲注；每人发 2 张暗牌（底牌）。从大盲左手边（枪口位）开始第一轮下注。' },
                { stage: '2. 翻牌（Flop）', text: '桌上发出 3 张公共牌，所有人可结合自己的 2 张底牌形成牌力。从庄位左手边存活玩家开始下注。' },
                { stage: '3. 转牌（Turn）', text: '发出第 4 张公共牌，进行第三轮下注。' },
                { stage: '4. 河牌（River）与摊牌', text: '发出第 5 张公共牌，最后一轮下注。剩余玩家从 7 张牌中选出最佳 5 张比较大小；平局平分底池。' },
              ].map((s) => (
                <div key={s.stage} className="py-4 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-8">
                  <span className="text-[var(--gold-bright)] font-medium w-44 shrink-0">{s.stage}</span>
                  <span className="text-stone-300 text-xs sm:text-sm leading-relaxed">{s.text}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-base font-medium text-stone-100">五个基本动作与边池</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4 text-xs sm:text-sm text-stone-300 leading-relaxed">
              <div><span className="text-stone-100 font-medium">弃牌（Fold）：</span>放弃本手牌，损失已投入的筹码。</div>
              <div><span className="text-stone-100 font-medium">过牌（Check）：</span>当前没人下注时，不加钱继续看下一张牌。</div>
              <div><span className="text-stone-100 font-medium">跟注（Call）：</span>补齐与当前最大下注相同的筹码。</div>
              <div><span className="text-stone-100 font-medium">下注 / 加注（Bet / Raise）：</span>提高注额，加注幅度至少等于上一次加注的增量。</div>
              <div className="sm:col-span-2"><span className="text-stone-100 font-medium">全下与边池（All-in & Side Pot）：</span>当筹码少于对手全部压上时，主池只包含大家都投入的部分；筹码更多的玩家之间额外比拼边池。本系统自动精确分池。</div>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-base font-medium text-stone-100">牌桌位置一览</h2>
            <div className="divide-y hairline border-y hairline text-xs sm:text-sm">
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
        <div className="divide-y hairline border-b hairline">
          {STRATEGY_TIPS.map((tip) => (
            <div key={tip.title} className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="space-y-2 max-w-2xl">
                <h3 className="text-base sm:text-lg font-medium text-[#f7f3ea]">{tip.title}</h3>
                <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">{tip.body}</p>
              </div>
              <div className="flex gap-1.5 shrink-0">
                {cardsFromStr(tip.cards).map((c) => <CardView key={c} card={c} size="sm" />)}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'stats' && (
        <div className="space-y-4">
          <p className="text-xs text-stone-400">
            以下概率全部由德州扑克组合数学公式精确计算得出（非随机模拟），是打牌决策的客观大数据基准：
          </p>
          <div className="divide-y hairline border-y hairline text-xs sm:text-sm">
            {EXACT_REFERENCE_FACTS.map((f) => (
              <div key={f.spot} className="py-3.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-stone-200">{f.spot}</span>
                <div className="flex items-center gap-5">
                  <span className="font-mono text-[11px] text-stone-500">{f.formula}</span>
                  <span className="text-[var(--gold-bright)] font-semibold tabular-nums w-16 text-right">{f.exact}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
