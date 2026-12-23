import { useCallback, useEffect, useRef, useState } from 'react'
import { api, wsUrl } from '../api/client'
import { useAppStore } from '../store/useAppStore'
import { CardView } from '../components/CardView'
import { playSfx } from '../utils/audio'
import tableFelt from '../assets/art/table-felt.jpg'

interface RoomSummary {
  code: string
  name: string
  ownerId: number
  maxSeats: number
  sb: number
  bb: number
  buyinBB: number
  locked: boolean
  seated: number
  online: number
  playing: boolean
}

interface ChatMsg {
  id: number
  userId: number | null
  name: string
  role: string
  text: string
  ts: number
}

interface RoomSnapshot {
  room: { code: string; name: string; ownerId: number; maxSeats: number; sb: number; bb: number; buyinBB: number; revealAll: boolean; onlineCount: number }
  seats: ({ seat: number; userId: number | null; name: string; stack: number; isBot: boolean } | null)[]
  hand: {
    handNo: number
    street: string
    board: number[]
    pot: number
    buttonSeat: number
    toActSeat: number
    finished: boolean
    actions: { street: string; seat: number; name: string; type: string; amount: number }[]
    players: { seat: number; userId: number | null; isBot: boolean; name: string; pos: string; stack: number; bet: number; folded: boolean; allIn: boolean; hole: number[]; net: number; won: number; handName: string }[]
    legal: { seat: number; toCall: number; canFold: boolean; canCheck: boolean; canCall: boolean; callAmount: number; canBet: boolean; canRaise: boolean; minTo: number; maxTo: number } | null
  } | null
}

const OVAL_POS: Record<number, [number, number][]> = {
  2: [[50, 86], [50, 11]],
  3: [[50, 86], [15, 26], [85, 26]],
  4: [[50, 86], [11, 48], [50, 11], [89, 48]],
  5: [[50, 86], [12, 62], [22, 16], [78, 16], [88, 62]],
  6: [[50, 86], [12, 64], [14, 24], [50, 10], [86, 24], [88, 64]],
  9: [[50, 88], [22, 80], [9, 56], [12, 24], [33, 10], [67, 10], [88, 24], [91, 56], [78, 80]],
}
const TONES = [
  'from-slate-600 to-slate-800',
  'from-amber-700 to-stone-900',
  'from-emerald-800 to-stone-900',
  'from-indigo-800 to-slate-900',
  'from-rose-900 to-stone-900',
  'from-cyan-800 to-slate-900',
]

const STREET_CN: Record<string, string> = { preflop: '翻前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌' }
const ACTION_CN: Record<string, string> = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注' }
const QUICK_CHAT = ['打得好！', 'All in 来了', '等我一下', '再来一把', '哇这手牌']

