import { useState } from 'react'
import { db, exportAllData, importAllData } from '../db/db'
import { useAppStore } from '../store/useAppStore'

export function SettingsPage() {
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const resetSettings = useAppStore((s) => s.resetSettings)
  const [msg, setMsg] = useState('')

  const handleExport = async () => {
    const json = await exportAllData()
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `texas-poker-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    setMsg('已导出备份文件')
  }

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const txt = await file.text()
      const res = await importAllData(txt)
      setMsg(`恢复成功：手牌 ${res.hands} 手，训练 ${res.drills} 条，错题 ${res.wrongs} 条`)
    } catch (err) {
      setMsg('导入失败：' + String(err))
    }
    e.target.value = ''
  }

  const clearAll = async () => {
    if (!window.confirm('确定清空全部手牌记录、训练记录和错题本吗？此操作无法撤销。')) return
    await Promise.all([db.hands.clear(), db.drills.clear(), db.wrongs.clear()])
    setMsg('已清空本地数据')
  }

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-5 pb-10 space-y-6">
      <h1 className="text-xl sm:text-2xl font-semibold">设置与数据</h1>

      <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] divide-y divide-white/[0.06] text-sm">
        <label className="flex items-center justify-between px-4 py-3.5 cursor-pointer">
          <div>
            <div className="text-stone-100">四色扑克牌</div>
            <div className="text-xs text-stone-400">黑桃黑 / 红桃红 / 方块蓝 / 梅花绿，更容易看清花色</div>
          </div>
          <input
            type="checkbox"
            checked={settings.fourColor}
            onChange={(e) => updateSettings({ fourColor: e.target.checked })}
            className="w-5 h-5 accent-amber-400"
          />
        </label>

        <label className="flex items-center justify-between px-4 py-3.5 cursor-pointer">
          <div>
            <div className="text-stone-100">牌桌与刷题音效</div>
            <div className="text-xs text-stone-400">兼容 iPhone Safari，也可随时点顶部喇叭图标静音</div>
          </div>
          <input
            type="checkbox"
            checked={settings.sound}
            onChange={(e) => updateSettings({ sound: e.target.checked })}
            className="w-5 h-5 accent-amber-400"
          />
        </label>

        <label className="flex items-center justify-between px-4 py-3.5 cursor-pointer">
          <div>
            <div className="text-stone-100">实战实时计算辅助</div>
            <div className="text-xs text-stone-400">轮到你时显示胜率、底池赔率与 +EV 计算过程</div>
          </div>
          <input
            type="checkbox"
            checked={settings.showAdvisor}
            onChange={(e) => updateSettings({ showAdvisor: e.target.checked })}
            className="w-5 h-5 accent-amber-400"
          />
        </label>

        <div className="flex items-center justify-between px-4 py-3.5 gap-3">
          <div>
            <div className="text-stone-100">对手行动节奏</div>
            <div className="text-xs text-stone-400">刷手牌可以调到“快”</div>
          </div>
          <div className="flex gap-1">
            {([
              { id: 'fast', label: '快' },
              { id: 'normal', label: '正常' },
              { id: 'slow', label: '慢' },
            ] as const).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => updateSettings({ animSpeed: s.id })}
                className={`px-3 py-1.5 rounded text-xs cursor-pointer ${
                  settings.animSpeed === s.id ? 'bg-amber-400 text-[#101c16] font-semibold' : 'bg-white/[0.06] text-stone-300'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-4 space-y-3">
        <div className="text-sm font-medium text-stone-200">本地数据备份（防浏览器清缓存丢失）</div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#101c16] text-xs font-semibold cursor-pointer"
          >
            导出 JSON 备份
          </button>
          <label className="px-4 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.12] text-stone-200 text-xs cursor-pointer">
            导入备份文件
            <input type="file" accept="application/json" onChange={handleImport} className="hidden" />
          </label>
          <button
            type="button"
            onClick={resetSettings}
            className="px-4 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-stone-300 text-xs cursor-pointer"
          >
            恢复默认设置
          </button>
          <button
            type="button"
            onClick={clearAll}
            className="px-4 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-xs cursor-pointer"
          >
            清空全部记录
          </button>
        </div>
        {msg && <p className="text-xs text-emerald-300">{msg}</p>}
      </div>
    </div>
  )
}
