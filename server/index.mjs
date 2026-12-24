// 德州扑克独立后端服务（Node.js 24 + node:sqlite + ws）
// 运行在 127.0.0.1:8788，通过 Nginx 反代 /poker/api/ 与 /poker/ws/，与四川麻将完全隔离
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { WebSocketServer } from 'ws'
import { applyAction, chooseBotAction, createHand, legalActions, positionNames, potTotal } from './poker-game.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const PORT = Number(process.env.PORT || 8788)
const HOST = process.env.HOST || '127.0.0.1'
const DB_PATH = process.env.DB_PATH || path.join(ROOT, 'data', 'poker.sqlite')

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })
const db = new DatabaseSync(DB_PATH)
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')
db.exec('PRAGMA busy_timeout = 5000;')

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'player',
    chips INTEGER NOT NULL DEFAULT 2000,
    hands_played INTEGER NOT NULL DEFAULT 0,
    net_chips INTEGER NOT NULL DEFAULT 0,
    banned INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    last_login_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS rooms (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_id INTEGER NOT NULL,
    max_seats INTEGER NOT NULL DEFAULT 6,
    sb INTEGER NOT NULL DEFAULT 1,
    bb INTEGER NOT NULL DEFAULT 2,
    buyin_bb INTEGER NOT NULL DEFAULT 100,
    fill_bots INTEGER NOT NULL DEFAULT 0,
    reveal_all INTEGER NOT NULL DEFAULT 1,
    is_public INTEGER NOT NULL DEFAULT 1,
    pass_hash TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS room_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_code TEXT NOT NULL,
    user_id INTEGER,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'player',
    text TEXT NOT NULL,
    ts INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_room_msg_code_id ON room_messages(room_code, id);
  CREATE TABLE IF NOT EXISTS match_hands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL DEFAULT 'multiplayer',
    room_code TEXT,
    user_id INTEGER,
    ts INTEGER NOT NULL,
    players_json TEXT NOT NULL,
    board_json TEXT NOT NULL,
    net_json TEXT NOT NULL,
    pot_total INTEGER NOT NULL DEFAULT 0,
    summary TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS idx_match_hands_ts ON match_hands(ts DESC);
  CREATE TABLE IF NOT EXISTS user_hands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    ts INTEGER NOT NULL,
    date TEXT NOT NULL,
    hero_pos TEXT NOT NULL,
    hero_net_bb REAL NOT NULL,
    flagged INTEGER NOT NULL DEFAULT 0,
    payload_json TEXT NOT NULL,
    UNIQUE(user_id, ts)
  );
  CREATE INDEX IF NOT EXISTS idx_user_hands_user_ts ON user_hands(user_id, ts DESC);
  CREATE TABLE IF NOT EXISTS user_drills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    ts INTEGER NOT NULL,
    date TEXT NOT NULL,
    drill TEXT NOT NULL,
    correct INTEGER NOT NULL,
    payload_json TEXT NOT NULL,
    UNIQUE(user_id, ts, drill)
  );
  CREATE INDEX IF NOT EXISTS idx_user_drills_user_ts ON user_drills(user_id, ts DESC);
  CREATE TABLE IF NOT EXISTS user_wrongs (
    user_id INTEGER NOT NULL,
    item_key TEXT NOT NULL,
    ts INTEGER NOT NULL,
    payload_json TEXT NOT NULL,
    PRIMARY KEY (user_id, item_key)
  );
  CREATE TABLE IF NOT EXISTS user_prefs (
    user_id INTEGER PRIMARY KEY,
    settings_json TEXT,
    bot_overrides_json TEXT,
    updated_at INTEGER NOT NULL
  );
`)

// ───────── 密码与会话安全工具 ─────────
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${hash}`
}
function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt:')) return false
  const [, salt, hex] = stored.split(':')
  const derived = crypto.scryptSync(password, salt, 64)
  const expected = Buffer.from(hex, 'hex')
  if (derived.length !== expected.length) return false
  return crypto.timingSafeEqual(derived, expected)
}
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex')