export function FriendsPage() {
  const user = useAppStore((s) => s.user)
  const sound = useAppStore((s) => s.settings.sound)

  const [rooms, setRooms] = useState<RoomSummary[]>([])
  const [activeCode, setActiveCode] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [roomName, setRoomName] = useState('')
  const [maxSeats, setMaxSeats] = useState(6)
  const [bb, setBb] = useState(2)
  const [buyinBB, setBuyinBB] = useState(100)
  const [roomPass, setRoomPass] = useState('')
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)

  const [snap, setSnap] = useState<RoomSnapshot | null>(null)
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [chatText, setChatText] = useState('')
  const [raiseVal, setRaiseVal] = useState(0)
  const [chatOpen, setChatOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024)
  const [unread, setUnread] = useState(0)
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640)
  const wsRef = useRef<WebSocket | null>(null)
  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const chatOpenRef = useRef(chatOpen)
  chatOpenRef.current = chatOpen

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const loadRooms = useCallback(async () => {
    try {
      const res = await api<{ rooms: RoomSummary[] }>('/rooms')
      setRooms(res.rooms)
    } catch {}
  }, [])

  useEffect(() => {
    if (!activeCode) loadRooms()
  }, [activeCode, loadRooms])

  useEffect(() => {
    if (chatOpen) {
      setUnread(0)
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages.length, chatOpen])

  useEffect(() => {
    if (!activeCode) return
    const ws = new WebSocket(wsUrl(activeCode))
    wsRef.current = ws
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data))
      if (m.type === 'state') {
        setSnap(m)
        if (m.hand?.legal && (m.hand.legal.canBet || m.hand.legal.canRaise)) {
          setRaiseVal((prev) => (prev >= m.hand.legal.minTo && prev <= m.hand.legal.maxTo ? prev : m.hand.legal.minTo))
        }
      } else if (m.type === 'chatHistory') {
        setMessages(m.messages || [])
      } else if (m.type === 'chat') {
        setMessages((prev) => [...prev.slice(-100), m.message])
        if (!chatOpenRef.current) setUnread((u) => u + 1)
        playSfx('click', sound)
      } else if (m.type === 'error') {
        setErr(m.error)
      }
    }
    ws.onclose = () => { wsRef.current = null }
    return () => { ws.close(); wsRef.current = null }
  }, [activeCode, sound])

  const send = (obj: unknown) => {
    if (wsRef.current?.readyState === 1) wsRef.current.send(JSON.stringify(obj))
  }

  const createRoom = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    try {
      const res = await api<{ code: string }>('/rooms', {
        method: 'POST',
        body: { name: roomName || undefined, maxSeats, bb, buyinBB, password: roomPass || undefined, isPublic: true },
      })
      setActiveCode(res.code)
      setRoomName(''); setRoomPass(''); setUnread(0)
    } catch (e) {
      setErr(e instanceof Error ? e.message : '创建失败')
    }
  }

  const enterRoom = async (code: string, locked = false) => {
    setErr('')
    const c = code.trim().toUpperCase()
    if (!c) return
    if (locked) {
      const pwd = window.prompt('请输入房间密码：')
      if (pwd === null) return
      try {
        await api(`/rooms/${c}/verify`, { method: 'POST', body: { password: pwd } })
      } catch (e) {
        setErr(e instanceof Error ? e.message : '密码错误')
        return
      }
    }
    setMessages([]); setSnap(null); setUnread(0); setActiveCode(c)
  }

  const sendChat = (e?: React.FormEvent, preset?: string) => {
    e?.preventDefault()
    const t = (preset ?? chatText).trim()
    if (!t) return
    send({ type: 'chat', text: t })
    if (!preset) setChatText('')
  }

  if (!activeCode) {
    return (
      <div className="max-w-5xl mx-auto px-5 sm:px-8 pt-6 sm:pt-10 pb-14 space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b hairline pb-5">
          <div>
            <p className="text-[11px] tracking-[0.22em] text-[var(--gold)] uppercase">Friends Multiplayer</p>
            <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-normal">好友对战与聊天室</h1>
            <p className="mt-1 text-xs text-stone-400">创建房间把 6 位房号发给朋友即可同桌对战，支持实时聊天与结算全亮牌。</p>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); enterRoom(joinCode) }} className="flex items-center gap-2">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="输入 6 位房号"
              maxLength={6}
              className="w-36 bg-transparent border-b border-white/25 py-1.5 text-sm tracking-widest uppercase outline-none focus:border-[var(--gold)]"
            />
            <button type="submit" className="btn-gold px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer">加入</button>
          </form>
        </div>

        {err && <p className="text-xs text-rose-300">{err}</p>}

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-10 items-start">
          <form onSubmit={createRoom} className="lg:col-span-2 space-y-5">
            <h2 className="text-sm font-medium text-stone-200">新建好友房间</h2>
            <div className="space-y-4">
              <div>
                <label className="text-[11px] text-stone-400">房间名称（选填）</label>
                <input value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder={`${user?.displayName || '我'} 的牌桌`} className="w-full bg-transparent border-b border-white/20 py-2 text-sm outline-none focus:border-[var(--gold)]" />
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="text-[11px] text-stone-400">人数上限</label>
                  <select value={maxSeats} onChange={(e) => setMaxSeats(Number(e.target.value))} className="w-full bg-transparent border-b border-white/20 py-2 text-sm outline-none">
                    {[2, 3, 4, 5, 6, 9].map((n) => <option key={n} value={n} className="bg-[#141210]">{n} 人</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-stone-400">大盲</label>
                  <select value={bb} onChange={(e) => setBb(Number(e.target.value))} className="w-full bg-transparent border-b border-white/20 py-2 text-sm outline-none">
                    {[2, 10, 20, 50].map((v) => <option key={v} value={v} className="bg-[#141210]">{v / 2}/{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-stone-400">买入深度</label>
                  <select value={buyinBB} onChange={(e) => setBuyinBB(Number(e.target.value))} className="w-full bg-transparent border-b border-white/20 py-2 text-sm outline-none">
                    {[50, 100, 200].map((v) => <option key={v} value={v} className="bg-[#141210]">{v} BB</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[11px] text-stone-400">房间密码（留空公开）</label>
                <input type="password" value={roomPass} onChange={(e) => setRoomPass(e.target.value)} placeholder="可选" className="w-full bg-transparent border-b border-white/20 py-2 text-sm outline-none focus:border-[var(--gold)]" />
              </div>
              <button type="submit" className="btn-gold w-full py-3 rounded-full text-sm font-semibold tracking-wider cursor-pointer">
                创建房间并入座
              </button>
            </div>
          </form>

          <div className="lg:col-span-3 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-stone-200">公开房间列表</h2>
              <button type="button" onClick={loadRooms} className="text-xs text-stone-400 hover:text-[var(--gold-bright)] cursor-pointer">刷新</button>
            </div>
            {rooms.length === 0 ? (
              <div className="py-10 text-xs text-stone-500 border-y hairline">暂时没有公开房间，创建一个喊朋友进来吧。</div>
            ) : (
              <div className="divide-y hairline border-y hairline">
                {rooms.map((rm) => (
                  <div key={rm.code} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-medium text-stone-100 truncate">{rm.name}</span>
                        <span className="font-mono text-xs text-[var(--gold-bright)]">{rm.code}</span>
                        {rm.locked && <span className="text-[10px] text-stone-400">私密</span>}
                      </div>
                      <div className="text-[11px] text-stone-500 mt-0.5 tabular-nums">
                        {rm.seated}/{rm.maxSeats} 座 · {rm.online} 在线 · {rm.sb}/{rm.bb} · {rm.playing ? '对局中' : '等待'}
                      </div>
                    </div>
                    <button type="button" onClick={() => enterRoom(rm.code, rm.locked)} className="px-4 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs text-stone-100 cursor-pointer shrink-0">
                      进入
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  const isOwner = Boolean(snap && user && (snap.room.ownerId === user.id || user.role === 'admin'))
  const hand = snap?.hand ?? null
  const legal = hand?.legal ?? null
  const nMax = snap?.room.maxSeats ?? 6
  const coords = OVAL_POS[nMax] ?? OVAL_POS[6]
  const mySeatIdx = snap?.seats.findIndex((s) => s?.userId === user?.id) ?? -1
  const rot = mySeatIdx >= 0 ? mySeatIdx : 0
  const compact9 = nMax >= 9 && isMobile

  const potPreset = (frac: number) => {
    if (!legal || !hand) return
    const curBet = hand.players.reduce((m, p) => Math.max(m, p.bet), 0)
    const raw = curBet + Math.round((hand.pot + legal.toCall) * frac)
    setRaiseVal(Math.max(legal.minTo, Math.min(legal.maxTo, raw)))
  }

  return (
    <div className="max-w-6xl mx-auto px-2 sm:px-5 pt-2.5 pb-10 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-400 px-1">
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={() => { setActiveCode(''); setSnap(null) }} className="text-stone-300 hover:text-[var(--gold-bright)] cursor-pointer">← 退出</button>
          <span className="w-px h-3 bg-white/15" />
          <span className="text-stone-100 font-medium truncate max-w-[110px] sm:max-w-none">{snap?.room.name ?? activeCode}</span>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(activeCode).catch(() => {})
              setCopied(true); setTimeout(() => setCopied(false), 1500)
            }}
            className="font-mono text-[var(--gold-bright)] cursor-pointer"
          >
            {copied ? '已复制' : `房号 ${activeCode}`}
          </button>
        </div>
        <div className="flex items-center gap-3">
          {isOwner && (
            <>
              <button type="button" onClick={() => send({ type: 'addBot' })} className="text-stone-300 hover:text-white cursor-pointer">+机器人</button>
              <button type="button" onClick={() => send({ type: 'toggleReveal' })} className={`cursor-pointer ${snap?.room.revealAll ? 'text-emerald-300' : 'text-stone-500'}`}>
                全亮{snap?.room.revealAll ? '开' : '关'}
              </button>
            </>
          )}
          <button type="button" onClick={() => setChatOpen((v) => !v)} className="relative text-[var(--gold-bright)] cursor-pointer pr-1">
            {chatOpen ? '收起聊天' : '聊天'}
            {!chatOpen && unread > 0 && (
              <span className="ml-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </button>
        </div>
      </div>

      {err && <p className="text-xs text-rose-300 px-1">{err}</p>}

      <div className={`grid gap-4 items-start ${chatOpen ? 'grid-cols-1 lg:grid-cols-3' : 'grid-cols-1'}`}>
        <div className={`${chatOpen ? 'lg:col-span-2' : ''} space-y-2.5`}>
          <div className={`w-full mx-auto ${isMobile ? 'poker-table-shell-mobile h-[445px]' : 'poker-table-shell h-[450px]'}`}>
            <div className="poker-table-felt overflow-visible" style={{ backgroundImage: `url(${tableFelt})` }}>
              <div className={isMobile ? 'poker-table-betline-mobile' : 'poker-table-betline'} />

              <div className="absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-2 z-10 w-[82%]">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[#e8dfca]/80">{hand ? `${STREET_CN[hand.street]} · #${hand.handNo}` : '等待开始'}</span>
                  {hand && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-black/50 text-[#f7e4bc] font-semibold tabular-nums">
                      <span className="chip-dot" /> {hand.pot}
                    </span>
                  )}
                </div>
                {hand ? (
                  <div className="flex justify-center gap-1 sm:gap-1.5 min-h-[54px]">
                    {[0, 1, 2, 3, 4].map((i) =>
                      hand.board[i] !== undefined ? (
                        <div key={`${hand.handNo}-${i}`} className="card-deal-in">
                          <CardView card={hand.board[i]} size={isMobile ? 'sm' : 'md'} />
                        </div>
                      ) : (
                        <div key={i} className={`${isMobile ? 'w-9 h-[50px]' : 'w-12 h-[66px]'} rounded-[6px] border border-[#e8c987]/20 bg-black/15`} />
                      )
                    )}
                  </div>
                ) : (
                  <button type="button" onClick={() => send({ type: 'start' })} className="btn-gold px-7 py-2.5 rounded-full text-sm font-semibold cursor-pointer mt-1">
                    开始发牌（≥2人）
                  </button>
                )}
                {hand?.finished && (
                  <button type="button" onClick={() => send({ type: 'nextHand' })} className="btn-gold px-6 py-1.5 rounded-full text-xs font-semibold cursor-pointer mt-1">
                    开始下一手
                  </button>
                )}
              </div>

              {snap?.seats.map((seatInfo, seatIdx) => {
                const posIdx = (seatIdx - rot + nMax) % nMax
                const [x, y] = coords[posIdx] ?? [50, 50]
                if (!seatInfo) {
                  return (
                    <button
                      key={seatIdx}
                      type="button"
                      onClick={() => send({ type: 'sit', seat: seatIdx })}
                      className="absolute -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full border border-dashed border-white/25 bg-black/25 hover:border-[var(--gold)] text-[10px] text-white/60 hover:text-white flex items-center justify-center transition cursor-pointer z-20"
                      style={{ left: `${x}%`, top: `${y}%` }}
                    >
                      入座
                    </button>
                  )
                }
                const p = hand?.players.find((x) => x.seat === seatIdx)
                const isTurn = Boolean(hand && !hand.finished && hand.toActSeat === seatIdx)
                const isMe = seatInfo.userId === user?.id
                const isWinner = Boolean(hand?.finished && p && p.won > 0)
                const showHeroFan = isMe && p

                return (
                  <div key={seatIdx} className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-20" style={{ left: `${x}%`, top: `${y}%` }}>
                    {showHeroFan ? (
                      <div className="flex -space-x-2 mb-1">
                        {p.hole.map((c, idx) => (
                          <div key={`${hand?.handNo}-h-${idx}`} className={`card-deal-in ${idx === 0 ? '-rotate-3' : 'rotate-3'}`}>
                            <CardView card={c < 0 ? 0 : c} hidden={c < 0} size={isMobile ? 'sm' : 'md'} dim={p.folded} highlight={isWinner} />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="relative flex items-center">
                        <div className={`${compact9 ? 'w-8 h-8 text-[10px]' : 'w-10 h-10 sm:w-12 sm:h-12 text-xs'} rounded-full bg-gradient-to-br ${TONES[seatIdx % TONES.length]} flex items-center justify-center font-medium text-[#f5dfb0] ring-2 ${isTurn ? 'ring-[var(--gold-bright)] seat-active-ring' : isWinner ? 'ring-emerald-400 winner-glow' : 'ring-white/25'} ${p?.folded ? 'opacity-45 grayscale' : ''}`}>
                          {seatInfo.name.slice(0, 1)}
                        </div>
                        {p && (!compact9 || p.hole.some((c) => c >= 0)) && (
                          <div className="flex -space-x-3.5 -ml-3 z-10">
                            {p.hole.map((c, idx) => (
                              <CardView key={idx} card={c < 0 ? 0 : c} hidden={c < 0} size="xs" dim={p.folded} highlight={isWinner && c >= 0} />
                            ))}
                          </div>
                        )}
                        {hand?.buttonSeat === seatIdx && (
                          <span className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-gradient-to-b from-[#f5dfb0] to-[#c49948] text-[#14100a] text-[9px] font-black flex items-center justify-center z-20">D</span>
                        )}
                      </div>
                    )}

                    <div className={`mt-1 px-2 py-0.5 rounded-full backdrop-blur-sm text-center ring-1 ${isTurn ? 'bg-[#17130d]/95 seat-active-ring ring-[var(--gold-bright)]' : isWinner ? 'bg-[#10261b]/95 ring-emerald-400 winner-glow' : 'bg-[#0a0b0a]/88 ring-white/10'}`}>
                      <div className="flex items-center justify-center gap-1 text-[10px] leading-tight whitespace-nowrap">
                        {showHeroFan && hand?.buttonSeat === seatIdx && <span className="text-[var(--gold-bright)] font-black">D</span>}
                        <span className="text-stone-100 font-medium max-w-[54px] truncate">{seatInfo.name}</span>
                        {p?.pos && <span className="text-[var(--gold)]/85">{p.pos}</span>}
                      </div>
                      <div className="text-[10px] font-semibold tabular-nums text-stone-300 leading-tight whitespace-nowrap">
                        {p?.allIn ? '全下' : seatInfo.stack}
                        {p && p.bet > 0 && !hand?.finished && <span className="text-[#f7e4bc] ml-1">· 注{p.bet}</span>}
                        {hand?.finished && p && p.net !== 0 && (
                          <span className={`ml-1 ${p.net > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{p.net > 0 ? '+' : ''}{p.net}</span>
                        )}
                      </div>
                    </div>
                    {hand?.finished && p?.handName && (
                      <div className="mt-0.5 px-1.5 rounded-full bg-black/75 text-[9px] text-emerald-300 whitespace-nowrap">{p.handName}</div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {legal && (
            <div className="space-y-2.5 px-1">
              {(legal.canBet || legal.canRaise) && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="flex items-center gap-3 text-xs">
                    {[{ label: '1/3', f: 0.33 }, { label: '1/2', f: 0.5 }, { label: '2/3', f: 0.67 }, { label: '满池', f: 1 }].map((p) => (
                      <button key={p.label} type="button" onClick={() => potPreset(p.f)} className="text-stone-300 hover:text-[var(--gold-bright)] cursor-pointer font-medium">{p.label}</button>
                    ))}
                    <span className="w-px h-3 bg-white/15" />
                    <button type="button" onClick={() => setRaiseVal(legal.maxTo)} className="text-rose-300 hover:text-rose-200 cursor-pointer font-medium">全下</button>
                  </div>
                  <div className="flex items-center gap-3 flex-1">
                    <input type="range" className="poker-slider flex-1" min={legal.minTo} max={legal.maxTo} value={raiseVal} onChange={(e) => setRaiseVal(Number(e.target.value))} />
                    <span className="w-14 text-right text-sm font-semibold tabular-nums text-[#f5dfb0]">{raiseVal}</span>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2.5">
                <button type="button" disabled={!legal.canFold} onClick={() => send({ type: 'action', action: { type: 'fold' } })} className="py-3 rounded-full bg-[#3d1c20] text-rose-100 text-sm font-medium disabled:opacity-40 cursor-pointer">弃牌</button>
                <button type="button" onClick={() => send({ type: 'action', action: { type: legal.canCheck ? 'check' : 'call' } })} className="py-3 rounded-full bg-[#153629] text-emerald-50 text-sm font-medium cursor-pointer">{legal.canCheck ? '过牌' : `跟注 ${legal.callAmount}`}</button>
                <button type="button" disabled={!(legal.canBet || legal.canRaise)} onClick={() => send({ type: 'action', action: { type: legal.canBet ? 'bet' : 'raise', to: raiseVal } })} className="btn-gold py-3 rounded-full text-sm font-semibold disabled:opacity-40 cursor-pointer">{legal.canBet ? `下注 ${raiseVal}` : legal.canRaise ? `加注 ${raiseVal}` : '—'}</button>
              </div>
            </div>
          )}

          {hand && hand.actions.length > 0 && (
            <div className="text-[11px] text-stone-400 flex flex-wrap gap-x-3 gap-y-1 px-1">
              {hand.actions.slice(-8).map((a, i) => (
                <span key={i}>{a.name} {ACTION_CN[a.type]}{a.amount > 0 ? a.amount : ''}</span>
              ))}
            </div>
          )}
        </div>

        {chatOpen && (
          <div className="flex flex-col h-[360px] lg:h-[490px] border-t lg:border-t-0 lg:border-l hairline pt-3 lg:pt-0 lg:pl-4">
            <div className="text-xs font-medium text-stone-300 pb-2 border-b hairline flex items-center justify-between">
              <span>房间实时聊天</span>
              <span className="text-[10px] text-stone-500">{messages.length} 条</span>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-2.5 text-xs">
              {messages.length === 0 ? (
                <div className="text-stone-500 text-center py-8">打个招呼吧</div>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="leading-relaxed">
                    <span className={m.role === 'admin' ? 'text-[var(--gold-bright)] font-medium' : 'text-emerald-300/90 font-medium'}>{m.name}</span>
                    <span className="text-stone-500 text-[10px] ml-1.5">{new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    <div className="text-stone-200 break-words">{m.text}</div>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>
            <div className="flex flex-wrap gap-1.5 pb-2">
              {QUICK_CHAT.map((q) => (
                <button key={q} type="button" onClick={() => sendChat(undefined, q)} className="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-stone-300 cursor-pointer">{q}</button>
              ))}
            </div>
            <form onSubmit={sendChat} className="flex gap-2 pt-2 border-t hairline">
              <input value={chatText} onChange={(e) => setChatText(e.target.value)} maxLength={200} placeholder="输入消息，回车发送…" className="flex-1 bg-transparent text-xs text-stone-100 placeholder:text-stone-500 outline-none" />
              <button type="submit" className="text-xs text-[var(--gold-bright)] font-medium cursor-pointer px-2">发送</button>
            </form>
          </div>
        )}
      </div>
    </div>
  )
}
