import { useEffect, useRef, useState } from 'react'
import {
  client,
  type MajorEventItem,
  type MajorEventLevel,
} from '../api/client'
import { navigate } from '../lib/router'

const AUTOPLAY_MS = 5500

const LEVEL_CLASS: Record<MajorEventLevel, string> = {
  safety: 'is-safety',
  group_warning: 'is-warning',
  milestone: 'is-milestone',
}

function formatExpiry(iso: string | null): string {
  if (!iso) return '未设置'
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return '未设置'
  return new Date(t).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

function itemKey(it: MajorEventItem): string {
  return `${it.type}:${it.id}`
}

export function MajorEventBanner({ items }: { items: MajorEventItem[] }) {
  const count = items.length
  const signature = items.map((it) => `${itemKey(it)}:${it.level}`).join('|')

  const [nav, setNav] = useState<{ sig: string; index: number }>({
    sig: signature,
    index: 0,
  })
  const [paused, setPaused] = useState(false)
  const [open, setOpen] = useState(false)
  const [allItems, setAllItems] = useState<MajorEventItem[]>([])
  const [allHint, setAllHint] = useState<string | null>(null)
  const [allLoading, setAllLoading] = useState(false)
  const [allError, setAllError] = useState('')
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const requestSeq = useRef(0)

  const current = count > 0 ? (nav.sig === signature ? Math.min(nav.index, count - 1) : 0) : 0

  const goTo = (next: number) => {
    if (count <= 0) return
    const wrapped = ((next % count) + count) % count
    setNav({ sig: signature, index: wrapped })
  }

  // 自动纵向切换：5.5 秒一次，悬停/聚焦/弹窗打开时暂停
  useEffect(() => {
    if (paused || open || count <= 1) return
    const timer = window.setInterval(() => {
      setNav((prev) => {
        const base = prev.sig === signature ? prev.index : 0
        return { sig: signature, index: (base + 1) % count }
      })
    }, AUTOPLAY_MS)
    return () => window.clearInterval(timer)
  }, [paused, open, count, signature])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    closeRef.current?.focus()
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  const openAll = () => {
    const seq = ++requestSeq.current
    setOpen(true)
    setAllError('')
    setAllLoading(true)
    setAllItems([])
    setAllHint(null)
    client
      .majorEvents({ all: true })
      .then((r) => {
        if (seq !== requestSeq.current) return
        setAllItems(r.items)
        setAllHint(r.loginHint)
      })
      .catch((e: unknown) => {
        if (seq !== requestSeq.current) return
        setAllError(e instanceof Error ? e.message : '加载全部条目失败')
      })
      .finally(() => {
        if (seq === requestSeq.current) setAllLoading(false)
      })
  }

  const goDetail = (href: string) => {
    setOpen(false)
    navigate(href)
  }

  if (count === 0) return null
  const item = items[current] ?? items[0]

  return (
    <>
      <div
        className={`major-event-bar ${LEVEL_CLASS[item.level]}`}
        role="region"
        aria-label="重大事件与核安全警示"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="major-event-lead">
          <span className="major-event-badge">
            <i aria-hidden="true" />
            重大事件
          </span>
          <span className="major-event-level">{item.levelLabel}</span>
        </div>

        <div className="major-event-viewport">
          <ul
            className="major-event-track"
            style={{ transform: `translateY(-${current * 100}%)` }}
          >
            {items.map((it, i) => (
              <li
                key={itemKey(it)}
                className={`major-event-slide${i === current ? ' is-active' : ''}`}
                aria-hidden={i !== current}
              >
                <a
                  className="major-event-link"
                  href={it.href}
                  tabIndex={i === current ? 0 : -1}
                  title={`${it.title} — ${it.summary}`}
                  onClick={(e) => {
                    e.preventDefault()
                    goDetail(it.href)
                  }}
                >
                  <span className="major-event-title">{it.title}</span>
                  <span className="major-event-summary">{it.summary}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div className="major-event-ctrl">
          <span className="major-event-counter" aria-live="polite">
            {current + 1} / {count}
          </span>
          <button
            type="button"
            className="major-event-nav"
            onClick={() => goTo(current - 1)}
            aria-label="上一条"
          >
            上一条
          </button>
          <button
            type="button"
            className="major-event-nav"
            onClick={() => goTo(current + 1)}
            aria-label="下一条"
          >
            下一条
          </button>
          <button type="button" className="major-event-all" onClick={openAll}>
            查看全部
          </button>
        </div>
      </div>

      {open && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOpen(false)
          }}
        >
          <div
            className="modal wide major-event-modal"
            role="dialog"
            aria-modal="true"
            aria-label="全部重大事件与核安全警示"
          >
            <div className="major-event-modal-head">
              <div>
                <h3>重大事件与核安全警示</h3>
                <p className="major-event-modal-note">
                  按核安全警示、集团共性预警、重大里程碑优先排序；已过期、未置顶或非已发布条目不在此显示。
                </p>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="btn btn-outline"
                onClick={() => setOpen(false)}
              >
                关闭
              </button>
            </div>

            {allLoading && <p className="hint">正在加载全部条目…</p>}
            {!allLoading && allError && (
              <p className="hint" role="alert">
                {allError}
              </p>
            )}
            {!allLoading && !allError && allItems.length === 0 && (
              <p className="hint">当前没有生效中的重大事件。</p>
            )}
            {!allLoading && !allError && allItems.length > 0 && (
              <ul className="major-event-modal-list">
                {allItems.map((it) => (
                  <li
                    key={itemKey(it)}
                    className={`major-event-modal-item ${LEVEL_CLASS[it.level]}`}
                  >
                    <button
                      type="button"
                      className="major-event-modal-btn"
                      onClick={() => goDetail(it.href)}
                    >
                      <span className="major-event-modal-tag">{it.levelLabel}</span>
                      <span className="major-event-modal-main">
                        <strong>{it.title}</strong>
                        <span>{it.summary}</span>
                      </span>
                      <span className="major-event-modal-meta">
                        <span>{it.visibility === 'internal' ? '仅内部登录可见' : '全站公开'}</span>
                        <span>到期 {formatExpiry(it.expiresAt)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!allLoading && !allError && allHint && (
              <p className="hint major-event-modal-hint">{allHint}</p>
            )}
          </div>
        </div>
      )}
    </>
  )
}