// 启动时若无管理员账号，自动创建一个（密码来自 ADMIN_INIT_PASSWORD 或随机生成并写入本地 600 文件）
const existingAdmin = db.prepare("SELECT id, username FROM users WHERE role = 'admin' LIMIT 1").get()
if (!existingAdmin) {
  const initPass = process.env.ADMIN_INIT_PASSWORD || crypto.randomBytes(9).toString('base64url')
  db.prepare(
    'INSERT INTO users (username, display_name, password_hash, role, chips, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('admin', '管理员', hashPassword(initPass), 'admin', 10000, Date.now())
  const initFile = path.join(path.dirname(DB_PATH), 'admin-init.txt')
  fs.writeFileSync(initFile, `username=admin\npassword=${initPass}\ncreated=${new Date().toISOString()}\n`, { mode: 0o600 })
  console.log(JSON.stringify({ level: 'info', event: 'admin_bootstrapped', username: 'admin', initFile }))
}

const SESSION_TTL = 1000 * 60 * 60 * 24 * 30 // 30 天
function createSession(userId) {
  const raw = crypto.randomBytes(32).toString('base64url')
  const now = Date.now()
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(sha256(raw), userId, now + SESSION_TTL, now)
  return raw
}
function getUserByToken(token) {
  if (!token || typeof token !== 'string') return null
  const row = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.role, u.chips, u.hands_played, u.net_chips, u.banned, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(sha256(token))
  if (!row || row.expires_at < Date.now() || row.banned) return null
  return {
    id: row.id, username: row.username, displayName: row.display_name, role: row.role,
    chips: row.chips, handsPlayed: row.hands_played, netChips: row.net_chips, banned: Boolean(row.banned),
  }
}

function getBearer(req) {
  const h = req.headers.authorization || ''
  if (h.startsWith('Bearer ')) return h.slice(7).trim()
  return ''
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > 64 * 1024) { reject(new Error('请求体过大')); req.destroy() }
    })
    req.on('end', () => {
      if (!body) return resolve({})
      try { resolve(JSON.parse(body)) } catch { reject(new Error('JSON 格式错误')) }
    })
    req.on('error', reject)
  })
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

// ───────── 好友联机房间内存状态 ─────────
const liveRooms = new Map() // code -> RoomState
const BOT_NAMES = ['陈默', '林风', '老周', '阿宁', '苏研', '阿杰', '小满', '阿澈']

function genRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  for (;;) {
    let code = ''
    for (let i = 0; i < 6; i++) code += chars[crypto.randomInt(0, chars.length)]
    if (!db.prepare('SELECT 1 FROM rooms WHERE code = ?').get(code)) return code
  }
}

function getOrLoadRoom(code) {
  const c = String(code || '').toUpperCase()
  if (liveRooms.has(c)) return liveRooms.get(c)
  const row = db.prepare('SELECT * FROM rooms WHERE code = ?').get(c)
  if (!row) return null
  const r = {
    code: row.code,
    name: row.name,
    ownerId: row.owner_id,
    maxSeats: row.max_seats,
    sb: row.sb,
    bb: row.bb,
    buyinBB: row.buyin_bb,
    fillBots: Boolean(row.fill_bots),
    revealAll: Boolean(row.reveal_all),
    isPublic: Boolean(row.is_public),
    seats: Array(row.max_seats).fill(null), // { seat, userId, name, stack, isBot }
    clients: new Map(), // ws -> { user }
    hand: null,
    buttonSeat: 0,
    handNo: 0,
    botTimer: null,
    lastActivity: Date.now(),
  }
  liveRooms.set(c, r)
  return r
}

function getRoomMessages(code) {
  return db.prepare(
    'SELECT id, user_id AS userId, display_name AS name, role, text, ts FROM room_messages WHERE room_code = ? ORDER BY id DESC LIMIT 60'
  ).all(code).reverse()
}

function buildSnapshot(r, viewerUserId) {
  const h = r.hand
  const seatCount = r.maxSeats
  let posBySeat = {}
  let playersState = []
  let legal = null

  if (h) {
    const names = positionNames(h.players.length)
    h.players.forEach((p, idx) => {
      const pos = names[(idx - h.button + h.players.length) % h.players.length]
      posBySeat[p.seat] = pos
      const canReveal =
        p.userId === viewerUserId ||
        (h.finished && (r.revealAll || (h.result?.showdown && !p.folded)))
      playersState.push({
        seat: p.seat,
        userId: p.userId,
        isBot: p.isBot,
        name: p.name,
        pos,
        stack: p.stack,
        bet: p.bet,
        folded: p.folded,
        allIn: p.allIn,
        hole: canReveal ? p.hole : p.hole.map(() => -1),
        net: h.finished ? h.result?.netBySeat[p.seat] ?? 0 : 0,
        won: h.finished ? h.result?.wonBySeat[p.seat] ?? 0 : 0,
        handName: h.finished ? h.result?.handNameBySeat[p.seat] ?? '' : '',
      })
    })
    const rawL = legalActions(h)
    if (rawL) {
      const actPlayer = h.players[rawL.seatIdx]
      if (actPlayer && actPlayer.userId === viewerUserId) legal = rawL
    }
  }

  return {
    type: 'state',
    room: {
      code: r.code,
      name: r.name,
      ownerId: r.ownerId,
      maxSeats: seatCount,
      sb: r.sb,
      bb: r.bb,
      buyinBB: r.buyinBB,
      revealAll: r.revealAll,
      onlineCount: new Set([...r.clients.values()].map((c) => c.user.id)).size,
    },
    seats: r.seats.map((s, i) => s ? { ...s } : null),
    hand: h ? {
      handNo: r.handNo,
      street: h.street,
      board: h.board,
      pot: potTotal(h),
      buttonSeat: h.players[h.button]?.seat ?? 0,
      toActSeat: h.toAct >= 0 ? h.players[h.toAct]?.seat ?? -1 : -1,
      finished: h.finished,
      actions: h.actions.slice(-24),
      players: playersState,
      legal,
    } : null,
  }
}

