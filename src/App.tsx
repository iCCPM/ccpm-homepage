import { useEffect, useMemo, useRef, useState } from 'react'
import {
  client,
  type AuthStatus,
  type Bootstrap,
  type GlobalUnitsResponse,
  type MajorEventItem,
  type Metric,
  type SessionUser,
} from './api/client'
import { MajorEventBanner } from './components/MajorEventBanner'
import { ModuleEntry } from './components/ModuleEntry'
import { SoftLink } from './components/ProvenanceNote'
import { navigate, usePath } from './lib/router'
import {
  CriticalChainModule,
  ExperienceModule,
  HotModule,
  NewsModule,
  TopicsModule,
} from './modules/ContentModules'
import { CostModule } from './modules/CostModule'
import { DomesticModule } from './modules/DomesticModule'
import { GlobalModule } from './modules/GlobalModule'
import { HualongModule } from './modules/HualongModule'
import { PlansModule } from './modules/PlansModule'
import { PageBody } from './pages/SubPages'
import { ReportsModule } from './pages/ReportsPage'

const PAGE_TITLE: Record<string, string> = {
  '/metrics': '建设指标说明',
  '/units/global': '全球核电态势',
  '/plans': '核电发展规划',
  '/knowledge/peers': '同行动态',
  '/projects/hualong': '项目群进展监控',
  '/projects/schedule-benchmark': '进度计划对标',
  '/units/domestic': '三代核电进度对标',
  '/projects/reactor-benchmark': '堆型工程量对标',
  '/cost': '造价偏差分析',
  '/reports': '行业与对标报告',
  '/topics': '先进建造技术',
  '/knowledge/experience': '经验反馈与实践',
  '/methodology/three-principles': '三平三高三优',
  '/ccpm': '关键链方法 (CCPM)',
  '/contribute': '投稿与审核',
  '/hot': '热门内容',
  '/admin': '管理后台',
}

interface NavSubItem {
  id: string
  label: string
  desc: string
  href: string
}

interface ChapterDef {
  id: string
  num: string
  label: string
  items: NavSubItem[]
}

const CHAPTERS: ChapterDef[] = [
  {
    id: 'sec-overview',
    num: '01',
    label: '行业态势与规划',
    items: [
      { id: 'global', label: '全球核电态势', desc: '3D 态势球体与全球在运/在建分布', href: '/units/global' },
      { id: 'plans', label: '核电发展规划', desc: '全球 / 中国 / 中广核规划预测与历史实绩', href: '/plans' },
      { id: 'peers', label: '同行动态', desc: '停复工、里程碑与工期创优快讯', href: '/knowledge/peers' },
    ],
  },
  {
    id: 'sec-progress',
    num: '02',
    label: '进度对标与监控',
    items: [
      { id: 'hualong', label: '项目群进展监控', desc: '红黄绿发烧图、里程碑与进展报告导出', href: '/projects/hualong' },
      { id: 'schedule', label: '进度计划对标', desc: '多计划总工期、里程碑与关键路径对照及 CCPM360 直达', href: '/projects/schedule-benchmark' },
      { id: 'domestic', label: '三代核电进度对标', desc: 'FCD → COD 商运红榜与在建对标', href: '/units/domestic' },
      { id: 'reactor', label: '堆型工程量对标', desc: '各三代核电堆型土建、安装、调试实物工程量对标', href: '/projects/reactor-benchmark' },
    ],
  },
  {
    id: 'sec-knowledge',
    num: '03',
    label: '造价与智库成果',
    items: [
      { id: 'cost', label: '造价偏差分析', desc: '授权四象限散点与双优区监控', href: '/cost' },
      { id: 'reports', label: '行业与对标报告', desc: '全球趋势、三代前景与施工/堆型对标研报', href: '/reports' },
      { id: 'topics', label: '先进建造技术', desc: '开顶法、模块化等 4 阶段工艺图谱', href: '/topics' },
      { id: 'experience', label: '经验反馈与实践', desc: '良好实践、现场问题与做法沉淀', href: '/knowledge/experience' },
    ],
  },
  {
    id: 'sec-collab',
    num: '04',
    label: '方法论与协同',
    items: [
      { id: 'three-principles', label: '三平三高三优', desc: '高质量开工建设投产、三平施工与成熟度评估成果', href: '/methodology/three-principles' },
      { id: 'ccpm', label: '关键链方法 (CCPM)', desc: 'CCPM 缓冲管理与系统联调入口', href: '/ccpm' },
      { id: 'contribute', label: '投稿与审核', desc: '投稿起草、状态追踪与先审后发', href: '/contribute' },
    ],
  },
]

const SEARCH_CHIPS = [
  { label: '进度计划对标', href: '/projects/schedule-benchmark' },
  { label: '华龙一号', href: '/projects/hualong' },
  { label: '堆型对标', href: '/projects/reactor-benchmark' },
  { label: '开顶法', href: '/topics' },
  { label: 'FCD', href: '/units/domestic' },
  { label: '关键链', href: '/ccpm' },
] as const

