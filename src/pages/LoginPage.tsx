import { useState } from 'react'
import lobbyBg from '../assets/art/lobby-bg.jpg'
import { api, type UserInfo } from '../api/client'
import { useAppStore } from '../store/useAppStore'

export function LoginPage() {
  const setAuth = useAppStore((s) => s.setAuth)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await api<{ token: string; user: UserInfo }>(
        mode === 'login' ? '/auth/login' : '/auth/register',
        {
          method: 'POST',
          body: mode === 'login' ? { username, password } : { username, password, displayName: displayName || username },
        },
      )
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
            {mode === 'login' ? '登录入座' : '注册玩家账号'}
          </h1>
          <p className="text-xs text-stone-400 leading-relaxed">
            登录后可进行人机练习、好友联机对战、房间实时聊天与战绩记录。管理员账号登录后可进入管理间。
          </p>
        </div>

        {/* 简洁下划线切换 */}
        <div className="flex gap-7 border-b hairline text-sm">
          <button
            type="button"
            onClick={() => { setMode('login'); setError('') }}
            className={`relative pb-2.5 cursor-pointer transition ${mode === 'login' ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-200'}`}
          >
            账号登录
            {mode === 'login' && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError('') }}
            className={`relative pb-2.5 cursor-pointer transition ${mode === 'register' ? 'text-[#f6e3b9] font-medium' : 'text-stone-400 hover:text-stone-200'}`}
          >
            注册新号
            {mode === 'register' && <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[var(--gold)]" />}
          </button>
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
              placeholder="字母、数字或下划线（3~20位）"
              className="w-full bg-transparent border-b border-white/25 focus:border-[var(--gold)] py-2.5 text-sm text-[#f7f3ea] placeholder:text-stone-600 outline-none transition"
            />
          </div>

          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="text-[11px] tracking-[0.14em] text-stone-400">牌桌昵称</label>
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
            <label className="text-[11px] tracking-[0.14em] text-stone-400">密码</label>
            <input
              type="password"
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 6 位"
              className="w-full bg-transparent border-b border-white/25 focus:border-[var(--gold)] py-2.5 text-sm text-[#f7f3ea] placeholder:text-stone-600 outline-none transition"
            />
          </div>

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
