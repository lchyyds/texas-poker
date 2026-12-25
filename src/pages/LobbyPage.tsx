import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen, ChevronRight, Spade, Target, Users } from 'lucide-react'
import lobbyBg from '../assets/art/lobby-hero.webp'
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
        <p className="lobby-kicker">德州扑克练习与复盘</p>
        <h1>读懂牌局，<br />算清每一注。</h1>
        <p className="lobby-lede">实时精确胜率与底池赔率，配合逐手复盘，把直觉练成纪律。</p>
        <div className="lobby-actions">
          <button type="button" className="btn-gold lobby-primary" onClick={() => setPlayerPage('play')}>
            入座开局 <ArrowRight size={16} />
          </button>
          <button type="button" className="lobby-secondary" onClick={() => setPlayerPage('friends')}>
            好友联机
          </button>
        </div>
      </section>

      <nav className="lobby-dock tabular-nums" aria-label="快捷入口与进度">
        <button type="button" className="dock-item" onClick={() => setPlayerPage('play')}>
          <span className="dock-head">
            <Spade size={15} />
            <strong>实战牌桌</strong>
            <ChevronRight size={14} className="dock-arrow" />
          </span>
          <span className="dock-meta">
            {todayHands > 0 ? `今日 ${todayHands} 手 · ${netBB > 0 ? '+' : ''}${netBB.toFixed(1)} BB` : '2–9 人桌 · 实时辅助'}
          </span>
        </button>

        <button type="button" className="dock-item" onClick={() => setPlayerPage('friends')}>
          <span className="dock-head">
            <Users size={15} />
            <strong>好友联机</strong>
            <ChevronRight size={14} className="dock-arrow" />
          </span>
          <span className="dock-meta">建房邀请好友实时同桌</span>
        </button>

        <button type="button" className="dock-item" onClick={() => train(wrongCount > 0 ? 'wrongs' : 'preflop')}>
          <span className="dock-head">
            <Target size={15} />
            <strong>专项特训</strong>
            <ChevronRight size={14} className="dock-arrow" />
          </span>
          <span className="dock-meta">
            {todayDrills > 0 || wrongCount > 0 ? `今日 ${todayDrills} 题 · 错题 ${wrongCount}` : '开池、赔率与补牌训练'}
          </span>
        </button>

        <button type="button" className="dock-item" onClick={() => setPlayerPage('guide')}>
          <span className="dock-head">
            <BookOpen size={15} />
            <strong>规则与工具</strong>
            <ChevronRight size={14} className="dock-arrow" />
          </span>
          <span className="dock-meta">牌型图解与起手牌矩阵</span>
        </button>
      </nav>
    </div>
  )
}