interface WatchUnitItem {
  id: string
  name: string
  zone: 'green' | 'yellow' | 'red'
  stage: string
  completionPct: number
  varianceDays: number
}

interface WatchStats {
  green: number
  yellow: number
  red: number
  focusUnits: WatchUnitItem[]
}

const DEFAULT_WATCH_STATS: WatchStats = {
  green: 3,
  yellow: 3,
  red: 2,
  focusUnits: [
    {
      id: 'hp-ot-1',
      name: '示例其他型号 · 机组戊',
      zone: 'red',
      stage: '调试',
      completionPct: 81,
      varianceDays: 50,
    },
    {
      id: 'hp-10-3',
      name: '示例华龙 1.0 · 机组己',
      zone: 'yellow',
      stage: '安装',
      completionPct: 46,
      varianceDays: 90,
    },
  ],
}

function resolvePageLabel(path: string): string {
  if (PAGE_TITLE[path]) return PAGE_TITLE[path]
  if (path.startsWith('/topics/')) return '先进建造技术详情'
  if (path.startsWith('/knowledge/experience/')) return '经验反馈与实践详情'
  if (path.startsWith('/knowledge/peers/')) return '同行动态详情'
  if (path.startsWith('/reports/')) return '行业与对标报告详情'
  return '子页'
}

function isNavHrefActive(navHref: string, currentPath: string): boolean {
  return currentPath === navHref || currentPath.startsWith(`${navHref}/`)
}

function resolveChapterId(path: string): string | null {
  if (
    path === '/metrics' ||
    path === '/units/global' ||
    path === '/plans' ||
    path === '/knowledge/peers' ||
    path.startsWith('/knowledge/peers/')
  ) {
    return 'sec-overview'
  }
  if (
    path === '/projects/hualong' ||
    path.startsWith('/projects/hualong/') ||
    path === '/projects/schedule-benchmark' ||
    path === '/units/domestic' ||
    path === '/projects/reactor-benchmark'
  ) {
    return 'sec-progress'
  }
  if (
    path === '/cost' ||
    path === '/reports' ||
    path.startsWith('/reports/') ||
    path === '/topics' ||
    path.startsWith('/topics/') ||
    path === '/knowledge/experience' ||
    path.startsWith('/knowledge/experience/')
  ) {
    return 'sec-knowledge'
  }
  if (
    path === '/methodology/three-principles' ||
    path === '/ccpm' ||
    path === '/contribute' ||
    path === '/hot'
  ) {
    return 'sec-collab'
  }
  return null
}