function broadcastRoom(r) {
  for (const [ws, info] of r.clients.entries()) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(buildSnapshot(r, info.user.id)))
    }
  }
}

function broadcastChat(r, msg) {
  const payload = JSON.stringify({ type: 'chat', message: msg })
  for (const [ws] of r.clients.entries()) {
    if (ws.readyState === 1) ws.send(payload)
  }
}

function scheduleBotIfNeeded(r) {
  if (r.botTimer) { clearTimeout(r.botTimer); r.botTimer = null }
  if (!r.hand || r.hand.finished || r.hand.toAct < 0) return
  const p = r.hand.players[r.hand.toAct]
  if (!p || !p.isBot) return
  r.botTimer = setTimeout(() => {
    r.botTimer = null
    if (!r.hand || r.hand.finished) return
    const cur = r.hand.players[r.hand.toAct]
    if (!cur || !cur.isBot) return
    const act = chooseBotAction(r.hand)
    if (!act) return
    applyAction(r.hand, act)
    if (r.hand.finished) onHandFinished(r)
    broadcastRoom(r)
    scheduleBotIfNeeded(r)
  }, 650)
}

function onHandFinished(r) {
  const h = r.hand
  // 同步筹码到座位
  for (const p of h.players) {
    if (r.seats[p.seat]) r.seats[p.seat].stack = p.stack
    if (p.userId && !p.isBot) {
      const net = h.result.netBySeat[p.seat] ?? 0
      db.prepare('UPDATE users SET hands_played = hands_played + 1, net_chips = net_chips + ?, chips = MAX(0, chips + ?) WHERE id = ?')
        .run(net, net, p.userId)
    }
  }
  const summary = h.players.map((p) => `${p.name} ${h.result.netBySeat[p.seat] >= 0 ? '+' : ''}${h.result.netBySeat[p.seat]}`).join(' · ')
  db.prepare(
    'INSERT INTO match_hands (source, room_code, user_id, ts, players_json, board_json, net_json, pot_total, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    'multiplayer', r.code, null, Date.now(),
    JSON.stringify(h.players.map((p) => ({ name: p.name, seat: p.seat, hole: p.hole, isBot: p.isBot }))),
    JSON.stringify(h.board),
    JSON.stringify(h.result.netBySeat),
    potTotal(h),
    summary,
  )
}

function startRoomHand(r) {
  const defaultStack = r.buyinBB * r.bb
  const seated = r.seats.filter(Boolean).map((s) => ({
    ...s,
    stack: s.stack >= r.bb * 2 ? s.stack : defaultStack,
  }))
  if (seated.length < 2) throw new Error('至少需要 2 名玩家入座才能开局')
  for (const s of seated) r.seats[s.seat].stack = s.stack
  r.buttonSeat = (r.buttonSeat + 1) % seated.length
  r.handNo++
  r.hand = createHand(seated, r.buttonSeat, r.sb, r.bb)
  r.lastActivity = Date.now()
  broadcastRoom(r)
  scheduleBotIfNeeded(r)
}

