import { useState } from 'react'
import { ArrowRight, Check, Eye, EyeOff, LockKeyhole, RefreshCw, ShieldCheck, UserRound } from 'lucide-react'
import { Brand } from '../components/Brand'
import tablePhoto from '../assets/art/spade-table.webp'
import './login.css'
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

  const registering = mode === 'register'

  return (
    <main className="auth-page">
      <div className="auth-scene">
        <img className="auth-photo" src={tablePhoto} alt="" fetchPriority="high" />
        <Brand />
        <div className="auth-caption">
          <p className="eyebrow">Texas Hold’em</p>
          <p className="font-display">每一手，都有章法。</p>
        </div>
      </div>

      <section className="auth-side" aria-labelledby="auth-title">
        <div className="auth-content">
          <div className="auth-heading">
            <h1 id="auth-title" className="font-display">{registering ? '创建账号' : '欢迎回来'}</h1>
            <p>{registering ? '账号可用中文、数字或字母，密码可自定义。' : '登录后，牌局与复盘记录将自动同步。'}</p>
          </div>
          <form onSubmit={submit} className="auth-form">
            <div>
              <div className="auth-label">
                <label htmlFor="account">账号</label>
                {registering && (
                  <button type="button" className="auth-random" onClick={fillRandom}>
                    <RefreshCw size={14} /> 换一组账号和密码
                  </button>
                )}
              </div>
              <div className="auth-input">
                <UserRound size={19} />
                <input
                  id="account"
                  type="text"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => (registering ? setRegUser(e.target.value) : setLoginUser(e.target.value))}
                  placeholder="请输入账号"
                />
              </div>
            </div>

            {registering && (
              <div>
                <label className="auth-label" htmlFor="nickname">昵称 <span>（选填）</span></label>
                <div className="auth-input">
                  <UserRound size={19} />
                  <input
                    id="nickname"
                    type="text"
                    autoComplete="nickname"
                    maxLength={16}
                    value={regNick}
                    onChange={(e) => setRegNick(e.target.value)}
                    placeholder="留空则使用账号名"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="password" className="auth-label">密码</label>
              <div className="auth-input">
                <LockKeyhole size={18} />
                <input
                  id="password"
                  type={showPwd ? 'text' : 'password'}
                  required
                  autoComplete={registering ? 'new-password' : 'current-password'}
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={password}
                  onChange={(e) => (registering ? setRegPass(e.target.value) : setLoginPass(e.target.value))}
                  placeholder={registering ? '请设置独立密码' : '请输入密码'}
                />
                <button
                  type="button"
                  className="auth-reveal"
                  aria-label={showPwd ? '隐藏密码' : '显示密码'}
                  title={showPwd ? '隐藏密码' : '显示密码'}
                  onClick={() => (registering ? setShowRegPwd((v) => !v) : setShowLoginPwd((v) => !v))}
                >
                  {showPwd ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </div>
            </div>

            <label className="auth-remember">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              <Check size={16} aria-hidden="true" />
              在本机记住账号和密码
            </label>
            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            <button type="submit" disabled={loading} className="auth-submit btn-gold disabled:opacity-50">
              {loading ? '请稍候…' : registering ? '注册并进入' : '登录入座'}
              {!loading && <ArrowRight size={19} />}
            </button>
          </form>
          <div className="auth-alternate">
            {registering ? '已有账号？' : '还没有账号？'}
            <button type="button" disabled={loading} onClick={() => switchMode(registering ? 'login' : 'register')}>
              {registering ? '返回登录' : '立即注册'}
            </button>
          </div>
        </div>
        <p className="auth-note">
          <ShieldCheck size={15} />
          请勿使用邮箱或银行卡的常用密码
        </p>
      </section>
    </main>
  )
}
