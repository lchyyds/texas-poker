import { useState } from 'react'
import lobbyBg from '../assets/art/lobby-bg.jpg'
import { api, type UserInfo } from '../api/client'
import { useAppStore } from '../store/useAppStore'

const REMEMBER_KEY = 'poker-remember-login-v1'

function loadSaved(): { username: string; password: string; remember: boolean } {
  try {
    const raw = localStorage.getItem(REMEMBER_KEY)
    if (!raw) return { username: '', password: '', remember: true }
    const d = JSON.parse(raw)
    return { username: String(d.username || ''), password: String(d.password || ''), remember: d.remember !== false }
  } catch {
    return { username: '', password: '', remember: true }
  }
}

function makeSimpleAccount() {
  const num = Math.floor(100 + Math.random() * 900)
  return { username: `p${num}`, password: `${Math.floor(1000 + Math.random() * 9000)}` }
}

export function LoginPage() {
  const setAuth = useAppStore((s) => s.setAuth)
  const saved = loadSaved()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState(saved.username)
  const [password, setPassword] = useState(saved.password)
  const [displayName, setDisplayName] = useState('')
  const [remember, setRemember] = useState(saved.remember)
  const [showPwd, setShowPwd] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const switchMode = (next: 'login' | 'register') => {
    setMode(next)
    setError('')
    setShowPwd(next === 'register')
    if (next === 'register' && (!username || !password)) {
      const def = makeSimpleAccount()
      setUsername((u) => u || def.username)
      setPassword((p) => p || def.password)
      setDisplayName((n) => n || def.username)
    }
  }

  const fillRandom = () => {
    const def = makeSimpleAccount()
    setUsername(def.username)
    setPassword(def.password)
    setDisplayName(def.username)
    setError('')
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const u = username.trim()
      const res = await api<{ token: string; user: UserInfo }>(
        mode === 'login' ? '/auth/login' : '/auth/register',
        {
          method: 'POST',
          body: mode === 'login' ? { username: u, password } : { username: u, password, displayName: displayName.trim() || u },
        },
      )
      try {
        if (remember) localStorage.setItem(REMEMBER_KEY, JSON.stringify({ username: u, password, remember: true }))
        else localStorage.removeItem(REMEMBER_KEY)
      } catch {}
      setAuth(res.token, res.user)
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative min-h-dvh w-full flex items-center justify-center overflow-hidden bg-[#0b0c0b]">
      <img
        src={lobbyBg}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover object-[70%_center] opacity-55"
      />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(100deg, rgba(10,11,10,0.92) 0%, rgba(10,11,10,0.78) 55%, rgba(10,11,10,0.58) 100%)',
        }}
      />

      <div className="relative z-10 w-full max-w-md px-6 sm:px-8 py-10 space-y-8">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5 text-[var(--gold-bright)] text-xs tracking-[0.24em]">
            <span className="text-base leading-none">♠</span>
            <span>黑桃练习室</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl text-[#f7f3ea] font-normal leading-tight">
            {mode === 'login' ? '登录入座' : '快速注册'}
          </h1>
          <p className="text-xs text-stone-400 leading-relaxed">
            账号密码无复杂限制，短号、中文、纯数字都可以，支持记住账号密码一键登录。
          </p>
        </div>

        <div className="flex items-center justify-between border-b hairline text-sm">
          <div className="flex gap-7">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`relative pb-2.5 cursor-pointer transition ${mode === 'login' ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-200'}`}
            >
              账号登录
              {mode === 'login' && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`relative pb-2.5 cursor-pointer transition ${mode === 'register' ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-200'}`}
            >
              注册新号
              {mode === 'register' && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
            </button>
          </div>
          {mode === 'register' && (
            <button type="button" onClick={fillRandom} className="text-xs text-[var(--gold-bright)] hover:underline pb-2 cursor-pointer">
              换一组默认
            </button>
          )}
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-1.5">
            <label className="text-[11px] tracking-[0.14em] text-stone-400">账号</label>
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="任意短账号都可以"
              className="w-full bg-transparent border-b border-white/25 focus:border-[var(--gold)] py-2.5 text-sm text-[#f7f3ea] placeholder:text-stone-600 outline-none transition"
            />
          </div>

          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="text-[11px] tracking-[0.14em] text-stone-400">昵称（可不填，默认同账号）</label>
              <input
                type="text"
                maxLength={16}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="显示在牌桌与聊天里的名字"
                className="w-full bg-transparent border-b border-white/25 focus:border-[var(--gold)] py-2.5 text-sm text-[#f7f3ea] placeholder:text-stone-600 outline-none transition"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] tracking-[0.14em] text-stone-400">密码</label>
              <button type="button" onClick={() => setShowPwd((v) => !v)} className="text-[11px] text-stone-400 hover:text-[var(--gold-bright)] cursor-pointer">
                {showPwd ? '隐藏' : '显示'}
              </button>
            </div>
            <input
              type={showPwd ? 'text' : 'password'}
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="任意简单密码都可以"
              className="w-full bg-transparent border-b border-white/25 focus:border-[var(--gold)] py-2.5 text-sm text-[#f7f3ea] placeholder:text-stone-600 outline-none transition"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="w-4 h-4 accent-[#d4b06a]"
            />
            <span>记住账号和密码（仅保存在本机浏览器）</span>
          </label>

          {error && <p className="text-xs text-rose-300">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="btn-gold w-full py-3.5 rounded-full text-sm font-semibold tracking-[0.14em] cursor-pointer disabled:opacity-50"
          >
            {loading ? '请稍候…' : mode === 'login' ? '登 录' : '注册并进入'}
          </button>
        </form>
      </div>
    </div>
  )
}
