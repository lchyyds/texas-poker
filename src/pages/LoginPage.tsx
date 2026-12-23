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
  return {
    username: `p${Math.floor(100 + Math.random() * 900)}`,
    password: `${Math.floor(1000 + Math.random() * 9000)}`,
  }
}

export function LoginPage() {
  const setAuth = useAppStore((s) => s.setAuth)
  const saved = loadSaved()
  const [mode, setMode] = useState<'login' | 'register'>('login')

  // 登录与注册状态彻底隔离，切换页签不再串数据
  const [loginUser, setLoginUser] = useState(saved.username)
  const [loginPass, setLoginPass] = useState(saved.password)
  const [regUser, setRegUser] = useState('')
  const [regPass, setRegPass] = useState('')
  const [regNick, setRegNick] = useState('')

  const [remember, setRemember] = useState(saved.remember)
  const [showLoginPwd, setShowLoginPwd] = useState(false)
  const [showRegPwd, setShowRegPwd] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const switchMode = (next: 'login' | 'register') => {
    setMode(next)
    setError('')
    if (next === 'register' && !regUser) {
      const def = makeSimpleAccount()
      setRegUser(def.username)
      setRegPass(def.password)
      setShowRegPwd(true)
    }
  }

  const fillRandom = () => {
    const def = makeSimpleAccount()
    setRegUser(def.username)
    setRegPass(def.password)
    setError('')
  }

  const username = mode === 'login' ? loginUser : regUser
  const password = mode === 'login' ? loginPass : regPass
  const showPwd = mode === 'login' ? showLoginPwd : showRegPwd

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
          body: mode === 'login' ? { username: u, password } : { username: u, password, displayName: regNick.trim() || u },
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
    <div className="relative min-h-dvh w-full flex items-center justify-center overflow-y-auto bg-[#0b0c0b]">
      <img
        src={lobbyBg}
        alt=""
        aria-hidden="true"
        className="fixed inset-0 w-full h-full object-cover object-[70%_center] opacity-45"
      />
      {/* 柔和暗角增强文字对比度，尤其保护右侧“显示/隐藏”按钮可读性 */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 75% 70% at 50% 48%, rgba(8,9,8,0.82) 0%, rgba(8,9,8,0.92) 70%, rgba(8,9,8,0.96) 100%)',
        }}
      />

      <div className="relative z-10 w-full max-w-md px-6 sm:px-8 py-10 space-y-7">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5 text-[var(--gold-bright)] text-xs tracking-[0.24em]">
            <span className="text-base leading-none">♠</span>
            <span>黑桃练习室</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl text-[#f7f3ea] font-normal leading-tight">
            {mode === 'login' ? '登录入座' : '快速注册'}
          </h1>
          <p className="text-xs text-stone-300/90 leading-relaxed max-w-[24rem]">
            支持短号、纯数字或中文账号，无复杂密码要求。
            <br />
            牌局与复盘数据自动保存至云端，换设备登录即同步。
          </p>
        </div>

        <div className="flex items-center justify-between border-b border-white/15 text-sm">
          <div className="flex gap-6">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`relative min-h-[44px] px-1 flex items-center cursor-pointer transition ${mode === 'login' ? 'text-[#f6e3b9] font-medium' : 'text-stone-300/80 hover:text-white'}`}
            >
              账号登录
              {mode === 'login' && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`relative min-h-[44px] px-1 flex items-center cursor-pointer transition ${mode === 'register' ? 'text-[#f6e3b9] font-medium' : 'text-stone-300/80 hover:text-white'}`}
            >
              注册新号
              {mode === 'register' && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
            </button>
          </div>
          {mode === 'register' && (
            <button
              type="button"
              onClick={fillRandom}
              className="min-h-[44px] px-2 flex items-center text-xs text-[var(--gold-bright)] hover:text-white cursor-pointer"
            >
              换一组默认
            </button>
          )}
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-1">
            <label className="text-xs text-stone-300">账号</label>
            <input
              type="text"
              required
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              onChange={(e) => (mode === 'login' ? setLoginUser(e.target.value) : setRegUser(e.target.value))}
              placeholder="任意短账号都可以"
              className="w-full bg-transparent border-b border-white/30 focus:border-[var(--gold)] py-2.5 text-base sm:text-sm text-[#f7f3ea] placeholder:text-stone-400/65 outline-none transition"
            />
          </div>

          {mode === 'register' && (
            <div className="space-y-1">
              <label className="text-xs text-stone-300">昵称（选填）</label>
              <input
                type="text"
                maxLength={16}
                value={regNick}
                onChange={(e) => setRegNick(e.target.value)}
                placeholder="留空则默认使用账号名"
                className="w-full bg-transparent border-b border-white/30 focus:border-[var(--gold)] py-2.5 text-base sm:text-sm text-[#f7f3ea] placeholder:text-stone-400/65 outline-none transition"
              />
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-xs text-stone-300">密码</label>
              <button
                type="button"
                onClick={() => (mode === 'login' ? setShowLoginPwd((v) => !v) : setShowRegPwd((v) => !v))}
                className="min-h-[36px] px-2 -mr-2 flex items-center text-xs text-stone-200 hover:text-[var(--gold-bright)] cursor-pointer"
              >
                {showPwd ? '隐藏' : '显示'}
              </button>
            </div>
            <input
              type={showPwd ? 'text' : 'password'}
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              autoCapitalize="none"
              autoCorrect="off"
              value={password}
              onChange={(e) => (mode === 'login' ? setLoginPass(e.target.value) : setRegPass(e.target.value))}
              placeholder="任意简单密码都可以"
              className="w-full bg-transparent border-b border-white/30 focus:border-[var(--gold)] py-2.5 text-base sm:text-sm text-[#f7f3ea] placeholder:text-stone-400/65 outline-none transition"
            />
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-2.5 min-h-[36px] text-xs text-stone-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="w-4 h-4 accent-[#d4b06a]"
              />
              <span>记住账号和密码（仅存本机浏览器）</span>
            </label>
            <p className="text-[11px] text-stone-400/80 pl-6">
              提醒：勿使用邮箱或银行卡常用密码。
            </p>
          </div>

          {error && <p className="text-xs text-rose-300">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="btn-gold w-full h-12 rounded-full text-sm font-semibold tracking-[0.14em] cursor-pointer disabled:opacity-50"
          >
            {loading ? '请稍候…' : mode === 'login' ? '登 录' : '注册并进入'}
          </button>
        </form>
      </div>
    </div>
  )
}
