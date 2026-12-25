import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen, ChevronRight, NotebookPen, Spade, Target, TrendingUp, Users } from 'lucide-react'
import lobbyBg from '../assets/art/lobby-bg.jpg'
import { db, todayStr } from '../db/db'
import { useAppStore, type TrainSub } from '../store/useAppStore'
import './lobby.css'

export function LobbyPage() {
  const syncStatus = useAppStore((s) => s.syncStatus)
  const setPlayerPage = useAppStore((s) => s.setPlayerPage)
  const setTrainSub = useAppStore((s) => s.setTrainSub)
  const [todayHands, setTodayHands] = useState(0)
  const [netBB, setNetBB] = useState(0)
  const [todayDrills, setTodayDrills] = useState(0)
  const [wrongCount, setWrongCount] = useState(0)

  useEffect(() => {
    const today = todayStr()
    let active = true
    Promise.all([
      db.hands.where('date').equals(today).count(),
      db.hands.toArray(),
      db.drills.where('date').equals(today).count(),
      db.wrongs.count(),
    ]).then(([th, allHands, td, wc]) => {
      if (!active) return
      setTodayHands(th)
      setNetBB(allHands.reduce((a, h) => a + h.heroNetBB, 0))
      setTodayDrills(td)
      setWrongCount(wc)
    })
    return () => { active = false }
  }, [syncStatus])

  const train = (sub: TrainSub) => {
    setTrainSub(sub)
    setPlayerPage('train')
  }

  return (
    <div className="lobby">
      <div className="lobby-scene">
        <img src={lobbyBg} alt="" fetchPriority="high" />
      </div>
      <section className="lobby-intro">
        <p className="eyebrow">Texas Hold’em</p>
        <h1 className="font-display">读懂牌局，<br /><span>算清每一注。</span></h1>
        <p className="lobby-lede">实战中查看胜率与底池赔率，<br className="md:hidden" />牌局后复盘每一步决策。</p>
        <div className="lobby-actions">
          <button type="button" className="btn-gold" onClick={() => setPlayerPage('play')}>
            入座开局 <ArrowRight size={19} />
          </button>
          <button type="button" className="lobby-friends" onClick={() => setPlayerPage('friends')}>
            <Users size={18} /> 好友联机
          </button>
        </div>
        <div className="lobby-links">
          <button type="button" onClick={() => train('preflop')}><Target size={17} /> 翻前特训</button>
          <button type="button" onClick={() => setPlayerPage('guide')}><BookOpen size={17} /> 规则打法</button>
        </div>
      </section>

      <section className="lobby-stats tabular-nums" aria-label="练习统计">
        <div>
          <span><Spade /> 今日实战</span>
          <strong>{todayHands.toLocaleString()} <small>手</small></strong>
        </div>
        <div>
          <span><TrendingUp /> 累计盈亏</span>
          <strong className={netBB > 0 ? 'text-emerald-300' : netBB < 0 ? 'text-rose-300' : ''}>
            {netBB > 0 ? '+' : ''}{netBB.toFixed(1)} <small>BB</small>
          </strong>
        </div>
        <button type="button" onClick={() => train('menu')}>
          <span><Target /> 今日特训 <ChevronRight className="stat-arrow" /></span>
          <strong>{todayDrills.toLocaleString()} <small>题</small></strong>
        </button>
        <button type="button" onClick={() => train('wrongs')}>
          <span><NotebookPen /> 错题本 <ChevronRight className="stat-arrow" /></span>
          <strong className={wrongCount > 0 ? 'text-[var(--gold-bright)]' : ''}>{wrongCount.toLocaleString()} <small>题</small></strong>
        </button>
      </section>
    </div>
  )
}
