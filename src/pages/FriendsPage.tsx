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

  const [snap, setSnap] = useState<RoomSnapshot | null>(null)
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [chatText, setChatText] = useState('')
  const [raiseVal, setRaiseVal] = useState(0)
  const [chatOpen, setChatOpen] = useState(true)
  const wsRef = useRef<WebSocket | null>(null)
  const chatEndRef = useRef<HTMLDivElement | null>(null)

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
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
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
      setRoomName(''); setRoomPass('')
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
    setMessages([])
    setSnap(null)
    setActiveCode(c)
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
            <p className="mt-1 text-xs text-stone-400">创建房间后把 6 位房号发给朋友即可同桌对战，支持实时文字聊天与结算亮出全部底牌。</p>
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
          {/* 创建房间 */}
          <form onSubmit={createRoom} className="lg:col-span-2 space-y-5">
            <h2 className="text-sm font-medium text-stone-200">新建好友房间</h2>
            <div className="space-y-4">
              <div>
                <label className="text-[11px] text-stone-400">房间名称（可选）</label>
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
                <label className="text-[11px] text-stone-400">房间密码（留空为公开）</label>
                <input type="password" value={roomPass} onChange={(e) => setRoomPass(e.target.value)} placeholder="可选" className="w-full bg-transparent border-b border-white/20 py-2 text-sm outline-none focus:border-[var(--gold)]" />
              </div>
              <button type="submit" className="btn-gold w-full py-3 rounded-full text-sm font-semibold tracking-wider cursor-pointer">
                创建房间并入座
              </button>
            </div>
          </form>

          {/* 在线房间列表 */}
          <div className="lg:col-span-3 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-stone-200">公开房间列表</h2>
              <button type="button" onClick={loadRooms} className="text-xs text-stone-400 hover:text-[var(--gold-bright)] cursor-pointer">刷新</button>
            </div>
            {rooms.length === 0 ? (
              <div className="py-10 text-xs text-stone-500 border-y hairline">暂时没有公开房间，先创建一个喊朋友进来吧。</div>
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
                        {rm.seated}/{rm.maxSeats} 人入座 · {rm.online} 人在线 · 盲注 {rm.sb}/{rm.bb} · {rm.playing ? '对局中' : '等待开局'}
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

  /* ──────────── 联机牌桌 + 实时聊天 ──────────── */
  const isOwner = Boolean(snap && user && (snap.room.ownerId === user.id || user.role === 'admin'))
  const hand = snap?.hand ?? null
  const legal = hand?.legal ?? null

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-5 pt-3 pb-10 space-y-3">
      {/* 顶栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-400">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => { setActiveCode(''); setSnap(null) }} className="text-stone-300 hover:text-[var(--gold-bright)] cursor-pointer">← 离开房间</button>
          <span className="w-px h-3 bg-white/15" />
          <span className="text-stone-100 font-medium">{snap?.room.name ?? activeCode}</span>
          <button
            type="button"
            onClick={() => { navigator.clipboard?.writeText(activeCode).catch(() => {}) }}
            className="font-mono text-[var(--gold-bright)] cursor-pointer"
            title="点击复制房号"
          >
            房号 {activeCode}
          </button>
          <span>{snap?.room.onlineCount ?? 1} 人在线</span>
        </div>
        <div className="flex items-center gap-3">
          {isOwner && (
            <>
              <button type="button" onClick={() => send({ type: 'addBot' })} className="text-stone-300 hover:text-white cursor-pointer">+补机器人</button>
              <button type="button" onClick={() => send({ type: 'toggleReveal' })} className={`cursor-pointer ${snap?.room.revealAll ? 'text-emerald-300' : 'text-stone-500'}`}>
                结束全亮牌：{snap?.room.revealAll ? '开' : '关'}
              </button>
            </>
          )}
          <button type="button" onClick={() => setChatOpen((v) => !v)} className="text-[var(--gold-bright)] cursor-pointer">
            {chatOpen ? '收起聊天' : '打开聊天'}
          </button>
        </div>
      </div>

      {err && <p className="text-xs text-rose-300">{err}</p>}

      <div className={`grid gap-4 items-start ${chatOpen ? 'grid-cols-1 lg:grid-cols-3' : 'grid-cols-1'}`}>
        {/* 牌桌主区 */}
        <div className={`${chatOpen ? 'lg:col-span-2' : ''} space-y-3`}>
          <div className="poker-table-shell-mobile sm:poker-table-shell min-h-[380px]">
            <div className="poker-table-felt p-4 sm:p-6 flex flex-col justify-between gap-4 min-h-[360px]" style={{ backgroundImage: `url(${tableFelt})` }}>
              {/* 公共牌与底池 */}
              <div className="text-center space-y-2">
                <div className="text-xs text-[#e8dfca]/80 flex items-center justify-center gap-2">
                  <span>{hand ? `${STREET_CN[hand.street]} · 第 ${hand.handNo} 手` : '等待房主开始'}</span>
                  {hand && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-black/50 text-[#f7e4bc] font-semibold tabular-nums">
                      <span className="chip-dot" /> {hand.pot}
                    </span>
                  )}
                </div>
                {hand && (
                  <div className="flex justify-center gap-1.5 min-h-[54px]">
                    {[0, 1, 2, 3, 4].map((i) =>
                      hand.board[i] !== undefined ? <CardView key={i} card={hand.board[i]} size="sm" /> : <div key={i} className="w-9 h-[50px] rounded-[5px] border border-[#e8c987]/20 bg-black/15" />
                    )}
                  </div>
                )}
              </div>

              {/* 所有座位（清楚展示所有人状态与结算亮牌） */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {snap?.seats.map((seatInfo, i) => {
                  const p = hand?.players.find((x) => x.seat === i)
                  const isTurn = hand && !hand.finished && hand.toActSeat === i
                  const isMe = seatInfo?.userId === user?.id
                  if (!seatInfo) {
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => send({ type: 'sit', seat: i })}
                        className="h-20 rounded-xl border border-dashed border-white/20 text-xs text-white/60 hover:text-white hover:border-[var(--gold)] transition cursor-pointer"
                      >
                        空位 {i + 1} · 点击入座
                      </button>
                    )
                  }
                  return (
                    <div
                      key={i}
                      className={`p-2 rounded-xl bg-black/55 backdrop-blur-xs text-xs space-y-1 transition ${
                        isTurn ? 'ring-2 ring-[var(--gold-bright)] seat-active-ring' : isMe ? 'ring-1 ring-[var(--gold)]/60' : 'ring-1 ring-white/10'
                      } ${p?.folded ? 'opacity-55' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-medium text-stone-100 truncate">
                          {hand?.buttonSeat === i && <span className="text-[var(--gold-bright)] mr-1">[D]</span>}
                          {seatInfo.name}
                        </span>
                        {p?.pos && <span className="text-[10px] text-[var(--gold)]">{p.pos}</span>}
                      </div>
                      <div className="flex items-center justify-between tabular-nums text-[11px] text-stone-300">
                        <span>{p?.allIn ? '全下' : seatInfo.stack}</span>
                        {p && p.bet > 0 && !hand?.finished && <span className="text-[#f7e4bc]">注 {p.bet}</span>}
                        {hand?.finished && p && p.net !== 0 && (
                          <span className={p.net > 0 ? 'text-emerald-300 font-semibold' : 'text-rose-300'}>
                            {p.net > 0 ? '+' : ''}{p.net}
                          </span>
                        )}
                      </div>
                      {p && (
                        <div className="flex items-center gap-1 pt-0.5">
                          {p.hole.map((c, idx) => (
                            <CardView key={idx} card={c < 0 ? 0 : c} hidden={c < 0} size="xs" dim={p.folded} />
                          ))}
                          {hand?.finished && p.handName && <span className="text-[10px] text-emerald-300 ml-1">{p.handName}</span>}
                          {p.folded && !hand?.finished && <span className="text-[10px] text-stone-400 ml-1">已弃</span>}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* 控制与操作 */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                {(!hand || hand.finished) && (
                  <button
                    type="button"
                    onClick={() => send({ type: hand ? 'nextHand' : 'start' })}
                    className="btn-gold px-7 py-2.5 rounded-full text-sm font-semibold cursor-pointer"
                  >
                    {hand ? '开始下一手' : '开始发牌（≥2人）'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 轮到我行动时的操作条 */}
          {legal && (
            <div className="space-y-2.5 px-1">
              {(legal.canBet || legal.canRaise) && (
                <div className="flex items-center gap-3">
                  <input type="range" className="poker-slider flex-1" min={legal.minTo} max={legal.maxTo} value={raiseVal} onChange={(e) => setRaiseVal(Number(e.target.value))} />
                  <span className="w-14 text-right text-sm font-semibold tabular-nums text-[#f5dfb0]">{raiseVal}</span>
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

        {/* 实时聊天框 */}
        {chatOpen && (
          <div className="flex flex-col h-[420px] lg:h-[500px] border-t lg:border-t-0 lg:border-l hairline pt-3 lg:pt-0 lg:pl-4">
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
                    <span className={m.role === 'admin' ? 'text-[var(--gold-bright)] font-medium' : 'text-emerald-300/90 font-medium'}>
                      {m.name}
                    </span>
                    <span className="text-stone-500 text-[10px] ml-1.5">
                      {new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <div className="text-stone-200 break-words">{m.text}</div>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>
            <div className="flex flex-wrap gap-1.5 pb-2">
              {QUICK_CHAT.map((q) => (
                <button key={q} type="button" onClick={() => sendChat(undefined, q)} className="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-stone-300 cursor-pointer">
                  {q}
                </button>
              ))}
            </div>
            <form onSubmit={sendChat} className="flex gap-2 pt-2 border-t hairline">
              <input
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                maxLength={200}
                placeholder="输入消息，回车发送…"
                className="flex-1 bg-transparent text-xs text-stone-100 placeholder:text-stone-500 outline-none"
              />
              <button type="submit" className="text-xs text-[var(--gold-bright)] font-medium cursor-pointer">发送</button>
            </form>
          </div>
        )}
      </div>
    </div>
  )
}