// ───────── HTTP 服务 ─────────
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || '/', 'http://127.0.0.1')
    const pathname = u.pathname.replace(/^\/poker/, '') // 支持 /poker/api/... 或直连 /api/...

    if (pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, service: 'texas-poker-api', ts: Date.now() })
    }

    // 注册
    if (pathname === '/api/auth/register' && req.method === 'POST') {
      const b = await readJson(req)
      const username = String(b.username || '').trim()
      const password = String(b.password || '')
      const displayName = String(b.displayName || username).trim().slice(0, 16)
      if (username.length < 1 || username.length > 24) return sendJson(res, 400, { error: '请输入账号（1~24个字符）' })
      if (password.length < 1) return sendJson(res, 400, { error: '请输入密码' })
      if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return sendJson(res, 409, { error: '该账号已存在' })
      const info = db.prepare(
        'INSERT INTO users (username, display_name, password_hash, role, chips, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(username, displayName || username, hashPassword(password), 'player', 2000, Date.now(), Date.now())
      const token = createSession(Number(info.lastInsertRowid))
      const user = getUserByToken(token)
      return sendJson(res, 201, { token, user })
    }

    // 登录
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const b = await readJson(req)
      const username = String(b.username || '').trim()
      const password = String(b.password || '')
      const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username)
      if (!row || !verifyPassword(password, row.password_hash)) return sendJson(res, 401, { error: '账号或密码不正确' })
      if (row.banned) return sendJson(res, 403, { error: '该账号已被停用，请联系管理员' })
      db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(Date.now(), row.id)
      const token = createSession(row.id)
      return sendJson(res, 200, { token, user: getUserByToken(token) })
    }

    // 需要登录的接口
    const token = getBearer(req)
    const user = getUserByToken(token)

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
      return sendJson(res, 200, { ok: true })
    }

    if (pathname === '/api/auth/me' && req.method === 'GET') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      return sendJson(res, 200, { user })
    }

    if (pathname === '/api/auth/password' && req.method === 'POST') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const b = await readJson(req)
      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id)
      if (!verifyPassword(String(b.oldPassword || ''), row.password_hash)) return sendJson(res, 400, { error: '原密码不正确' })
      const np = String(b.newPassword || '')
      if (np.length < 1) return sendJson(res, 400, { error: '请输入新密码' })
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(np), user.id)
      return sendJson(res, 200, { ok: true })
    }

    if (pathname === '/api/solo/record' && req.method === 'POST') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const b = await readJson(req)
      const net = Math.round(Number(b.net || 0))
      db.prepare('UPDATE users SET hands_played = hands_played + 1, net_chips = net_chips + ?, chips = MAX(0, chips + ?) WHERE id = ?').run(net, net, user.id)
      const updated = db.prepare('SELECT chips, hands_played AS handsPlayed, net_chips AS netChips FROM users WHERE id = ?').get(user.id)
      db.prepare(
        'INSERT INTO match_hands (source, room_code, user_id, ts, players_json, board_json, net_json, pot_total, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run('solo', null, user.id, Date.now(), JSON.stringify(b.players || []), JSON.stringify(b.board || []), JSON.stringify({ hero: net }), Math.round(Number(b.pot || 0)), String(b.summary || '').slice(0, 200))
      return sendJson(res, 200, { ok: true, chips: updated?.chips, handsPlayed: updated?.handsPlayed, netChips: updated?.netChips })
    }

    // ───────── 云端个人数据同步（跨设备登录自动恢复全部记录） ─────────
    if (pathname === '/api/sync/all' && req.method === 'GET') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const handsRows = db.prepare('SELECT id, payload_json FROM user_hands WHERE user_id = ? ORDER BY ts DESC LIMIT 500').all(user.id)
      const drillsRows = db.prepare('SELECT id, payload_json FROM user_drills WHERE user_id = ? ORDER BY ts DESC LIMIT 1000').all(user.id)
      const wrongsRows = db.prepare('SELECT payload_json FROM user_wrongs WHERE user_id = ? ORDER BY ts DESC LIMIT 300').all(user.id)
      const prefsRow = db.prepare('SELECT settings_json, bot_overrides_json FROM user_prefs WHERE user_id = ?').get(user.id)
      return sendJson(res, 200, {
        hands: handsRows.map((r) => ({ ...JSON.parse(r.payload_json), id: r.id })),
        drills: drillsRows.map((r) => ({ ...JSON.parse(r.payload_json), id: r.id })),
        wrongs: wrongsRows.map((r) => JSON.parse(r.payload_json)),
        settings: prefsRow?.settings_json ? JSON.parse(prefsRow.settings_json) : null,
        botOverrides: prefsRow?.bot_overrides_json ? JSON.parse(prefsRow.bot_overrides_json) : null,
      })
    }

    if (pathname === '/api/sync/hands' && req.method === 'POST') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const h = await readJson(req)
      const ts = Number(h.ts || Date.now())
      const payload = JSON.stringify({ ...h, id: undefined, ts })
      const info = db.prepare(
        'INSERT OR IGNORE INTO user_hands (user_id, ts, date, hero_pos, hero_net_bb, flagged, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(user.id, ts, String(h.date || ''), String(h.heroPos || ''), Number(h.heroNetBB || 0), h.flagged ? 1 : 0, payload)
      const row = info.lastInsertRowid ? { id: Number(info.lastInsertRowid) } : db.prepare('SELECT id FROM user_hands WHERE user_id = ? AND ts = ?').get(user.id, ts)
      return sendJson(res, 200, { ok: true, id: row?.id })
    }

    const handPatchMatch = pathname.match(/^\/api\/sync\/hands\/(\d+)$/)
    if (handPatchMatch && req.method === 'PATCH') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const hid = Number(handPatchMatch[1])
      const row = db.prepare('SELECT payload_json FROM user_hands WHERE id = ? AND user_id = ?').get(hid, user.id)
      if (!row) return sendJson(res, 404, { error: '记录不存在' })
      const patch = await readJson(req)
      const cur = JSON.parse(row.payload_json)
      if (Array.isArray(patch.tags)) cur.tags = patch.tags
      if (typeof patch.note === 'string') cur.note = patch.note.slice(0, 1000)
      db.prepare('UPDATE user_hands SET payload_json = ? WHERE id = ? AND user_id = ?').run(JSON.stringify(cur), hid, user.id)
      return sendJson(res, 200, { ok: true })
    }

    if (pathname === '/api/sync/drills' && req.method === 'POST') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const d = await readJson(req)
      const ts = Number(d.ts || Date.now())
      db.prepare(
        'INSERT OR IGNORE INTO user_drills (user_id, ts, date, drill, correct, payload_json) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(user.id, ts, String(d.date || ''), String(d.drill || ''), d.correct ? 1 : 0, JSON.stringify({ ...d, id: undefined, ts }))
      return sendJson(res, 200, { ok: true })
    }

    if (pathname === '/api/sync/wrongs' && req.method === 'PUT') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const w = await readJson(req)
      if (!w.key) return sendJson(res, 400, { error: '缺少 key' })
      db.prepare(
        'INSERT INTO user_wrongs (user_id, item_key, ts, payload_json) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, item_key) DO UPDATE SET ts = excluded.ts, payload_json = excluded.payload_json'
      ).run(user.id, String(w.key), Number(w.ts || Date.now()), JSON.stringify(w))
      return sendJson(res, 200, { ok: true })
    }

    if (pathname === '/api/sync/wrongs' && req.method === 'DELETE') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      db.prepare('DELETE FROM user_wrongs WHERE user_id = ?').run(user.id)
      return sendJson(res, 200, { ok: true })
    }

    const wrongDelMatch = pathname.match(/^\/api\/sync\/wrongs\/(.+)$/)
    if (wrongDelMatch && req.method === 'DELETE') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      db.prepare('DELETE FROM user_wrongs WHERE user_id = ? AND item_key = ?').run(user.id, decodeURIComponent(wrongDelMatch[1]))
      return sendJson(res, 200, { ok: true })
    }

    if (pathname === '/api/sync/prefs' && req.method === 'PUT') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const b = await readJson(req)
      const prev = db.prepare('SELECT settings_json, bot_overrides_json FROM user_prefs WHERE user_id = ?').get(user.id)
      const sj = b.settings !== undefined ? JSON.stringify(b.settings) : prev?.settings_json ?? null
      const bj = b.botOverrides !== undefined ? JSON.stringify(b.botOverrides) : prev?.bot_overrides_json ?? null
      db.prepare(
        'INSERT INTO user_prefs (user_id, settings_json, bot_overrides_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET settings_json = excluded.settings_json, bot_overrides_json = excluded.bot_overrides_json, updated_at = excluded.updated_at'
      ).run(user.id, sj, bj, Date.now())
      return sendJson(res, 200, { ok: true })
    }

    if (pathname === '/api/sync/bulk' && req.method === 'POST') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const b = await readJson(req)
      const hands = Array.isArray(b.hands) ? b.hands.slice(0, 500) : []
      const drills = Array.isArray(b.drills) ? b.drills.slice(0, 1000) : []
      const wrongs = Array.isArray(b.wrongs) ? b.wrongs.slice(0, 300) : []
      const insH = db.prepare('INSERT OR IGNORE INTO user_hands (user_id, ts, date, hero_pos, hero_net_bb, flagged, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
      const insD = db.prepare('INSERT OR IGNORE INTO user_drills (user_id, ts, date, drill, correct, payload_json) VALUES (?, ?, ?, ?, ?, ?)')
      const insW = db.prepare('INSERT OR IGNORE INTO user_wrongs (user_id, item_key, ts, payload_json) VALUES (?, ?, ?, ?)')
      for (const h of hands) insH.run(user.id, Number(h.ts || 0), String(h.date || ''), String(h.heroPos || ''), Number(h.heroNetBB || 0), h.flagged ? 1 : 0, JSON.stringify({ ...h, id: undefined }))
      for (const d of drills) insD.run(user.id, Number(d.ts || 0), String(d.date || ''), String(d.drill || ''), d.correct ? 1 : 0, JSON.stringify({ ...d, id: undefined }))
      for (const w of wrongs) if (w?.key) insW.run(user.id, String(w.key), Number(w.ts || 0), JSON.stringify(w))
      return sendJson(res, 200, { ok: true, imported: { hands: hands.length, drills: drills.length, wrongs: wrongs.length } })
    }

    if (pathname === '/api/sync/all' && req.method === 'DELETE') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      db.prepare('DELETE FROM user_hands WHERE user_id = ?').run(user.id)
      db.prepare('DELETE FROM user_drills WHERE user_id = ?').run(user.id)
      db.prepare('DELETE FROM user_wrongs WHERE user_id = ?').run(user.id)
      return sendJson(res, 200, { ok: true })
    }

    // ───────── 好友房间列表 / 创建 ─────────
    if (pathname === '/api/rooms' && req.method === 'GET') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const rows = db.prepare('SELECT * FROM rooms WHERE is_public = 1 ORDER BY created_at DESC LIMIT 40').all()
      const list = rows.map((row) => {
        const lr = liveRooms.get(row.code)
        return {
          code: row.code,
          name: row.name,
          ownerId: row.owner_id,
          maxSeats: row.max_seats,
          sb: row.sb,
          bb: row.bb,
          buyinBB: row.buyin_bb,
          locked: Boolean(row.pass_hash),
          seated: lr ? lr.seats.filter(Boolean).length : 0,
          online: lr ? new Set([...lr.clients.values()].map((c) => c.user.id)).size : 0,
          playing: Boolean(lr?.hand && !lr.hand.finished),
          createdAt: row.created_at,
        }
      })
      return sendJson(res, 200, { rooms: list })
    }

    if (pathname === '/api/rooms' && req.method === 'POST') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const b = await readJson(req)
      const code = genRoomCode()
      const name = String(b.name || `${user.displayName} 的牌桌`).trim().slice(0, 24)
      const maxSeats = Math.max(2, Math.min(9, Number(b.maxSeats || 6)))
      const bb = Math.max(2, Math.min(200, Number(b.bb || 2)))
      const sb = Math.max(1, Math.floor(bb / 2))
      const buyinBB = Math.max(20, Math.min(500, Number(b.buyinBB || 100)))
      const isPublic = b.isPublic === false ? 0 : 1
      const passHash = b.password ? hashPassword(String(b.password)) : null
      db.prepare(
        'INSERT INTO rooms (code, name, owner_id, max_seats, sb, bb, buyin_bb, fill_bots, reveal_all, is_public, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(code, name, user.id, maxSeats, sb, bb, buyinBB, b.fillBots ? 1 : 0, 1, isPublic, passHash, Date.now())
      const r = getOrLoadRoom(code)
      r.seats[0] = { seat: 0, userId: user.id, name: user.displayName, stack: buyinBB * bb, isBot: false }
      return sendJson(res, 201, { code, name, maxSeats, sb, bb, buyinBB })
    }

    const verifyMatch = pathname.match(/^\/api\/rooms\/([A-Z0-9]{4,8})\/verify$/i)
    if (verifyMatch && req.method === 'POST') {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      const row = db.prepare('SELECT pass_hash FROM rooms WHERE code = ?').get(verifyMatch[1].toUpperCase())
      if (!row) return sendJson(res, 404, { error: '房间不存在' })
      if (!row.pass_hash) return sendJson(res, 200, { ok: true })
      const b = await readJson(req)
      if (!verifyPassword(String(b.password || ''), row.pass_hash)) return sendJson(res, 403, { error: '房间密码不正确' })
      return sendJson(res, 200, { ok: true })
    }

    // ───────── 管理账号专属接口 ─────────
    if (pathname.startsWith('/api/admin/')) {
      if (!user) return sendJson(res, 401, { error: '请先登录' })
      if (user.role !== 'admin') return sendJson(res, 403, { error: '仅管理员账号可访问' })

      if (pathname === '/api/admin/overview' && req.method === 'GET') {
        const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c
        const roomCount = db.prepare('SELECT COUNT(*) AS c FROM rooms').get().c
        const handCount = db.prepare('SELECT COUNT(*) AS c FROM match_hands').get().c
        const msgCount = db.prepare('SELECT COUNT(*) AS c FROM room_messages').get().c
        const onlineUsers = new Set()
        for (const r of liveRooms.values()) for (const c of r.clients.values()) onlineUsers.add(c.user.id)
        return sendJson(res, 200, { userCount, roomCount, handCount, msgCount, onlineCount: onlineUsers.size })
      }

      if (pathname === '/api/admin/users' && req.method === 'GET') {
        const users = db.prepare(
          'SELECT id, username, display_name AS displayName, role, chips, hands_played AS handsPlayed, net_chips AS netChips, banned, created_at AS createdAt, last_login_at AS lastLoginAt FROM users ORDER BY id ASC'
        ).all()
        return sendJson(res, 200, { users })
      }

      if (pathname === '/api/admin/users' && req.method === 'POST') {
        const b = await readJson(req)
        const username = String(b.username || '').trim()
        const password = String(b.password || '')
        const displayName = String(b.displayName || username).trim().slice(0, 16)
        const role = b.role === 'admin' ? 'admin' : 'player'
        const chips = Math.max(0, Math.round(Number(b.chips ?? 2000)))
        if (username.length < 1 || username.length > 24) return sendJson(res, 400, { error: '请输入账号（1~24个字符）' })
        if (password.length < 1) return sendJson(res, 400, { error: '请输入密码' })
        if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return sendJson(res, 409, { error: '账号已存在' })
        db.prepare('INSERT INTO users (username, display_name, password_hash, role, chips, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(username, displayName, hashPassword(password), role, chips, Date.now())
        return sendJson(res, 201, { ok: true })
      }

      const userPatch = pathname.match(/^\/api\/admin\/users\/(\d+)$/)
      if (userPatch && req.method === 'PATCH') {
        const id = Number(userPatch[1])
        const b = await readJson(req)
        if (typeof b.banned === 'boolean') db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(b.banned ? 1 : 0, id)
        if (typeof b.chipsDelta === 'number' && Number.isFinite(b.chipsDelta)) {
          db.prepare('UPDATE users SET chips = MAX(0, chips + ?) WHERE id = ?').run(Math.round(b.chipsDelta), id)
        } else if (typeof b.chips === 'number' && Number.isFinite(b.chips)) {
          db.prepare('UPDATE users SET chips = ? WHERE id = ?').run(Math.max(0, Math.round(b.chips)), id)
        }
        if (b.role === 'admin' || b.role === 'player') db.prepare('UPDATE users SET role = ? WHERE id = ?').run(b.role, id)
        if (typeof b.newPassword === 'string' && b.newPassword.length >= 1) {
          db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(b.newPassword), id)
        }
        if (b.revokeSessions) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id)
        const updated = db.prepare('SELECT chips FROM users WHERE id = ?').get(id)
        return sendJson(res, 200, { ok: true, chips: updated?.chips })
      }

      if (pathname === '/api/admin/rooms' && req.method === 'GET') {
        const rows = db.prepare('SELECT * FROM rooms ORDER BY created_at DESC LIMIT 50').all()
        const rooms = rows.map((row) => {
          const lr = liveRooms.get(row.code)
          return {
            code: row.code, name: row.name, maxSeats: row.max_seats, sb: row.sb, bb: row.bb,
            seated: lr ? lr.seats.filter(Boolean).map((s) => s.name) : [],
            online: lr ? new Set([...lr.clients.values()].map((c) => c.user.id)).size : 0,
            playing: Boolean(lr?.hand && !lr.hand.finished),
            recentMessages: getRoomMessages(row.code).slice(-5),
            createdAt: row.created_at,
          }
        })
        return sendJson(res, 200, { rooms })
      }

      const roomDel = pathname.match(/^\/api\/admin\/rooms\/([A-Z0-9]{4,8})$/i)
      if (roomDel && req.method === 'DELETE') {
        const code = roomDel[1].toUpperCase()
        const lr = liveRooms.get(code)
        if (lr) {
          for (const ws of lr.clients.keys()) try { ws.close() } catch {}
          if (lr.botTimer) clearTimeout(lr.botTimer)
          liveRooms.delete(code)
        }
        db.prepare('DELETE FROM rooms WHERE code = ?').run(code)
        db.prepare('DELETE FROM room_messages WHERE room_code = ?').run(code)
        return sendJson(res, 200, { ok: true })
      }

      if (pathname === '/api/admin/hands' && req.method === 'GET') {
        const rows = db.prepare('SELECT id, source, room_code AS roomCode, user_id AS userId, ts, pot_total AS potTotal, summary FROM match_hands ORDER BY ts DESC LIMIT 100').all()
        return sendJson(res, 200, { hands: rows })
      }
    }

    sendJson(res, 404, { error: 'Not Found' })
  } catch (err) {
    console.error(err)
    sendJson(res, 500, { error: err?.message || '服务异常' })
  }
})