function resolveChapterLabel(path: string): string {
  const chapterId = resolveChapterId(path)
  const chapter = CHAPTERS.find((c) => c.id === chapterId)
  if (chapter) return chapter.label
  if (path === '/admin') return '系统治理'
  return '业务工作区'
}

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function GlobalNav({
  home,
  path,
  activeChapter,
  watchStats,
  onHomeChapter,
}: {
  home: boolean
  path: string
  activeChapter: string
  watchStats: WatchStats
  onHomeChapter: (id: string) => void
}) {
  const currentChapterId = home ? activeChapter : resolveChapterId(path)
  return (
    <>
      <div className="chapter-links">
        {CHAPTERS.map((ch) => (
          <div key={ch.id} className="chapter-item">
            <a
              href={home ? `#${ch.id}` : `/#${ch.id}`}
              className={`chapter-link${currentChapterId === ch.id ? ' active' : ''}`}
              aria-haspopup="menu"
              onClick={(e) => {
                e.preventDefault()
                if (home) {
                  onHomeChapter(ch.id)
                  scrollToSection(ch.id)
                } else {
                  navigate(`/#${ch.id}`)
                }
              }}
            >
              <span className="ch-num">{ch.num}</span>
              <span>{ch.label}</span>
              <svg className="ch-caret" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path
                  d="M3 4.5L6 7.5L9 4.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </a>
            <div className="chapter-dropdown" role="menu" aria-label={`${ch.label}子菜单`}>
              <div className="chapter-dropdown-panel">
                {ch.items.map((sub) => (
                  <a
                    key={sub.id}
                    role="menuitem"
                    href={sub.href}
                    className={`chapter-dropdown-link${!home && isNavHrefActive(sub.href, path) ? ' active' : ''}`}
                    onClick={(e) => {
                      e.preventDefault()
                      e.currentTarget.blur()
                      client.recentVisit(sub.href).catch(() => undefined)
                      navigate(sub.href)
                    }}
                  >
                    <span className="chapter-dropdown-copy">
                      <span className="chapter-dropdown-title">{sub.label}</span>
                      <span className="chapter-dropdown-desc">{sub.desc}</span>
                    </span>
                    <span className="chapter-dropdown-arrow" aria-hidden="true">
                      →
                    </span>
                  </a>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="chapter-nav-actions" aria-label="高频直达入口">
        <a
          href="/projects/hualong"
          className={`nav-monitor-pill${!home && isNavHrefActive('/projects/hualong', path) ? ' is-active' : ''}`}
          onClick={(e) => {
            e.preventDefault()
            client.recentVisit('/projects/hualong').catch(() => undefined)
            navigate('/projects/hualong')
          }}
        >
          <span
            className={`nav-status-dot${watchStats.red > 0 ? ' is-red' : watchStats.yellow > 0 ? ' is-amber' : ' is-green'}`}
            aria-hidden="true"
          />
          <span>在建项目群监控</span>
          {(watchStats.red > 0 || watchStats.yellow > 0) && (
            <span className="nav-monitor-badge">
              {watchStats.red > 0 ? `红区 ${watchStats.red}` : `黄区 ${watchStats.yellow}`}
            </span>
          )}
        </a>
        <a
          href="/contribute"
          className={`nav-util-pill${!home && isNavHrefActive('/contribute', path) ? ' is-active' : ''}`}
          onClick={(e) => {
            e.preventDefault()
            client.recentVisit('/contribute').catch(() => undefined)
            navigate('/contribute')
          }}
        >
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M11.5 2.5L13.5 4.5L5.5 12.5H3.5V10.5L11.5 2.5Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          <span>投稿 / 审核</span>
        </a>
      </div>
    </>
  )
}

function sendVisitBeacon(route: string, activeSeconds: number) {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return
    const clamped = Math.min(300, Math.max(1, Math.round(activeSeconds)))
    const payload = new Blob([JSON.stringify({ route, activeSeconds: clamped })], {
      type: 'application/json',
    })
    navigator.sendBeacon('/api/analytics/visit', payload)
  } catch {
    // Gracefully silent when beacon or endpoint is unavailable
  }
}

export default function App() {
  const path = usePath()
  const [boot, setBoot] = useState<Bootstrap | null>(null)
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [metrics, setMetrics] = useState<Metric[]>([])
  const [global, setGlobal] = useState<GlobalUnitsResponse | null>(null)
  const [user, setUser] = useState<SessionUser | null>(null)
  const [majorEvents, setMajorEvents] = useState<MajorEventItem[]>([])
  const [watchStats, setWatchStats] = useState<WatchStats>(DEFAULT_WATCH_STATS)
  const [search, setSearch] = useState('')
  const [loginOpen, setLoginOpen] = useState(false)
  const [activeChapter, setActiveChapter] = useState<string>('sec-overview')
  const [showTop, setShowTop] = useState(false)

  const refresh = async () => {
    const [b, a, m, g, me, major] = await Promise.all([
      client.bootstrap(),
      client.authStatus(),
      client.metrics(),
      client.globalUnits(),
      client.me(),
      client.majorEvents().catch(() => ({ items: [] as MajorEventItem[] })),
    ])
    setBoot(b)
    setAuth(a)
    setMetrics(m.metrics)
    setGlobal(g)
    setUser(me.user)
    setMajorEvents(Array.isArray(major.items) ? major.items : [])
    if (b.site.groupVi) {
      const root = document.documentElement
      root.style.setProperty('--navy', b.site.groupVi.navy)
      root.style.setProperty('--green', b.site.groupVi.green)
      root.style.setProperty('--blue', b.site.groupVi.blue)
      root.style.setProperty('--gray', b.site.groupVi.gray)
      root.style.setProperty('--white', b.site.groupVi.white)
    }

    // Non-blocking live Hualong fleet zone computation for the Executive Watch Strip
    Promise.all([
      client.hualong('hpr10').catch(() => null),
      client.hualong('hpr20').catch(() => null),
      client.hualong('other').catch(() => null),
    ])
      .then((groups) => {
        const allItems = groups.flatMap((r) => (r ? r.items : []))
        if (allItems.length === 0) return
        const inBuild = allItems.filter((p) => !String(p.stage || '').includes('商运'))
        const pool = inBuild.length > 0 ? inBuild : allItems
        let green = 0
        let yellow = 0
        let red = 0
        const focusCandidates: WatchUnitItem[] = []
        for (const p of pool) {
          const att = String(p.attention || 'normal')
          const zone: 'green' | 'yellow' | 'red' =
            att === 'alert' ? 'red' : att === 'watch' ? 'yellow' : 'green'
          if (zone === 'green') green += 1
          else if (zone === 'yellow') yellow += 1
          else red += 1
          if (zone !== 'green') {
            focusCandidates.push({
              id: String(p.id || ''),
              name: String(p.name || '示例机组'),
              zone,
              stage: String(p.stage || '在建'),
              completionPct: Number(p.completionPct ?? 0),
              varianceDays: Number(p.varianceDays ?? 0),
            })
          }
        }
        focusCandidates.sort((x, y) => {
          const rank = (z: 'green' | 'yellow' | 'red') => (z === 'red' ? 0 : z === 'yellow' ? 1 : 2)
          if (rank(x.zone) !== rank(y.zone)) return rank(x.zone) - rank(y.zone)
          return y.varianceDays - x.varianceDays
        })
        setWatchStats({
          green,
          yellow,
          red,
          focusUnits:
            focusCandidates.length > 0
              ? focusCandidates.slice(0, 2)
              : DEFAULT_WATCH_STATS.focusUnits,
        })
      })
      .catch(() => undefined)
  }

  useEffect(() => {
    refresh().catch(console.error)
  }, [])

  // SPA 路由切回首页时同步刷新重大事件通告条（从后台调整/关闭后返回首页无需手动刷新）
  const initialMajorPathRef = useRef(path)
  useEffect(() => {
    if (path !== '/') {
      // 离开首页即清空旧通告，避免返回时闪现过期/已关闭的旧条目
      setMajorEvents([])
      return
    }
    // 首次挂载已由 refresh() 拉取，避免重复请求
    if (initialMajorPathRef.current === '/') {
      initialMajorPathRef.current = ''
      return
    }
    let cancelled = false
    client
      .majorEvents()
      .then((res) => {
        if (!cancelled) setMajorEvents(Array.isArray(res.items) ? res.items : [])
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [path])

  // Lightweight active-dwell telemetry (tracks visible time only, capped at 300s)
  useEffect(() => {
    let accumulatedMs = 0
    let visibleSince: number | null =
      document.visibilityState === 'visible' ? Date.now() : null

    const flush = () => {
      if (visibleSince !== null) {
        accumulatedMs += Math.max(0, Date.now() - visibleSince)
        visibleSince = null
      }
      if (accumulatedMs < 500) {
        accumulatedMs = 0
        return
      }
      const seconds = Math.min(300, Math.max(1, Math.round(accumulatedMs / 1000)))
      accumulatedMs = 0
      sendVisitBeacon(path, seconds)
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flush()
      } else if (document.visibilityState === 'visible') {
        visibleSince = Date.now()
      }
    }

    const onPageHide = () => {
      flush()
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', onPageHide)
      flush()
    }
  }, [path])

  useEffect(() => {
    if (!boot) return
    const page =
      PAGE_TITLE[path] ||
      (path.startsWith('/topics/')
        ? '先进建造技术'
        : path.startsWith('/knowledge/experience/')
          ? '经验反馈与实践'
          : path.startsWith('/knowledge/peers/')
            ? '同行动态'
            : path.startsWith('/reports/')
              ? '行业与对标报告'
              : '')
    document.title = page ? `${page} · ${boot.site.name}` : boot.site.name
  }, [boot, path])

  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 600)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!loginOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLoginOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [loginOpen])

  // Track active macro chapter on scroll when on homepage
  useEffect(() => {
    if (path !== '/') return
    const hash = window.location.hash
    if (hash) {
      requestAnimationFrame(() => document.querySelector(hash)?.scrollIntoView())
    }
    const onScroll = () => {
      if (window.scrollY < 160) {
        setActiveChapter('sec-overview')
        return
      }
      let current = 'sec-overview'
      for (const ch of CHAPTERS) {
        const el = document.getElementById(ch.id)
        if (!el) continue
        if (el.getBoundingClientRect().top <= 140) {
          current = ch.id
        }
      }
      setActiveChapter(current)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [boot, path])

  const lockedMetricDefs = useMemo(
    () =>
      [
        ['hualong_focus', '华龙一号重点项目', '权限受限', false],
        ['progress_watch', '进度关注', '内部权限', true],
        ['pending_review', '待审核内容', '审核工作流', false],
      ] as const,
    [],
  )

  const onSearch = () => {
    const q = search.trim()
    if (!q) return
    const qLower = q.toLowerCase()
    const hit = (boot?.nav || []).find((n) => n.label.includes(q))
    if (hit) {
      navigate(hit.href)
      return
    }
    if (q.includes('进度计划') || qLower.includes('schedule')) navigate('/projects/schedule-benchmark')
    else if (q.includes('堆型') || q.includes('工程量')) navigate('/projects/reactor-benchmark')
    else if (
      q.includes('三平') ||
      q.includes('三高') ||
      q.includes('三优') ||
      q.includes('方法论') ||
      q.includes('成熟度')
    ) {
      navigate('/methodology/three-principles')
    } else if (q.includes('华龙') || qLower.includes('hpr')) navigate('/projects/hualong')
    else if (q.includes('专题') || q.includes('开顶') || q.includes('模块化')) navigate('/topics')
    else if (qLower.includes('fcd') || qLower.includes('cod') || q.includes('红榜') || q.includes('国内')) {
      navigate('/units/domestic')
    } else if (q.includes('关键链') || qLower.includes('ccpm')) navigate('/ccpm')
    else if (q.includes('经验')) navigate('/knowledge/experience')
    else if (q.includes('新闻') || q.includes('同行')) navigate('/knowledge/peers')
    else if (q.includes('报告') || q.includes('研报')) navigate('/reports')
    else if (q.includes('造价')) navigate('/cost')
    else if (q.includes('规划')) navigate('/plans')
    else if (q.includes('指标')) navigate('/metrics')
    else if (q.includes('热门')) navigate('/hot')
    else if (q.includes('机组') || q.includes('全球')) navigate('/units/global')
    else navigate('/knowledge/experience')
  }

  const scrollToTarget = (id: string, fallbackId?: string) => {
    const target =
      document.getElementById(id) || (fallbackId ? document.getElementById(fallbackId) : null)
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const renderIdentityControls = (compactButtons = false) => {
    const btnSize = compactButtons ? ' btn-sm' : ''
    return (
      <div className="header-actions">
        <label className="identity-select">
          <span>演示身份</span>
          <select
            value={user?.role || ''}
            aria-label="演示身份"
            onChange={(e) => {
              const role = e.target.value
              if (!role) {
                client.logout().then(() => {
                  setUser(null)
                  return refresh()
                })
                return
              }
              client
                .demoLogin(role)
                .then(() => refresh())
                .catch(() => refresh())
            }}
          >
            <option value="">未登录</option>
            {(auth?.identities || []).map((i) => (
              <option key={i.role} value={i.role}>
                {i.displayName}
              </option>
            ))}
          </select>
        </label>
        <span className="role-pill">{user ? user.displayName.replace('示例·', '') : '未登录'}</span>
        {user ? (
          <button
            type="button"
            className={`btn btn-outline${btnSize}`}
            onClick={() =>
              client.logout().then(() => {
                setUser(null)
                return refresh()
              })
            }
          >
            退出登录
          </button>
        ) : (
          <button
            type="button"
            className={`btn btn-outline${btnSize}`}
            onClick={() => setLoginOpen(true)}
          >
            登录（模拟）
          </button>
        )}
        {user?.permissions.includes('admin:enter') && (
          <button
            type="button"
            className={`btn ${path === '/admin' ? 'btn-primary' : 'btn-outline'}${btnSize}`}
            onClick={() => navigate('/admin')}
          >
            管理后台
          </button>
        )}
      </div>
    )
  }

  if (!boot) {
    return <div className="boot-loading">正在连接本地服务…</div>
  }

  const home = path === '/'
  const currentPageLabel = resolvePageLabel(path)
  const currentChapterLabel = resolveChapterLabel(path)

  return (
    <div className="app-root">
      <div className="proto-banner">
        {boot.site.exampleBanner} · 批次 {boot.site.snapshotBatch} ｜ 集团封闭局域网业务门户（颜色为可替换 Token，未使用官方标志）
      </div>

      {home ? (
        <>
          <header className="site-header">
            <div className="header-top shell-pad">
              <div className="brand-reserve-box">
                <span className="logo-dash">LOGO</span>
                <span>品牌标识预留区</span>
                <span className="example-pill">待接入</span>
              </div>
              {renderIdentityControls(false)}
            </div>

            <div className="hero-intro shell-pad">
              <div className="hero-copy">
                <p className="hero-kicker">集团内网 · 业务工作区门户</p>
                <h1>{boot.site.name}</h1>
                <p className="hero-sub">{boot.site.subtitle}</p>
                <div className="hero-ctas">
                  <SoftLink
                    className="btn btn-solid"
                    href={boot.ccpm.url}
                    configured={boot.ccpm.configured}
                  >
                    进入关键链系统
                  </SoftLink>
                  <a
                    className="btn btn-outline hero-secondary"
                    href="#global"
                    onClick={(e) => {
                      e.preventDefault()
                      scrollToTarget('global')
                    }}
                  >
                    查看全球态势
                  </a>
                  <a
                    className="hero-light-link"
                    href="/methodology/three-principles"
                    onClick={(e) => {
                      e.preventDefault()
                      client.recentVisit('/methodology/three-principles').catch(() => undefined)
                      navigate('/methodology/three-principles')
                    }}
                  >
                    三平三高三优方法论与成果 →
                  </a>
                </div>
              </div>

              <div className="search-card">
                <div className="search-card-row">
                  <input
                    className="input search"
                    placeholder="搜索机组、项目、经验、内容，例如：开顶法"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onSearch()
                    }}
                    aria-label="搜索"
                  />
                  <button type="button" className="btn btn-solid" onClick={onSearch}>
                    搜索
                  </button>
                </div>
                <div className="search-chips" aria-label="快捷检索">
                  <span className="search-chips-label">快捷检索：</span>
                  {SEARCH_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      className="chip-btn"
                      onClick={() => {
                        setSearch(chip.label)
                        navigate(chip.href)
                      }}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                <div className="search-footer">
                  <span>
                    数据截止日期 <strong>{boot.site.dataAsOf}</strong> 示例
                  </span>
                  <span>示例搜索 · 定位至对应模块</span>
                </div>
              </div>
            </div>
          </header>

          <nav className="chapter-nav" aria-label="主导航">
            <div className="chapter-nav-inner shell-pad">
              <GlobalNav
                home
                path={path}
                activeChapter={activeChapter}
                watchStats={watchStats}
                onHomeChapter={setActiveChapter}
              />
            </div>
          </nav>

          <main className="home-bands">
            {/* Section 01: Industry Landscape & Planning (Light Mist Band) */}
            <section className="band-light" id="sec-overview" aria-label="行业态势与规划">
              <div className="workspace">
                <div className="chapter-head">
                  <div>
                    <p className="section-kicker">SECTION 01 · INDUSTRY LANDSCAPE &amp; PLANNING</p>
                    <h2>行业态势与规划</h2>
                    <p className="chapter-desc">
                      汇聚全球核电态势、中长期发展规划与同行动态 · 六项核心指标均为示例数据
                    </p>
                  </div>
                  <ModuleEntry href="/metrics" label="查看建设指标说明" />
                </div>

                <MajorEventBanner items={majorEvents} />

                <section className="overview" id="home" aria-label="建设指标">
                  <section className="metrics-row hero-metrics" aria-label="态势摘要指标">
                    {metrics.map((m) => (
                      <article
                        key={m.id}
                        className={`metric-card hero-metric${
                          m.id === 'progress_watch' ? ' is-red' : ''
                        }`}
                      >
                        <h3>{m.label}</h3>
                        <p className="metric-value">{m.value}</p>
                        <p
                          className="metric-prov"
                          title={`${m.provenance.sourceLabel} · ${m.provenance.口径}`}
                        >
                          {m.provenance.sourceLabel} · 截止 {m.provenance.updatedAt}
                          {m.provenance.isExample ? ' · 示例数据' : ''}
                        </p>
                      </article>
                    ))}
                    {lockedMetricDefs
                      .filter(([id]) => !metrics.some((m) => m.id === id))
                      .map(([id, label, scopeText, isRed]) => (
                        <article
                          key={id}
                          className={`metric-card hero-metric metric-locked${isRed ? ' is-red' : ''}`}
                        >
                          <h3>{label}</h3>
                          <p className="metric-value">—</p>
                          <div className="metric-prov metric-prov-locked">
                            <span>{scopeText}</span>
                            <button
                              type="button"
                              className="kpi-login-btn"
                              onClick={() => setLoginOpen(true)}
                            >
                              登录后查看 →
                            </button>
                          </div>
                        </article>
                      ))}
                  </section>

                  <div className="watch-strip" aria-label="集团在建项目群进展速览">
                    <div className="watch-strip-left">
                      <span className="watch-strip-title">集团在建项目群进展速览</span>
                      <div className="watch-pills">
                        <span className="pill-green">
                          <i />
                          绿区正常 {watchStats.green} 台
                        </span>
                        <span className="pill-amber">
                          <i />
                          黄区预警 {watchStats.yellow} 台
                        </span>
                        <span className="pill-red">
                          <i />
                          红区关注 {watchStats.red} 台
                        </span>
                      </div>
                    </div>

                    <div className="watch-strip-mid">
                      {watchStats.focusUnits.map((unit) => (
                        <button
                          key={unit.id}
                          type="button"
                          className="focus-unit-chip"
                          onClick={() => scrollToTarget('fever-chart-panel', 'hualong')}
                        >
                          <span
                            className="focus-dot"
                            style={{
                              background: unit.zone === 'red' ? '#b42318' : '#c47a12',
                            }}
                          />
                          <span>
                            {unit.name} · {unit.zone === 'red' ? '红区' : '黄区'} · {unit.stage}{' '}
                            {unit.completionPct}%
                          </span>
                        </button>
                      ))}
                    </div>

                    <div className="watch-strip-right">
                      <a
                        className="link-action"
                        href="#hualong"
                        onClick={(e) => {
                          e.preventDefault()
                          scrollToTarget('fever-chart-panel', 'hualong')
                        }}
                      >
                        直达进展监控图 ↓
                      </a>
                      <ModuleEntry href="/projects/hualong" label="进入项目群全景监控" />
                    </div>
                  </div>
                </section>

                <GlobalModule
                  data={global}
                  embedded
                  compact
                  action={
                    <a
                      className="module-entry link-action"
                      href="/global-nuclear-globe/index.html?mode=standalone"
                    >
                      查看全部全球机组 →
                    </a>
                  }
                />
                <PlansModule
                  compact
                  action={<ModuleEntry href="/plans" label="查看核电发展规划" />}
                />
                <NewsModule
                  user={user}
                  compact
                  action={<ModuleEntry href="/knowledge/peers" label="查看全部同行动态" />}
                />
              </div>
            </section>

            {/* Section 02: Schedule Benchmarking & Monitoring (Pure White Band) */}
            <section className="band-white" id="sec-progress" aria-label="进度对标与监控">
              <div className="workspace">
                <div className="chapter-head">
                  <div>
                    <p className="section-kicker">SECTION 02 · SCHEDULE BENCHMARKING &amp; MONITORING</p>
                    <h2>进度对标与监控</h2>
                    <p className="chapter-desc">
                      项目群进展监控、多计划进度对标、三代核电商运工期红榜与堆型工程量对标
                    </p>
                  </div>
                </div>

                <HualongModule
                  compact
                  action={<ModuleEntry href="/projects/hualong" label="查看全部华龙项目群" />}
                />
                <div className="rb-entry-bar sb-entry-bar">
                  <div className="rb-entry-copy">
                    <span className="rb-entry-kicker">SCHEDULE BENCHMARK</span>
                    <strong>进度计划对标</strong>
                    <p>
                      智库只读概览与多计划对标 · 总工期与分阶段耗时、FCD+X 月关键里程碑时间轴、关键路径工作对照及明细导出，点击直达 CCPM360 查看详细计划
                    </p>
                  </div>
                  <a
                    className="rb-entry-btn sb-entry-btn"
                    href="/projects/schedule-benchmark"
                    onClick={(e) => {
                      e.preventDefault()
                      client.recentVisit('/projects/schedule-benchmark').catch(() => undefined)
                      navigate('/projects/schedule-benchmark')
                    }}
                  >
                    进入进度计划对标 →
                  </a>
                </div>
                <DomesticModule
                  compact
                  action={<ModuleEntry href="/units/domestic" label="查看全部三代核电进度对标" />}
                />
                <div className="rb-entry-bar">
                  <div className="rb-entry-copy">
                    <span className="rb-entry-kicker">REACTOR BENCHMARK</span>
                    <strong>堆型工程量对标</strong>
                    <p>
                      各三代核电堆型土建、安装、调试实物工程量可视化对标 · 安全壳等比例轮廓、五大核心指标归一化雷达、分专业横向条形图与明细表导出
                    </p>
                  </div>
                  <a
                    className="rb-entry-btn"
                    href="/projects/reactor-benchmark"
                    onClick={(e) => {
                      e.preventDefault()
                      client.recentVisit('/projects/reactor-benchmark').catch(() => undefined)
                      navigate('/projects/reactor-benchmark')
                    }}
                  >
                    查看堆型工程量对标 →
                  </a>
                </div>
              </div>
            </section>

            {/* Section 03: Cost & Think-Tank Outputs (Light Mist Band) */}
            <section className="band-light" id="sec-knowledge" aria-label="造价与智库成果">
              <div className="workspace">
                <div className="chapter-head">
                  <div>
                    <p className="section-kicker">SECTION 03 · COST &amp; THINK-TANK OUTPUTS</p>
                    <h2>造价与智库成果</h2>
                    <p className="chapter-desc">
                      投资概算权限隔离管控、行业与对标研报、先进建造技术专题与一线经验反馈实践
                    </p>
                  </div>
                </div>

                <CostModule
                  user={user}
                  compact
                  action={<ModuleEntry href="/cost" label="查看完整造价偏差分析" />}
                />
                <ReportsModule user={user} compact />
                <TopicsModule
                  compact
                  action={<ModuleEntry href="/topics" label="查看先进建造技术" />}
                />
                <ExperienceModule
                  user={user}
                  compact
                  action={<ModuleEntry href="/knowledge/experience" label="查看全部经验反馈与实践" />}
                />
              </div>
            </section>

            {/* Section 04: Methodology & Collaboration (Pure White Band) */}
            <section className="band-white" id="sec-collab" aria-label="方法论与协同">
              <div className="workspace">
                <div className="chapter-head">
                  <div>
                    <p className="section-kicker">SECTION 04 · METHODOLOGY &amp; COLLABORATION</p>
                    <h2>方法论与协同</h2>
                    <p className="chapter-desc">
                      三平三高三优方法论、关键链管理方法、投稿审核规范与热门内容排行
                    </p>
                  </div>
                </div>

                <div className="tp-home-card" aria-label="三平三高三优方法论与成果专题导览">
                  <div className="tp-home-copy">
                    <div className="tp-home-eyebrow">
                      <span className="tp-home-kicker">METHODOLOGY</span>
                      <span className="tp-home-chip">三平三高三优</span>
                    </div>
                    <p className="tp-home-desc">
                      「三高 × 三平 → 三优」九维架构：交互架构图与落地抓手、5 大门禁准备成熟度评估成果（制度 PDF + 成熟度计算表）、正面标杆 vs 反面警示案例。
                    </p>
                    <div className="tp-home-pills" aria-hidden="true">
                      <span>高质量开工 · 建设 · 投产</span>
                      <span>平衡 · 平顺 · 平稳施工</span>
                      <span>综合 · 系统 · 整体创优</span>
                    </div>
                  </div>
                  <a
                    className="tp-home-cta"
                    href="/methodology/three-principles"
                    onClick={(e) => {
                      e.preventDefault()
                      client.recentVisit('/methodology/three-principles').catch(() => undefined)
                      navigate('/methodology/three-principles')
                    }}
                  >
                    查看方法论与成果专题 →
                  </a>
                </div>

                <CriticalChainModule
                  ccpm={boot.ccpm}
                  compact
                  action={<ModuleEntry href="/ccpm" label="查看关键链方法全文" />}
                />

                <section className="module" id="contribute">
                  <div className="module-head">
                    <div>
                      <h2>内容投稿与讨论</h2>
                    </div>
                    <div className="module-head-side module-head-side-row">
                      <span className="module-helper">首页只提供说明和入口</span>
                      <ModuleEntry href="/contribute" label="查看投稿与审核说明" />
                      <div className="example-banner">示例数据，非生产数据</div>
                    </div>
                  </div>
                  <div className="panel pad contribute-summary-card">
                    <p>
                      首页不提供点赞和评论。登录后请到经验反馈或同行动态的完整详情页互动。投稿、审核和发布在投稿与审核页或管理后台完成。评论须审核发布后才公开。
                    </p>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => navigate('/contribute')}
                    >
                      进入投稿与审核
                    </button>
                  </div>
                </section>
                <HotModule
                  compact
                  action={<ModuleEntry href="/hot" label="查看全部热门内容" />}
                />
              </div>
            </section>
          </main>
        </>
      ) : (
        <>
          <header className="sub-topbar">
            <div className="sub-topbar-inner shell-pad">
              <a
                className="brand-link"
                href="/"
                onClick={(e) => {
                  e.preventDefault()
                  navigate('/')
                }}
              >
                <span className="logo-dash">LOGO</span>
                <span className="brand-title">{boot.site.name}</span>
              </a>

              <GlobalNav
                home={false}
                path={path}
                activeChapter={activeChapter}
                watchStats={watchStats}
                onHomeChapter={setActiveChapter}
              />
            </div>
          </header>

          <div className="subpage-bar-wrap">
            <div className="subpage-bar shell-pad">
              <div className="subpage-trail">
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault()
                    navigate('/')
                  }}
                >
                  ← 返回首页
                </a>
                <span className="subpage-sep">/</span>
                <span className="subpage-chapter">{currentChapterLabel}</span>
                <span className="subpage-sep">/</span>
                <strong>{currentPageLabel}</strong>
              </div>
              <div className="subpage-bar-right">
                <span className="example-banner">{boot.site.exampleBanner}</span>
                {renderIdentityControls(true)}
              </div>
            </div>
          </div>

          <main className="workspace subpage">
            <PageBody
              path={path}
              metrics={metrics}
              global={global}
              user={user}
              ccpm={boot.ccpm}
              onLogin={() => setLoginOpen(true)}
            />
          </main>
        </>
      )}

      <footer className="site-footer" id="assumptions">
        <div className="footer-grid shell-pad">
          <div>
            <h3>系统链接</h3>
            <p>项目进度台账（待接入）</p>
            <p>造价管理系统（待接入）</p>
            <p>知识库（待接入）</p>
            <p>权限申请（待接入）</p>
            <p className="footer-quick-links">
              <a
                href="/metrics"
                onClick={(e) => {
                  e.preventDefault()
                  navigate('/metrics')
                }}
              >
                建设指标说明
              </a>
              <span>·</span>
              <a
                href="/hot"
                onClick={(e) => {
                  e.preventDefault()
                  navigate('/hot')
                }}
              >
                热门内容
              </a>
            </p>
          </div>
          <div>
            <h3>数据来源与联调说明</h3>
            <p>示例数据集（非生产数据），数据截止：{boot.site.dataAsOf}（示例）</p>
            <p>
              本机联调入口：{boot.ccpm.url || '未配置'}（打开 CCPM360 当前首页）
            </p>
            <p>{boot.ccpm.officialLabel || '集团内网正式地址待接入'}</p>
          </div>
          <div>
            <h3>联系方式</h3>
            <p>负责部门：待接入</p>
            <p>联系人：待接入</p>
            <p>电话 / 邮箱：待接入</p>
          </div>
        </div>
        <div className="footer-note">
          <div className="shell-pad">
            核电建设管理智库 · 红榜仅列已商运机组，口径为 FCD 到 COD。全球工期按开工至首次并网。未授权时服务端不下发造价明细。原型页面仅用于评审布局与交互，不代表正式系统功能与集团品牌规范。
          </div>
        </div>
      </footer>

      {showTop && (
        <button
          type="button"
          className="back-top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          回顶
        </button>
      )}

      {loginOpen && auth && (
        <div className="modal-backdrop" onClick={() => setLoginOpen(false)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="示例身份登录"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>示例身份登录</h3>
            <p className="hint">{auth.notice}</p>
            {!auth.demoAuthEnabled ? (
              <p>示例鉴权已关闭。</p>
            ) : (
              <div className="identity-grid">
                {auth.identities.map((i) => (
                  <button
                    key={i.role}
                    type="button"
                    className="btn btn-outline"
                    onClick={() =>
                      client
                        .demoLogin(i.role)
                        .then(() => {
                          setLoginOpen(false)
                          refresh()
                        })
                        .catch(() => refresh())
                    }
                  >
                    <strong>{i.displayName}</strong>
                    <span>{i.note}</span>
                  </button>
                ))}
              </div>
            )}
            <p className="hint">SSO：{auth.sso.label}</p>
          </div>
        </div>
      )}
    </div>
  )
}