// ───────── WebSocket 实时牌桌与聊天 ─────────
const wss = new WebSocketServer({ noServer: true })

server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url || '/', 'http://127.0.0.1')
  const pathname = u.pathname.replace(/^\/poker/, '')
  if (pathname !== '/ws') { socket.destroy(); return }
  const token = u.searchParams.get('token') || ''
  const code = (u.searchParams.get('room') || '').toUpperCase()
  const user = getUserByToken(token)
  if (!user) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return }
  const room = getOrLoadRoom(code)
  if (!room) { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); socket.destroy(); return }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, room, user)
  })
})

wss.on('connection', (ws, _req, r, user) => {
  r.clients.set(ws, { user })
  r.lastActivity = Date.now()
  ws.send(JSON.stringify({ type: 'chatHistory', messages: getRoomMessages(r.code) }))
  broadcastRoom(r)

  ws.on('message', (raw) => {
    try {
      const m = JSON.parse(String(raw))
      r.lastActivity = Date.now()

      if (m.type === 'chat') {
        const text = String(m.text || '').trim().slice(0, 300)
        if (!text) return
        const ts = Date.now()
        const info = db.prepare(
          'INSERT INTO room_messages (room_code, user_id, display_name, role, text, ts) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(r.code, user.id, user.displayName, user.role, text, ts)
        broadcastChat(r, { id: Number(info.lastInsertRowid), userId: user.id, name: user.displayName, role: user.role, text, ts })
        return
      }

      if (m.type === 'sit') {
        const seat = Number(m.seat)
        if (seat < 0 || seat >= r.maxSeats || r.seats[seat]) return
        // 如果已在别的座位且不在牌局中，先站起
        const prev = r.seats.findIndex((s) => s && s.userId === user.id)
        if (prev >= 0) {
          if (r.hand && !r.hand.finished) return
          r.seats[prev] = null
        }
        r.seats[seat] = { seat, userId: user.id, name: user.displayName, stack: r.buyinBB * r.bb, isBot: false }
        broadcastRoom(r)
        return
      }

      if (m.type === 'stand') {
        if (r.hand && !r.hand.finished) return
        const idx = r.seats.findIndex((s) => s && s.userId === user.id)
        if (idx >= 0) { r.seats[idx] = null; broadcastRoom(r) }
        return
      }

      if (m.type === 'addBot' && (user.id === r.ownerId || user.role === 'admin')) {
        const empty = r.seats.findIndex((s) => s === null)
        if (empty < 0) return
        const name = BOT_NAMES[empty % BOT_NAMES.length]
        r.seats[empty] = { seat: empty, userId: null, name: `${name}(机器人)`, stack: r.buyinBB * r.bb, isBot: true }
        broadcastRoom(r)
        return
      }

      if (m.type === 'removeBots' && (user.id === r.ownerId || user.role === 'admin')) {
        if (r.hand && !r.hand.finished) return
        r.seats = r.seats.map((s) => (s && s.isBot ? null : s))
        broadcastRoom(r)
        return
      }

      if (m.type === 'toggleReveal' && (user.id === r.ownerId || user.role === 'admin')) {
        r.revealAll = !r.revealAll
        db.prepare('UPDATE rooms SET reveal_all = ? WHERE code = ?').run(r.revealAll ? 1 : 0, r.code)
        broadcastRoom(r)
        return
      }

      if (m.type === 'start' || m.type === 'nextHand') {
        if (r.hand && !r.hand.finished) return
        startRoomHand(r)
        return
      }

      if (m.type === 'action' && r.hand && !r.hand.finished) {
        const cur = r.hand.players[r.hand.toAct]
        if (!cur || cur.userId !== user.id) return
        applyAction(r.hand, m.action)
        if (r.hand.finished) onHandFinished(r)
        broadcastRoom(r)
        scheduleBotIfNeeded(r)
        return
      }
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', error: err?.message || '操作失败' }))
    }
  })

  ws.on('close', () => {
    r.clients.delete(ws)
    broadcastRoom(r)
  })
})

server.listen(PORT, HOST, () => {
  console.log(JSON.stringify({ level: 'info', event: 'server_started', url: `http://${HOST}:${PORT}`, db: DB_PATH }))
})
