import { useEffect, useMemo, useState } from 'react'
import { client, type Bootstrap, type GlobalUnitsResponse, type Metric, type SessionUser } from '../api/client'
import {
  CriticalChainModule,
  ExperienceModule,
  HotModule,
  NewsDetailPage,
  NewsModule,
  PracticeDetailPage,
  TopicDetailPage,
  TopicsModule,
} from '../modules/ContentModules'
import { CostModule } from '../modules/CostModule'
import { DomesticModule } from '../modules/DomesticModule'
import { GlobalModule } from '../modules/GlobalModule'
import { HualongModule } from '../modules/HualongModule'
import { PlansModule } from '../modules/PlansModule'
import { navigate } from '../lib/router'
import { AdminPage } from './AdminPage'
import { ReactorBenchmarkPage } from './ReactorBenchmarkPage'
import { ScheduleBenchmarkPage } from './ScheduleBenchmarkPage'
import { ThreePrinciplesPage } from './ThreePrinciplesPage'
import { ReportDetailPage, ReportsPage } from './ReportsPage'

/* ============================================================================
 * 1. MetricsPage (/metrics) — Visual-First Option B
 * ========================================================================== */

interface MetricBlueprint {
  id: string
  label: string
  unit: string
  accent: string
  scopeLabel: string
  scopeKind: 'public' | 'auth' | 'review'
  permCode: string
  defaultMeaning: string
}

const METRIC_BLUEPRINTS: MetricBlueprint[] = [
  {
    id: 'global_total',
    label: '全球纳入机组',
    unit: '台',
    accent: '#1f5fbf',
    scopeLabel: '全角色公开 · metrics:public',
    scopeKind: 'public',
    permCode: 'metrics:public',
    defaultMeaning: '统计全球数据库纳入追踪的全部核电机组总台数，覆盖四种全生命周期状态。',
  },
  {
    id: 'global_operating',
    label: '在运机组',
    unit: '台',
    accent: '#1f7a4d',
    scopeLabel: '全角色公开 · metrics:public',
    scopeKind: 'public',
    permCode: 'metrics:public',
    defaultMeaning: '当前处于商业运行状态的机组数量，作为国内商运红榜与全球在运占比基数。',
  },
  {
    id: 'domestic_construction',
    label: '国内在建',
    unit: '台',
    accent: '#2563a6',
    scopeLabel: '全角色公开 · metrics:public',
    scopeKind: 'public',
    permCode: 'metrics:public',
    defaultMeaning: '处于土建至并网前在建状态的国内机组；在建仅计截至数据日已持续月数，不作最终工期。',
  },
  {
    id: 'hualong_focus',
    label: '华龙一号重点项目',
    unit: '项',
    accent: '#0b2545',
    scopeLabel: '需华龙指标权限 · metrics:hualong',
    scopeKind: 'auth',
    permCode: 'metrics:hualong',
    defaultMeaning: '纳入华龙项目群专项监控的 1.0 与 2.0 重点机组项目数，与「其他机组」分组隔离。',
  },
  {
    id: 'progress_watch',
    label: '进度关注',
    unit: '项',
    accent: '#b42318',
    scopeLabel: '需进度关注权限 · metrics:progress_watch',
    scopeKind: 'auth',
    permCode: 'metrics:progress_watch',
    defaultMeaning: '处于黄区预警或红区关注的重点项目总数，用于提示关键路径偏差与缓冲消耗风险。',
  },
  {
    id: 'pending_review',
    label: '待审核内容',
    unit: '条',
    accent: '#d97706',
    scopeLabel: '仅内容审核 · metrics:pending_review',
    scopeKind: 'review',
    permCode: 'metrics:pending_review',
    defaultMeaning: '汇总待审核的经验反馈、同行新闻与评论条目总数，严格限制仅内容审核角色可见。',
  },
]

function MetricFormulaSvg({ id, value }: { id: string; value?: number | string }) {
  if (id === 'global_total') {
    return (
      <svg viewBox="0 0 360 56" width="100%" style={{ display: 'block' }} role="img" aria-label="全球纳入机组四类状态占比">
        <rect x="0" y="6" width="176" height="14" rx="3" fill="#2f8f62" />
        <rect x="178" y="6" width="88" height="14" fill="#2f6fdb" />
        <rect x="268" y="6" width="44" height="14" fill="#3d8fa8" />
        <rect x="314" y="6" width="46" height="14" rx="3" fill="#8a9199" />
        <text x="0" y="34" fontSize="10.5" fontWeight="700" fill="#1f7a4d">在运</text>
        <text x="52" y="34" fontSize="10.5" fontWeight="700" fill="#1f5fbf">在建</text>
        <text x="104" y="34" fontSize="10.5" fontWeight="700" fill="#3d8fa8">已建未商运</text>
        <text x="184" y="34" fontSize="10.5" fontWeight="700" fill="#5a6570">退役</text>
        <rect x="0" y="40" width="154" height="16" rx="4" fill="#eef3f8" />
        <text x="77" y="51.5" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0b2545">
          开工 ━━▶ 首次并网
        </text>
      </svg>
    )
  }
  if (id === 'global_operating') {
    return (
      <svg viewBox="0 0 360 56" width="100%" style={{ display: 'block' }} role="img" aria-label="在运机组占比环形仪">
        <circle cx="28" cy="28" r="20" fill="none" stroke="#e4eaf0" strokeWidth="7" />
        <circle
          cx="28"
          cy="28"
          r="20"
          fill="none"
          stroke="#1f7a4d"
          strokeWidth="7"
          strokeDasharray="62.8 125.6"
          transform="rotate(-90 28 28)"
        />
        <text x="28" y="32" textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#1f7a4d">
          在运
        </text>
        <rect x="64" y="8" width="132" height="20" rx="10" fill="#e3f3eb" />
        <text x="130" y="21.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1f7a4d">
          status = operating
        </text>
        <text x="64" y="45" fontSize="11" fill="#5a6570">
          红榜仅纳入商运且同时具备 FCD / COD 机组
        </text>
      </svg>
    )
  }
  if (id === 'domestic_construction') {
    return (
      <svg viewBox="0 0 360 56" width="100%" style={{ display: 'block' }} role="img" aria-label="国内在建 FCD 到 COD 里程碑示意">
        <line x1="24" y1="22" x2="328" y2="22" stroke="#dce2e8" strokeWidth="4" strokeLinecap="round" />
        <line x1="24" y1="22" x2="206" y2="22" stroke="#2563a6" strokeWidth="4" strokeLinecap="round" />
        <circle cx="24" cy="22" r="7" fill="#1f7a4d" />
        <text x="24" y="44" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0b2545">
          FCD
        </text>
        <circle cx="206" cy="22" r="7" fill="#2563a6" stroke="#ffffff" strokeWidth="2" />
        <text x="206" y="44" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#2563a6">
          截至数据日已持续月数
        </text>
        <circle cx="328" cy="22" r="6" fill="#ffffff" stroke="#8a96a3" strokeWidth="2" />
        <text x="328" y="44" textAnchor="middle" fontSize="10.5" fill="#5a6570">
          COD
        </text>
      </svg>
    )
  }
  if (id === 'hualong_focus') {
    return (
      <svg viewBox="0 0 360 56" width="100%" style={{ display: 'block' }} role="img" aria-label="华龙一号 1.0 与 2.0 双向分段柱">
        <rect x="0" y="10" width="228" height="20" rx="5" fill="#0b2545" />
        <text x="114" y="24" textAnchor="middle" fontSize="11" fontWeight="700" fill="#ffffff">
          华龙 1.0 重点群
        </text>
        <rect x="234" y="10" width="126" height="20" rx="5" fill="#1f5fbf" />
        <text x="297" y="24" textAnchor="middle" fontSize="11" fontWeight="700" fill="#ffffff">
          华龙 2.0 示范
        </text>
        <text x="0" y="48" fontSize="11" fill="#5a6570">
          口径严格限定华龙 1.0 / 2.0，不含其他机型项目
        </text>
      </svg>
    )
  }
  if (id === 'progress_watch') {
    return (
      <svg viewBox="0 0 360 56" width="100%" style={{ display: 'block' }} role="img" aria-label="绿黄红三区缓冲状态条">
        <rect x="0" y="8" width="174" height="18" rx="4" fill="#1f7a4d" />
        <text x="87" y="21" textAnchor="middle" fontSize="11" fontWeight="700" fill="#ffffff">
          绿区正常
        </text>
        <rect x="178" y="8" width="114" height="18" fill="#d97706" />
        <text x="235" y="21" textAnchor="middle" fontSize="11" fontWeight="700" fill="#ffffff">
          黄区预警
        </text>
        <rect x="296" y="8" width="64" height="18" rx="4" fill="#b42318" />
        <text x="328" y="21" textAnchor="middle" fontSize="11" fontWeight="700" fill="#ffffff">
          红区关注
        </text>
        <text x="0" y="46" fontSize="11" fontWeight="700" fill="#b42318">
          判定式：attention ≠ normal（预警 + 关注合计）
        </text>
      </svg>
    )
  }
  if (id === 'pending_review') {
    const countText = value !== undefined && value !== '' ? `${value} 条待审` : '待审汇总'
    return (
      <svg viewBox="0 0 360 56" width="100%" style={{ display: 'block' }} role="img" aria-label="三源汇总漏斗图">
        <rect x="0" y="8" width="66" height="22" rx="5" fill="#e3f3eb" />
        <text x="33" y="23" textAnchor="middle" fontSize="11" fontWeight="700" fill="#1f7a4d">
          实践
        </text>
        <text x="75" y="23" fontSize="12" fontWeight="700" fill="#5a6570">
          +
        </text>
        <rect x="88" y="8" width="66" height="22" rx="5" fill="#eef3f8" />
        <text x="121" y="23" textAnchor="middle" fontSize="11" fontWeight="700" fill="#1f5fbf">
          新闻
        </text>
        <text x="163" y="23" fontSize="12" fontWeight="700" fill="#5a6570">
          +
        </text>
        <rect x="176" y="8" width="66" height="22" rx="5" fill="#fff6df" />
        <text x="209" y="23" textAnchor="middle" fontSize="11" fontWeight="700" fill="#7a5410">
          评论
        </text>
        <text x="251" y="23" fontSize="12" fontWeight="700" fill="#5a6570">
          =
        </text>
        <rect x="266" y="6" width="90" height="26" rx="6" fill="#d97706" />
        <text x="311" y="23" textAnchor="middle" fontSize="11" fontWeight="800" fill="#ffffff">
          {countText}
        </text>
        <text x="0" y="48" fontSize="11" fill="#5a6570">
          游客与非审核身份服务端不返回该计数
        </text>
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 360 44" width="100%" style={{ display: 'block' }} role="img" aria-label="指标说明图例">
      <rect x="0" y="8" width="360" height="26" rx="6" fill="#eef3f8" />
      <text x="14" y="25" fontSize="11" fontWeight="700" fill="#0b2545">
        服务端按角色权限裁剪下发 · 统计口径受快照批次约束
      </text>
    </svg>
  )
}

type ShieldKind = 'green' | 'blue' | 'lock' | 'redlock'

const RBAC_MATRIX_ROWS: Array<{
  roleKey: string
  label: string
  sub: string
  cells: ShieldKind[]
}> = [
  {
    roleKey: '',
    label: '未登录',
    sub: '仅公开基础指标',
    cells: ['green', 'green', 'green', 'lock', 'lock', 'lock', 'lock'],
  },
  {
    roleKey: 'demo_viewer',
    label: '普通用户',
    sub: '浏览公开态势与知识',
    cells: ['green', 'green', 'green', 'lock', 'lock', 'lock', 'lock'],
  },
  {
    roleKey: 'demo_contributor',
    label: '投稿人',
    sub: '可提交草稿并看关注',
    cells: ['green', 'green', 'green', 'lock', 'green', 'lock', 'lock'],
  },
  {
    roleKey: 'demo_cost',
    label: '造价授权',
    sub: '含造价明细与华龙',
    cells: ['green', 'green', 'green', 'green', 'green', 'lock', 'blue'],
  },
  {
    roleKey: 'demo_reviewer',
    label: '内容审核',
    sub: '审核员 ≠ 造价授权',
    cells: ['green', 'green', 'green', 'green', 'green', 'green', 'redlock'],
  },
  {
    roleKey: 'demo_admin',
    label: '系统管理',
    sub: '仅管授权，不读造价/审核',
    cells: ['green', 'green', 'green', 'lock', 'lock', 'lock', 'redlock'],
  },
]

const RBAC_COL_XS = [275, 360, 445, 530, 615, 700, 779]

function ShieldGlyph({ kind, cx, cy }: { kind: ShieldKind; cx: number; cy: number }) {
  if (kind === 'green') {
    return (
      <g transform={`translate(${cx - 10}, ${cy - 10})`}>
        <path d="M10 1.5l6.5 2.5v5c0 4.2-2.7 7.5-6.5 9-3.8-1.5-6.5-4.8-6.5-9V4L10 1.5z" fill="#1f7a4d" />
        <path d="M7 9.8l2 2 4-4.2" stroke="#ffffff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    )
  }
  if (kind === 'blue') {
    return (
      <g transform={`translate(${cx - 10}, ${cy - 10})`}>
        <path d="M10 1.5l6.5 2.5v5c0 4.2-2.7 7.5-6.5 9-3.8-1.5-6.5-4.8-6.5-9V4L10 1.5z" fill="#1f5fbf" />
        <circle cx="10" cy="8.5" r="2.2" fill="#ffffff" />
        <path d="M10 10.7v2.8" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
      </g>
    )
  }
  if (kind === 'redlock') {
    return (
      <g transform={`translate(${cx - 10}, ${cy - 10})`}>
        <circle cx="10" cy="10" r="8.5" fill="#fdecea" stroke="#b42318" strokeWidth="1.3" />
        <rect x="6.5" y="9" width="7" height="5.5" rx="1.2" fill="#b42318" />
        <path d="M8 9V7.4a2 2 0 0 1 4 0V9" stroke="#b42318" strokeWidth="1.4" fill="none" />
      </g>
    )
  }
  return (
    <g transform={`translate(${cx - 10}, ${cy - 10})`}>
      <circle cx="10" cy="10" r="8.5" fill="#e4eaf0" stroke="#c5ced6" strokeWidth="1.2" />
      <rect x="6.5" y="9" width="7" height="5.5" rx="1.2" fill="#5a6570" />
      <path d="M8 9V7.4a2 2 0 0 1 4 0V9" stroke="#5a6570" strokeWidth="1.4" fill="none" />
    </g>
  )
}

function roleDisplayLabel(user?: SessionUser | null): string {
  if (!user) return '未登录'
  const map: Record<string, string> = {
    demo_viewer: '普通用户',
    demo_contributor: '投稿人',
    demo_cost: '造价授权',
    demo_reviewer: '内容审核',
    demo_admin: '系统管理',
  }
  return map[user.role] || user.displayName.replace(/^示例·/, '') || user.role
}

export function MetricsPage({
  metrics,
  user,
}: {
  metrics: Metric[]
  user?: SessionUser | null
}) {
  const [showRawTable, setShowRawTable] = useState(false)

  const metricMap = useMemo(() => {
    const map = new Map<string, Metric>()
    for (const m of metrics) map.set(m.id, m)
    return map
  }, [metrics])

  const extraMetrics = useMemo(
    () => metrics.filter((m) => !METRIC_BLUEPRINTS.some((b) => b.id === m.id)),
    [metrics],
  )

  const visibleCount = metrics.length
  const totalSlots = METRIC_BLUEPRINTS.length + extraMetrics.length
  const currentRoleKey = user?.role || ''
  const currentRoleLabel = roleDisplayLabel(user)
  const firstProv = metrics[0]?.provenance
  const firstBatch = firstProv?.snapshotBatch || firstProv?.updatedAt || 'DEMO-SNAP'
  const firstSourceLabel = firstProv
    ? `${firstProv.sourceLabel} · 截止 ${firstProv.updatedAt}`
    : `批次 ${firstBatch}`

  return (
    <section className="module workspace-module" id="metrics-page">
      <div className="module-head">
        <div>
          <h2>建设指标说明</h2>
          <p className="module-desc">
            可视化呈现全站核心建设指标的定义口径、计算公式图示、服务端 RBAC 可见范围与快照批次。数字均为示例数据，非生产数据。
          </p>
        </div>
        <div className="module-head-side module-head-side-row">
          <span className="pill-badge">
            当前身份「{currentRoleLabel}」可见 {visibleCount} / {totalSlots} 项
          </span>
          <span className="example-banner">{firstSourceLabel}</span>
        </div>
      </div>

      {/* 1. 6 卡片可视化指标定义网格 */}
      <div className="viz-card-grid">
        {METRIC_BLUEPRINTS.map((bp) => {
          const live = metricMap.get(bp.id)
          const locked = !live
          const scopeBg =
            bp.scopeKind === 'public'
              ? { background: '#e3f3eb', color: '#1f7a4d' }
              : bp.scopeKind === 'review'
                ? { background: '#fff6df', color: '#7a5410', border: '1px solid #f0d7a2' }
                : { background: '#eef3f8', color: '#1f5fbf' }
          return (
            <article
              key={bp.id}
              className="panel"
              style={{
                padding: '16px 18px 14px',
                borderTop: `3.5px solid ${bp.accent}`,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 10,
                background: locked
                  ? 'repeating-linear-gradient(-45deg, #f7f9fb, #f7f9fb 8px, #eef2f6 8px, #eef2f6 16px)'
                  : '#ffffff',
                borderStyle: locked ? 'dashed' : 'solid',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>{live?.label || bp.label}</strong>
                <span
                  style={{
                    ...scopeBg,
                    padding: '2px 8px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {bp.scopeLabel}
                </span>
              </div>

              {locked ? (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'rgba(255,255,255,0.88)',
                    border: '1px solid rgba(180,35,24,0.25)',
                    color: '#b42318',
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  当前身份无权查看（服务端已按权限裁剪）
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span
                    style={{
                      fontSize: 34,
                      fontWeight: 800,
                      lineHeight: 1.05,
                      color: '#071828',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {live.value}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 650, color: '#5a6570' }}>
                    {live.unit || bp.unit}
                  </span>
                </div>
              )}

              <div
                style={{
                  background: '#f7f9fb',
                  border: '1px solid rgba(11,37,69,0.09)',
                  borderRadius: 8,
                  padding: '8px 10px',
                }}
              >
                <MetricFormulaSvg id={bp.id} value={live?.value} />
              </div>

              <p style={{ margin: 0, fontSize: 12, color: '#3d4754', lineHeight: 1.5 }}>
                {live?.meaning || live?.provenance?.口径 || bp.defaultMeaning}
              </p>

              {live?.provenance && (
                <p style={{ margin: 0, fontSize: 11, color: '#5a6570', lineHeight: 1.4 }}>
                  来源：{live.provenance.sourceLabel} · 截止 {live.provenance.updatedAt}
                  {live.provenance.isExample ? ' · 示例数据' : ''}
                </p>
              )}

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '6px 10px',
                  borderRadius: 7,
                  background: '#fff6df',
                  border: '1px solid #f0d7a2',
                  color: '#7a5410',
                  fontSize: 11,
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                <span>批次 {live?.provenance?.snapshotBatch || live?.provenance?.updatedAt || firstBatch}</span>
                <span>{bp.permCode}</span>
              </div>
            </article>
          )
        })}

        {extraMetrics.map((m) => (
          <article
            key={m.id}
            className="panel"
            style={{
              padding: '16px 18px 14px',
              borderTop: '3.5px solid #1f5fbf',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <strong style={{ fontSize: 15, color: '#0b2545' }}>{m.label}</strong>
              <span className="pill-badge">{m.visibility || '按角色裁剪'}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              <span style={{ fontSize: 34, fontWeight: 800, color: '#071828', fontVariantNumeric: 'tabular-nums' }}>
                {m.value}
              </span>
              <span style={{ fontSize: 13, fontWeight: 650, color: '#5a6570' }}>{m.unit}</span>
            </div>
            <div style={{ background: '#f7f9fb', border: '1px solid rgba(11,37,69,0.09)', borderRadius: 8, padding: '8px 10px' }}>
              <MetricFormulaSvg id={m.id} value={m.value} />
            </div>
            <p style={{ margin: 0, fontSize: 12, color: '#3d4754', lineHeight: 1.5 }}>
              {m.meaning || m.provenance.口径}
            </p>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '6px 10px',
                borderRadius: 7,
                background: '#fff6df',
                border: '1px solid #f0d7a2',
                color: '#7a5410',
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              <span>批次 {m.provenance.snapshotBatch || m.provenance.updatedAt}</span>
              <span>{m.visibility || '服务端裁剪'}</span>
            </div>
          </article>
        ))}
      </div>

      {/* 2. 下半区双栏：角色×指标 RBAC 盾牌矩阵 + 双口径隔离图解 */}
      <div
        className="viz-split-2"
        style={{ gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 0.65fr)', marginTop: 18 }}
      >
        <div className="panel pad" style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, color: '#0b2545' }}>角色 × 指标服务端 RBAC 可见性盾牌矩阵</h3>
              <p className="hint" style={{ margin: '3px 0 0' }}>
                所有权限裁剪均由服务端 API 强制执行，前端不缓存未授权明细数据
              </p>
            </div>
            <span className="pill-badge">当前高亮：{currentRoleLabel}</span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11.5, color: '#3d4754' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 1.5l5 2v4c0 3.3-2.1 5.9-5 7-2.9-1.1-5-3.7-5-7v-4l5-2z" fill="#1f7a4d" />
                <path d="M5.6 8l1.6 1.6 3.2-3.3" stroke="#ffffff" strokeWidth="1.6" fill="none" strokeLinecap="round" />
              </svg>
              服务端下发
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 1.5l5 2v4c0 3.3-2.1 5.9-5 7-2.9-1.1-5-3.7-5-7v-4l5-2z" fill="#1f5fbf" />
                <circle cx="8" cy="7.5" r="2" fill="#ffffff" />
                <path d="M8 9.5v2.2" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              造价专项授权
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="6.5" fill="#e4eaf0" stroke="#c5ced6" />
                <rect x="5.5" y="7.5" width="5" height="4" rx="1" fill="#5a6570" />
                <path d="M6.5 7.5V6.2a1.5 1.5 0 0 1 3 0v1.3" stroke="#5a6570" strokeWidth="1.2" fill="none" />
              </svg>
              服务端裁除不下发
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="6.5" fill="#fdecea" stroke="#b42318" />
                <rect x="5.5" y="7.5" width="5" height="4" rx="1" fill="#b42318" />
                <path d="M6.5 7.5V6.2a1.5 1.5 0 0 1 3 0v1.3" stroke="#b42318" strokeWidth="1.2" fill="none" />
              </svg>
              权限隔离锁定
            </span>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <svg viewBox="0 0 820 356" width="100%" style={{ minWidth: 640, display: 'block' }} role="img" aria-label="角色与指标权限可见性盾牌矩阵图">
              <rect x="0" y="0" width="820" height="38" rx="8" fill="#f4f7fa" />
              <text x="16" y="24" fontSize="12" fontWeight="700" fill="#0b2545">演示角色 / 定位</text>
              <text x="275" y="24" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0b2545">全球纳入</text>
              <text x="360" y="24" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0b2545">在运机组</text>
              <text x="445" y="24" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0b2545">国内在建</text>
              <text x="530" y="24" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0b2545">华龙重点</text>
              <text x="615" y="24" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0b2545">进度关注</text>
              <text x="700" y="24" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0b2545">待审核数</text>
              <rect x="742" y="5" width="74" height="28" rx="6" fill="#eef3f8" stroke="rgba(31,95,191,0.25)" />
              <text x="779" y="23" textAnchor="middle" fontSize="11" fontWeight="800" fill="#1f5fbf">造价明细</text>

              {RBAC_MATRIX_ROWS.map((row, idx) => {
                const y = 44 + idx * 51
                const isCurrent = row.roleKey === currentRoleKey
                return (
                  <g key={row.label}>
                    <rect
                      x="0"
                      y={y}
                      width="820"
                      height="46"
                      rx="8"
                      fill={isCurrent ? '#eef3f8' : '#ffffff'}
                      stroke={isCurrent ? '#1f5fbf' : 'rgba(11,37,69,0.08)'}
                      strokeWidth={isCurrent ? 1.6 : 1}
                    />
                    <text x="14" y={y + 20} fontSize="12.5" fontWeight="700" fill="#0b2545">
                      {row.label}
                      {isCurrent ? '（当前）' : ''}
                    </text>
                    <text x="14" y={y + 36} fontSize="10.5" fill="#5a6570">
                      {row.sub}
                    </text>
                    {row.cells.map((kind, cIdx) => (
                      <ShieldGlyph key={cIdx} kind={kind} cx={RBAC_COL_XS[cIdx]} cy={y + 23} />
                    ))}
                  </g>
                )
              })}
            </svg>
          </div>
        </div>

        <aside className="panel pad" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, color: '#0b2545' }}>双口径隔离防混读图解</h3>
            <p className="hint" style={{ margin: '3px 0 0' }}>全球建造工期 vs 国内商运红榜</p>
          </div>

          <div
            style={{
              background: '#f7f9fb',
              border: '1px solid rgba(11,37,69,0.1)',
              borderRadius: 10,
              padding: '12px 14px',
              display: 'grid',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 14, color: '#0b2545' }}>全球建造工期口径</strong>
              <span style={{ padding: '2px 8px', borderRadius: 999, background: '#eef3f8', color: '#1f5fbf', fontSize: 11, fontWeight: 700 }}>
                /units/global
              </span>
            </div>
            <svg viewBox="0 0 340 54" width="100%" style={{ display: 'block' }} role="img" aria-label="全球建造工期时间轴">
              <line x1="36" y1="22" x2="304" y2="22" stroke="#1f5fbf" strokeWidth="3" />
              <polygon points="298,17 308,22 298,27" fill="#1f5fbf" />
              <circle cx="36" cy="22" r="7" fill="#1f5fbf" />
              <text x="36" y="44" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b2545">开工日期</text>
              <rect x="122" y="10" width="96" height="22" rx="11" fill="#eef3f8" stroke="rgba(31,95,191,0.25)" />
              <text x="170" y="25" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1f5fbf">建造月数口径</text>
              <circle cx="304" cy="22" r="7" fill="#1f7a4d" />
              <text x="294" y="44" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b2545">首次并网</text>
            </svg>
            <p className="hint" style={{ margin: 0 }}>
              注：IAEA PRIS 仅作方法参考，不等同于国内商运考核节点。
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              color: '#b42318',
              fontSize: 12,
              fontWeight: 800,
            }}
          >
            <span style={{ flex: 1, height: 1.5, background: 'repeating-linear-gradient(90deg, #b42318, #b42318 6px, transparent 6px, transparent 10px)' }} />
            <span>两套口径分列展示 · 严禁混读</span>
            <span style={{ flex: 1, height: 1.5, background: 'repeating-linear-gradient(90deg, #b42318, #b42318 6px, transparent 6px, transparent 10px)' }} />
          </div>

          <div
            style={{
              background: '#fdf7f7',
              border: '1px solid rgba(180,35,24,0.25)',
              borderRadius: 10,
              padding: '12px 14px',
              display: 'grid',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 14, color: '#0b2545' }}>国内商运红榜口径</strong>
              <span style={{ padding: '2px 8px', borderRadius: 999, background: '#fdecea', color: '#b42318', fontSize: 11, fontWeight: 700 }}>
                /units/domestic
              </span>
            </div>
            <svg viewBox="0 0 340 54" width="100%" style={{ display: 'block' }} role="img" aria-label="国内商运红榜时间轴">
              <line x1="36" y1="22" x2="304" y2="22" stroke="#b42318" strokeWidth="3" />
              <polygon points="298,17 308,22 298,27" fill="#b42318" />
              <circle cx="36" cy="22" r="7" fill="#b42318" />
              <text x="64" y="44" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0b2545">FCD（第一罐混凝土）</text>
              <rect x="130" y="10" width="84" height="22" rx="11" fill="#fdecea" stroke="rgba(180,35,24,0.25)" />
              <text x="172" y="25" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#b42318">红榜考核口径</text>
              <circle cx="304" cy="22" r="7" fill="#1f7a4d" />
              <text x="280" y="44" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0b2545">COD（商业运行）</text>
            </svg>
            <p className="hint" style={{ margin: 0 }}>
              注：仅纳入已商运且同时具备 FCD / COD 机组；在建机组不进入红榜。
            </p>
          </div>
        </aside>
      </div>

      {/* 可按需展开的原始口径对照表 */}
      <div style={{ marginTop: 16 }}>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => setShowRawTable((v) => !v)}
        >
          {showRawTable ? '收起当前可见指标明细表' : `展开当前可见指标明细表（${metrics.length} 项）`}
        </button>
        {showRawTable && (
          <div className="table-wrap panel" style={{ marginTop: 10 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>指标</th>
                  <th>数值</th>
                  <th>含义</th>
                  <th>可见范围</th>
                  <th>来源 / 批次</th>
                </tr>
              </thead>
              <tbody>
                {metrics.map((m) => (
                  <tr key={m.id}>
                    <td>{m.label}</td>
                    <td>
                      {m.value}
                      {m.unit}
                    </td>
                    <td>{m.meaning || m.provenance.口径}</td>
                    <td>{m.visibility || '按当前身份由服务端裁剪'}</td>
                    <td>
                      {m.provenance.sourceLabel} · 截止 {m.provenance.updatedAt} · 批次{' '}
                      {m.provenance.snapshotBatch || m.provenance.updatedAt}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

export function GlobalPage({ data }: { data: GlobalUnitsResponse | null }) {
  return <GlobalModule data={data} />
}

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function parseStageTags(text: string) {
  return text
    .split(/[,，、;；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/* ============================================================================
 * 2. ContributePage (/contribute) — Visual-First Option B
 * ========================================================================== */

const NEWS_CATEGORIES = ['停复工', '工期创优', '造价创优', '里程碑']
const STAGE_PRESETS = ['土建', '吊装', '安装', '预制', '海工', '取排水']

type SubStatusFilter = 'all' | 'draft' | 'pending' | 'rejected' | 'approved' | 'published'

interface NormalizedSubmission {
  type: 'practice' | 'news'
  id: string
  title: string
  status: string
  categoryOrKind: string
  rejectReason?: string
  updatedAt?: string
  stageTags?: string[]
}

function statusMeta(status: string): { label: string; bg: string; color: string; border?: string } {
  switch (status) {
    case 'draft':
    case 'withdrawn':
      return { label: status === 'withdrawn' ? '已撤回草稿' : '草稿', bg: '#eef3f8', color: '#1f5fbf' }
    case 'pending':
      return { label: '待审核', bg: '#fff6df', color: '#7a5410', border: '1px solid #f0d7a2' }
    case 'rejected':
      return { label: '已退回', bg: '#fdecea', color: '#b42318' }
    case 'approved':
      return { label: '审核通过', bg: '#eef3f8', color: '#0b2545' }
    case 'published':
      return { label: '已发布', bg: '#e3f3eb', color: '#1f7a4d' }
    default:
      return { label: status, bg: '#e4eaf0', color: '#3d4754' }
  }
}

function MiniProgressSvg({ status }: { status: string }) {
  const isRejected = status === 'rejected'
  const isPending = status === 'pending'
  const isApproved = status === 'approved'
  const isPublished = status === 'published'
  const isDraft = status === 'draft' || status === 'withdrawn' || (!isRejected && !isPending && !isApproved && !isPublished)

  return (
    <svg viewBox="0 0 380 28" width="100%" height="28" style={{ display: 'block' }} aria-label={`流程进度：${status}`}>
      <line x1="22" y1="10" x2="358" y2="10" stroke="#dce2e8" strokeWidth="2" />
      {isPending && <line x1="22" y1="10" x2="134" y2="10" stroke="#1f5fbf" strokeWidth="2" />}
      {isRejected && <line x1="22" y1="10" x2="134" y2="10" stroke="#b42318" strokeWidth="2" strokeDasharray="3 2" />}
      {isApproved && <line x1="22" y1="10" x2="246" y2="10" stroke="#1f5fbf" strokeWidth="2" />}
      {isPublished && <line x1="22" y1="10" x2="358" y2="10" stroke="#1f7a4d" strokeWidth="2" />}

      {/* Node 1: 草稿 */}
      <circle
        cx="22"
        cy="10"
        r={isDraft || isRejected ? 6 : 5}
        fill={isRejected ? '#b42318' : isPublished ? '#1f7a4d' : '#1f5fbf'}
      />
      <text
        x="22"
        y="25"
        textAnchor="middle"
        fontSize="9"
        fontWeight={isDraft || isRejected ? '700' : '400'}
        fill={isRejected ? '#b42318' : isDraft ? '#1f5fbf' : '#5a6570'}
      >
        {isRejected ? '退回修改' : '草稿'}
      </text>

      {/* Node 2: 待审 */}
      <circle
        cx="134"
        cy="10"
        r={isPending ? 6 : 5}
        fill={isPending ? '#d97706' : isApproved ? '#1f5fbf' : isPublished ? '#1f7a4d' : '#ffffff'}
        stroke={isRejected ? '#b42318' : isDraft ? '#c5ced6' : 'none'}
        strokeWidth="1.5"
      />
      <text
        x="134"
        y="25"
        textAnchor="middle"
        fontSize="9"
        fontWeight={isPending ? '700' : '400'}
        fill={isPending ? '#7a5410' : '#5a6570'}
      >
        待审
      </text>

      {/* Node 3: 通过 */}
      <circle
        cx="246"
        cy="10"
        r={isApproved ? 6 : 5}
        fill={isApproved ? '#1f5fbf' : isPublished ? '#1f7a4d' : '#ffffff'}
        stroke={!isApproved && !isPublished ? '#c5ced6' : 'none'}
        strokeWidth="1.5"
      />
      <text
        x="246"
        y="25"
        textAnchor="middle"
        fontSize="9"
        fontWeight={isApproved ? '700' : '400'}
        fill={isApproved ? '#1f5fbf' : '#5a6570'}
      >
        通过
      </text>

      {/* Node 4: 上线 */}
      <circle
        cx="358"
        cy="10"
        r={isPublished ? 6 : 5}
        fill={isPublished ? '#1f7a4d' : '#ffffff'}
        stroke={!isPublished ? '#c5ced6' : 'none'}
        strokeWidth="1.5"
      />
      <text
        x="358"
        y="25"
        textAnchor="middle"
        fontSize="9"
        fontWeight={isPublished ? '700' : '400'}
        fill={isPublished ? '#1f7a4d' : '#5a6570'}
      >
        上线
      </text>
    </svg>
  )
}

export function ContributePage({
  user,
  onLogin,
}: {
  user: SessionUser | null
  onLogin: () => void
}) {
  const [mine, setMine] = useState<Awaited<ReturnType<typeof client.mine>> | null>(null)
  const [queue, setQueue] = useState<Awaited<ReturnType<typeof client.reviewQueue>> | null>(null)
  const [formTab, setFormTab] = useState<'exp' | 'news'>('exp')
  const [statusFilter, setStatusFilter] = useState<SubStatusFilter>('all')

  // Practice form state
  const [kind, setKind] = useState<'experience' | 'good_practice'>('experience')
  const [title, setTitle] = useState('')
  const [problem, setProblem] = useState('')
  const [approach, setApproach] = useState('')
  const [selectedStages, setSelectedStages] = useState<string[]>(['吊装', '安装'])
  const [extraStages, setExtraStages] = useState('')
  const [conditions, setConditions] = useState('')
  const [effect, setEffect] = useState('')
  const [sourceType, setSourceType] = useState('用户投稿（示例）')

  // News form state
  const [newsTitle, setNewsTitle] = useState('')
  const [newsSummary, setNewsSummary] = useState('')
  const [newsCategory, setNewsCategory] = useState('里程碑')
  const [newsSourceLabel, setNewsSourceLabel] = useState('用户投稿（示例）')
  const [newsSourceUrl, setNewsSourceUrl] = useState('')

  // Inline reviewer rejection bar state
  const [rejectTargetKey, setRejectTargetKey] = useState<string | null>(null)
  const [rejectInput, setRejectInput] = useState('')

  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const canSubmit = Boolean(user?.permissions.includes('content:submit'))
  const canReview = Boolean(user?.permissions.includes('content:review'))

  const reload = () => {
    if (!user) {
      setMine(null)
      setQueue(null)
      return
    }
    client.mine().then(setMine).catch((e: Error) => setMsg(e.message))
    if (user.permissions.includes('content:review')) {
      client.reviewQueue().then(setQueue).catch((e: Error) => setMsg(e.message))
    } else {
      setQueue(null)
    }
  }

  useEffect(reload, [user])

  const allSubmissions = useMemo<NormalizedSubmission[]>(() => {
    if (!mine) return []
    const practices: NormalizedSubmission[] = mine.practices.map((p) => ({
      type: 'practice',
      id: String(p.id),
      title: String(p.title),
      status: String(p.status),
      categoryOrKind: String(p.kind) === 'good_practice' ? '良好实践' : '经验反馈',
      rejectReason: p.rejectReason ? String(p.rejectReason) : undefined,
      updatedAt: p.updatedAt ? String(p.updatedAt).slice(0, 10) : undefined,
      stageTags: Array.isArray(p.stageTags) ? p.stageTags.map(String) : undefined,
    }))
    const news: NormalizedSubmission[] = mine.news.map((n) => ({
      type: 'news',
      id: String(n.id),
      title: String(n.title),
      status: String(n.status),
      categoryOrKind: `同行新闻 · ${String(n.category || '动态')}`,
      rejectReason: n.rejectReason ? String(n.rejectReason) : undefined,
      updatedAt: n.updatedAt ? String(n.updatedAt).slice(0, 10) : undefined,
    }))
    return [...practices, ...news]
  }, [mine])

  const counts = useMemo(() => {
    const c = { all: allSubmissions.length, draft: 0, pending: 0, rejected: 0, approved: 0, published: 0 }
    for (const item of allSubmissions) {
      if (item.status === 'draft' || item.status === 'withdrawn') c.draft += 1
      else if (item.status === 'pending') c.pending += 1
      else if (item.status === 'rejected') c.rejected += 1
      else if (item.status === 'approved') c.approved += 1
      else if (item.status === 'published') c.published += 1
    }
    return c
  }, [allSubmissions])

  const filteredSubmissions = useMemo(() => {
    if (statusFilter === 'all') return allSubmissions
    if (statusFilter === 'draft') {
      return allSubmissions.filter((s) => s.status === 'draft' || s.status === 'withdrawn')
    }
    return allSubmissions.filter((s) => s.status === statusFilter)
  }, [allSubmissions, statusFilter])

  const toggleStage = (st: string) => {
    setSelectedStages((prev) => (prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st]))
  }

  const submitPracticeDraft = (andSubmitForReview = false) => {
    if (!title.trim()) {
      setMsg('请填写投稿标题')
      return
    }
    const mergedStages = Array.from(new Set([...selectedStages, ...parseStageTags(extraStages)]))
    setBusy(true)
    setMsg('')
    client
      .submitPractice({
        kind,
        title: title.trim(),
        problem,
        approach,
        conditions,
        effect,
        sourceType: sourceType.trim() || '用户投稿（示例）',
        stageTags: mergedStages,
      })
      .then(async (res) => {
        const created = res as { id?: string }
        if (andSubmitForReview && created?.id) {
          await client.transition('practice', String(created.id), 'submit')
          setMsg('已保存并直接送入内容审核队列（审前不公开）')
        } else {
          setMsg('已保存为草稿，可在右侧「我的提交追踪流」随时点击提交审核')
        }
        setTitle('')
        setProblem('')
        setApproach('')
        setExtraStages('')
        setConditions('')
        setEffect('')
        reload()
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setBusy(false))
  }

  const submitNewsDraft = (andSubmitForReview = false) => {
    if (!newsTitle.trim()) {
      setMsg('请填写新闻标题')
      return
    }
    const payload: Record<string, unknown> = {
      category: newsCategory,
      title: newsTitle.trim(),
      summary: newsSummary,
      sourceLabel: newsSourceLabel.trim() || '用户投稿（示例）',
    }
    if (newsSourceUrl.trim()) payload.sourceUrl = newsSourceUrl.trim()
    setBusy(true)
    setMsg('')
    client
      .submitNews(payload)
      .then(async (res) => {
        const created = res as { id?: string }
        if (andSubmitForReview && created?.id) {
          await client.transition('news', String(created.id), 'submit')
          setMsg('新闻已保存并直接送入内容审核队列（审前不公开）')
        } else {
          setMsg('新闻草稿已保存，可在右侧「我的提交追踪流」随时点击提交审核')
        }
        setNewsTitle('')
        setNewsSummary('')
        setNewsSourceUrl('')
        reload()
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setBusy(false))
  }

  const togglePipeFilter = (stage: SubStatusFilter) => {
    setStatusFilter((prev) => (prev === stage ? 'all' : stage))
  }

  // Stacked distribution bar segments
  const distSegments = useMemo(() => {
    const total = Math.max(counts.all, 1)
    const items = [
      { key: 'draft', count: counts.draft, fill: '#1f5fbf' },
      { key: 'pending', count: counts.pending, fill: '#d97706' },
      { key: 'rejected', count: counts.rejected, fill: '#b42318' },
      { key: 'approved', count: counts.approved, fill: '#0b2545' },
      { key: 'published', count: counts.published, fill: '#1f7a4d' },
    ].filter((x) => x.count > 0)
    let cursor = 0
    return items.map((item) => {
      const w = (item.count / total) * 460
      const seg = { ...item, x: cursor, w: Math.max(w - 2, 4) }
      cursor += w
      return seg
    })
  }, [counts])

  const reviewItems = useMemo(() => {
    if (!queue) return []
    return [
      ...queue.practices.map((p) => ({
        type: 'practice' as const,
        id: String(p.id),
        title: String(p.title),
        status: String(p.status),
      })),
      ...queue.news.map((n) => ({
        type: 'news' as const,
        id: String(n.id),
        title: String(n.title),
        status: String(n.status),
      })),
      ...queue.comments.map((c) => ({
        type: 'comment' as const,
        id: String(c.id),
        title: String(c.body),
        status: String(c.status),
      })),
    ]
  }, [queue])

  return (
    <section className="module workspace-module" id="contribute">
      <div className="module-head">
        <div>
          <h2>提交与审核</h2>
          <p className="module-desc">
            登录授权身份后可起草经验反馈与同行新闻草稿；所有投稿均须经内容审核通过并发布后方可公开展示。
          </p>
        </div>
        <div className="example-banner">示例数据，非生产数据</div>
      </div>

      {/* 顶部 4 步可视化发布流转管道 SVG */}
      <div className="panel pad" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, color: '#0b2545' }}>投稿审核发布流转管道</h3>
            <p className="hint" style={{ margin: '2px 0 0' }}>
              点击任意流转阶段节点，下方「我的提交追踪流」同步筛选对应状态投稿卡片
            </p>
          </div>
          <span
            style={{
              padding: '3px 10px',
              borderRadius: 999,
              background: '#eef3f8',
              color: '#1f5fbf',
              fontSize: 11.5,
              fontWeight: 700,
            }}
          >
            先审后发 · 审前仅本人与审核员可见
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <svg viewBox="0 0 1320 156" width="100%" style={{ minWidth: 820, display: 'block' }} role="img" aria-label="投稿四步流转管道示意图">
            {/* 主连接线 */}
            <line x1="276" y1="56" x2="352" y2="56" stroke="#1f5fbf" strokeWidth="2.2" />
            <polygon points="348,51 358,56 348,61" fill="#1f5fbf" />
            <line x1="606" y1="56" x2="682" y2="56" stroke="#1f5fbf" strokeWidth="2.2" />
            <polygon points="678,51 688,56 678,61" fill="#1f5fbf" />
            <line x1="936" y1="56" x2="1012" y2="56" stroke="#1f7a4d" strokeWidth="2.2" />
            <polygon points="1008,51 1018,56 1008,61" fill="#1f7a4d" />

            {/* 节点 1：草稿 */}
            <g style={{ cursor: 'pointer' }} onClick={() => togglePipeFilter('draft')}>
              <rect
                x="20"
                y="14"
                width="256"
                height="84"
                rx="10"
                fill={statusFilter === 'draft' ? '#eef3f8' : '#ffffff'}
                stroke={statusFilter === 'draft' ? '#1f5fbf' : 'rgba(31,95,191,0.45)'}
                strokeWidth={statusFilter === 'draft' ? 2.2 : 1.5}
              />
              <circle cx="52" cy="56" r="18" fill="#eef3f8" stroke="#1f5fbf" strokeWidth="1.6" />
              <path d="M46 61l10-10 3 3-10 10H46v-3z" fill="none" stroke="#1f5fbf" strokeWidth="1.5" strokeLinejoin="round" />
              <text x="80" y="43" fontSize="13" fontWeight="700" fill="#0b2545">01 草稿撰写 (draft)</text>
              <text x="80" y="69" fontSize="11" fill="#5a6570">本地起草 · 随时修改</text>
              <rect x="216" y="56" width="48" height="22" rx="11" fill="#eef3f8" />
              <text x="240" y="71" textAnchor="middle" fontSize="11" fontWeight="800" fill="#1f5fbf">
                {counts.draft} 篇
              </text>
            </g>

            {/* 节点 2：待审 */}
            <g style={{ cursor: 'pointer' }} onClick={() => togglePipeFilter('pending')}>
              <rect
                x="358"
                y="14"
                width="248"
                height="84"
                rx="10"
                fill={statusFilter === 'pending' ? '#fffaf0' : '#ffffff'}
                stroke={statusFilter === 'pending' ? '#d97706' : 'rgba(217,119,6,0.5)'}
                strokeWidth={statusFilter === 'pending' ? 2.2 : 1.5}
              />
              <circle cx="390" cy="56" r="18" fill="#fff6df" stroke="#d97706" strokeWidth="1.6" />
              <circle cx="390" cy="56" r="6" fill="none" stroke="#d97706" strokeWidth="1.6" />
              <path d="M390 52v4l2.5 2" stroke="#d97706" strokeWidth="1.5" strokeLinecap="round" />
              <text x="418" y="43" fontSize="13" fontWeight="700" fill="#0b2545">02 提交待审 (pending)</text>
              <text x="418" y="69" fontSize="11" fill="#5a6570">审核队列 · 可撤回</text>
              <rect x="546" y="56" width="48" height="22" rx="11" fill="#fff6df" stroke="#f0d7a2" />
              <text x="570" y="71" textAnchor="middle" fontSize="11" fontWeight="800" fill="#7a5410">
                {counts.pending} 篇
              </text>
            </g>

            {/* 退回分支回路 */}
            <path d="M482 98 L482 132 L398 132" fill="none" stroke="#b42318" strokeWidth="1.5" strokeDasharray="4 3" />
            <path d="M216 132 L148 132 L148 104" fill="none" stroke="#b42318" strokeWidth="1.5" strokeDasharray="4 3" />
            <polygon points="143,106 153,106 148,98" fill="#b42318" />
            <g style={{ cursor: 'pointer' }} onClick={() => togglePipeFilter('rejected')}>
              <rect
                x="216"
                y="114"
                width="182"
                height="32"
                rx="16"
                fill="#fdecea"
                stroke={statusFilter === 'rejected' ? '#b42318' : 'rgba(180,35,24,0.4)'}
                strokeWidth={statusFilter === 'rejected' ? 2 : 1.2}
              />
              <text x="307" y="134" textAnchor="middle" fontSize="12" fontWeight="700" fill="#b42318">
                退回修改 (rejected) · {counts.rejected} 篇
              </text>
            </g>

            {/* 节点 3：审核通过 */}
            <g style={{ cursor: 'pointer' }} onClick={() => togglePipeFilter('approved')}>
              <rect
                x="688"
                y="14"
                width="248"
                height="84"
                rx="10"
                fill={statusFilter === 'approved' ? '#eef3f8' : '#ffffff'}
                stroke={statusFilter === 'approved' ? '#1f5fbf' : 'rgba(31,95,191,0.45)'}
                strokeWidth={statusFilter === 'approved' ? 2.2 : 1.5}
              />
              <circle cx="720" cy="56" r="18" fill="#1f5fbf" />
              <path d="M713 56l4.5 4.5 8.5-9" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <text x="748" y="43" fontSize="13" fontWeight="700" fill="#0b2545">03 审核通过 (approved)</text>
              <text x="748" y="69" fontSize="11" fill="#5a6570">合规确认 · 待发布</text>
              <rect x="876" y="56" width="48" height="22" rx="11" fill="#eef3f8" />
              <text x="900" y="71" textAnchor="middle" fontSize="11" fontWeight="800" fill="#1f5fbf">
                {counts.approved} 篇
              </text>
            </g>

            {/* 节点 4：公开上线 */}
            <g style={{ cursor: 'pointer' }} onClick={() => togglePipeFilter('published')}>
              <rect
                x="1018"
                y="14"
                width="282"
                height="84"
                rx="10"
                fill={statusFilter === 'published' ? '#f2faf6' : '#ffffff'}
                stroke={statusFilter === 'published' ? '#1f7a4d' : 'rgba(31,122,77,0.5)'}
                strokeWidth={statusFilter === 'published' ? 2.2 : 1.5}
              />
              <circle cx="1050" cy="56" r="18" fill="#1f7a4d" />
              <path d="M1043 56l4.5 4.5 8.5-9" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <text x="1078" y="43" fontSize="13" fontWeight="700" fill="#0b2545">04 公开上线 (published)</text>
              <text x="1078" y="69" fontSize="11" fill="#5a6570">全站检索 · 计入热度</text>
              <rect x="1238" y="56" width="50" height="22" rx="11" fill="#e3f3eb" />
              <text x="1263" y="71" textAnchor="middle" fontSize="11" fontWeight="800" fill="#1f7a4d">
                {counts.published} 篇
              </text>
            </g>
          </svg>
        </div>
      </div>

      {!user ? (
        <div className="panel pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <strong style={{ fontSize: 15, color: '#0b2545' }}>登录后开启投稿与状态追踪</strong>
            <p className="hint" style={{ margin: '4px 0 0' }}>
              未登录只能查看上方流转机制说明。请使用「投稿人」或「内容审核」示例身份登录体验完整起草与审批闭环。
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={onLogin}>
            登录 / 切换身份
          </button>
        </div>
      ) : (
        <>
          {msg && (
            <div
              style={{
                marginBottom: 14,
                padding: '10px 14px',
                borderRadius: 9,
                background: '#eef3f8',
                border: '1px solid rgba(31,95,191,0.25)',
                color: '#0b2545',
                fontSize: 12.5,
                fontWeight: 650,
              }}
            >
              {msg}
            </div>
          )}

          {/* 双栏协同工作区 */}
          <div className="viz-split-2" style={{ gridTemplateColumns: 'minmax(0, 1.12fr) minmax(0, 0.88fr)' }}>
            {/* 左栏：标签化投稿工作台 */}
            <div className="panel pad" style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
              {canSubmit ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <div className="segmented-tabs" role="tablist" aria-label="投稿类型切换">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={formTab === 'exp'}
                        className={formTab === 'exp' ? 'active' : ''}
                        onClick={() => setFormTab('exp')}
                      >
                        投稿经验反馈
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={formTab === 'news'}
                        className={formTab === 'news' ? 'active' : ''}
                        onClick={() => setFormTab('news')}
                      >
                        投稿同行新闻
                      </button>
                    </div>
                    <span className="hint">脱敏填报 · 严禁录入涉密或真实未公开项目名称</span>
                  </div>

                  {formTab === 'exp' ? (
                    <div style={{ display: 'grid', gap: 12 }}>
                      <label className="field">
                        投稿标题
                        <input
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder="例如：核岛钢衬里模块风窗协同吊装优化（示例）"
                        />
                      </label>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                        <div className="field">
                          <span>内容类型</span>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {[
                              { id: 'experience' as const, label: '经验反馈' },
                              { id: 'good_practice' as const, label: '良好实践' },
                            ].map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                className={`pill-btn ${kind === opt.id ? 'active' : ''}`}
                                onClick={() => setKind(opt.id)}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="field">
                          <span>适用阶段（可多选）</span>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {STAGE_PRESETS.map((st) => (
                              <button
                                key={st}
                                type="button"
                                className={`pill-btn ${selectedStages.includes(st) ? 'active' : ''}`}
                                onClick={() => toggleStage(st)}
                              >
                                {st}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                        <label className="field">
                          现场问题
                          <textarea
                            value={problem}
                            onChange={(e) => setProblem(e.target.value)}
                            placeholder="描述施工现场遇到的制约、冲突或风险点"
                          />
                        </label>
                        <label className="field">
                          核心做法
                          <textarea
                            value={approach}
                            onChange={(e) => setApproach(e.target.value)}
                            placeholder="提炼可复用的施工工法或协同举措"
                          />
                        </label>
                        <label className="field">
                          适用条件
                          <textarea
                            value={conditions}
                            onChange={(e) => setConditions(e.target.value)}
                            placeholder="说明气象、场地或设备前置条件"
                          />
                        </label>
                        <label className="field">
                          应用效果
                          <textarea
                            value={effect}
                            onChange={(e) => setEffect(e.target.value)}
                            placeholder="填写示意演练或预期改进效果"
                          />
                        </label>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                        <label className="field">
                          来源说明
                          <input value={sourceType} onChange={(e) => setSourceType(e.target.value)} />
                        </label>
                        <label className="field">
                          补充阶段标签（可选）
                          <input
                            value={extraStages}
                            onChange={(e) => setExtraStages(e.target.value)}
                            placeholder="逗号分隔，如：冷试，核洁净"
                          />
                        </label>
                      </div>

                      <div
                        style={{
                          paddingTop: 12,
                          borderTop: '1px solid rgba(11,37,69,0.09)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 10,
                        }}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '4px 10px',
                            borderRadius: 999,
                            background: '#e3f3eb',
                            color: '#1f7a4d',
                            fontSize: 11.5,
                            fontWeight: 700,
                          }}
                        >
                          已具备 content:submit 权限 · 审前不公开
                        </span>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                            onClick={() => submitPracticeDraft(false)}
                          >
                            保存草稿
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busy}
                            onClick={() => submitPracticeDraft(true)}
                          >
                            保存并送审
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gap: 12 }}>
                      <div className="field">
                        <span>新闻分类</span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {NEWS_CATEGORIES.map((c) => (
                            <button
                              key={c}
                              type="button"
                              className={`pill-btn ${newsCategory === c ? 'active' : ''}`}
                              onClick={() => setNewsCategory(c)}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>

                      <label className="field">
                        新闻标题
                        <input
                          value={newsTitle}
                          onChange={(e) => setNewsTitle(e.target.value)}
                          placeholder="请输入脱敏同行新闻标题"
                        />
                      </label>

                      <label className="field">
                        摘要
                        <textarea
                          value={newsSummary}
                          onChange={(e) => setNewsSummary(e.target.value)}
                          placeholder="简明扼要概述节点进展与参考意义"
                        />
                      </label>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                        <label className="field">
                          来源说明
                          <input
                            value={newsSourceLabel}
                            onChange={(e) => setNewsSourceLabel(e.target.value)}
                          />
                        </label>
                        <label className="field">
                          来源链接（可选）
                          <input
                            value={newsSourceUrl}
                            onChange={(e) => setNewsSourceUrl(e.target.value)}
                            placeholder="没有真实来源可留空，不伪造来源"
                          />
                        </label>
                      </div>

                      <div
                        style={{
                          paddingTop: 12,
                          borderTop: '1px solid rgba(11,37,69,0.09)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 10,
                        }}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '4px 10px',
                            borderRadius: 999,
                            background: '#e3f3eb',
                            color: '#1f7a4d',
                            fontSize: 11.5,
                            fontWeight: 700,
                          }}
                        >
                          已具备 content:submit 权限 · 审前不公开
                        </span>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                            onClick={() => submitNewsDraft(false)}
                          >
                            保存新闻草稿
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busy}
                            onClick={() => submitNewsDraft(true)}
                          >
                            保存并送审
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <h3 style={{ margin: '0 0 6px', fontSize: 16, color: '#0b2545' }}>投稿权限说明</h3>
                  <p className="hint" style={{ margin: 0 }}>
                    当前身份（{roleDisplayLabel(user)}）无投稿权限（需要 content:submit 权限）。可切换至「投稿人」身份创建草稿。
                  </p>
                </div>
              )}
            </div>

            {/* 右栏：我的提交状态追踪卡片流 */}
            <aside className="panel pad" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, color: '#0b2545' }}>我的提交追踪流</h3>
                  <p className="hint" style={{ margin: '2px 0 0' }}>实时流转进度与审核反馈</p>
                </div>
                <span className="hint">共 {counts.all} 篇</span>
              </div>

              {/* 状态分布迷你堆叠进度条 SVG */}
              <svg viewBox="0 0 460 18" width="100%" style={{ display: 'block' }} role="img" aria-label="我的提交状态分布条">
                <rect x="0" y="2" width="460" height="14" rx="4" fill="#e4eaf0" />
                {distSegments.map((seg) => (
                  <rect key={seg.key} x={seg.x} y="2" width={seg.w} height="14" rx="3" fill={seg.fill} />
                ))}
              </svg>

              {/* 状态筛选胶囊 */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {(
                  [
                    ['all', `全部 ${counts.all}`],
                    ['draft', `草稿 ${counts.draft}`],
                    ['pending', `待审 ${counts.pending}`],
                    ['rejected', `已退回 ${counts.rejected}`],
                    ['approved', `已通过 ${counts.approved}`],
                    ['published', `已发布 ${counts.published}`],
                  ] as Array<[SubStatusFilter, string]>
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={`pill-btn ${statusFilter === k ? 'active' : ''}`}
                    onClick={() => setStatusFilter(k)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {!mine ? (
                <p className="hint">加载中…</p>
              ) : filteredSubmissions.length === 0 ? (
                <div
                  style={{
                    padding: '18px 14px',
                    borderRadius: 10,
                    background: '#f7f9fb',
                    border: '1px dashed rgba(11,37,69,0.16)',
                    textAlign: 'center',
                    color: '#5a6570',
                    fontSize: 12.5,
                  }}
                >
                  当前筛选条件下暂无提交记录
                </div>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {filteredSubmissions.map((item) => {
                    const st = statusMeta(item.status)
                    const canResubmit = ['draft', 'rejected', 'withdrawn'].includes(item.status)
                    return (
                      <article
                        key={`${item.type}-${item.id}`}
                        style={{
                          background: '#f7f9fb',
                          border: '1px solid rgba(11,37,69,0.1)',
                          borderRadius: 10,
                          padding: '12px 14px',
                          display: 'grid',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span
                              style={{
                                padding: '2px 8px',
                                borderRadius: 999,
                                background: item.type === 'practice' ? '#e3f3eb' : '#eef3f8',
                                color: item.type === 'practice' ? '#1f7a4d' : '#1f5fbf',
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              {item.categoryOrKind}
                            </span>
                            <span
                              style={{
                                padding: '2px 8px',
                                borderRadius: 999,
                                background: st.bg,
                                color: st.color,
                                border: st.border,
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              {st.label}
                            </span>
                          </div>
                          {item.updatedAt && <span className="hint">{item.updatedAt}</span>}
                        </div>

                        <h4 style={{ margin: 0, fontSize: 13.5, color: '#0b2545', lineHeight: 1.4 }}>{item.title}</h4>

                        {item.rejectReason && (
                          <div
                            style={{
                              padding: '7px 10px',
                              borderRadius: 7,
                              background: '#fdecea',
                              border: '1px solid rgba(180,35,24,0.22)',
                              color: '#b42318',
                              fontSize: 11.5,
                              fontWeight: 600,
                            }}
                          >
                            退回原因：{item.rejectReason}
                          </div>
                        )}

                        <MiniProgressSvg status={item.status} />

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            paddingTop: 6,
                            borderTop: '1px solid rgba(11,37,69,0.07)',
                          }}
                        >
                          <span className="hint">
                            {item.stageTags && item.stageTags.length > 0
                              ? `阶段：${item.stageTags.join(' · ')}`
                              : item.status === 'pending'
                                ? '审核队列排队中'
                                : item.status === 'published'
                                  ? '已纳入知识库公开检索'
                                  : '按状态流转'}
                          </span>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {canResubmit && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() =>
                                  client
                                    .transition(item.type, item.id, 'submit')
                                    .then(() => {
                                      setMsg(`已将「${item.title}」提交审核`)
                                      reload()
                                    })
                                    .catch((e: Error) => setMsg(e.message))
                                }
                              >
                                提交审核
                              </button>
                            )}
                            {item.status === 'pending' && (
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() =>
                                  client
                                    .transition(item.type, item.id, 'withdraw')
                                    .then(() => {
                                      setMsg(`已撤回「${item.title}」`)
                                      reload()
                                    })
                                    .catch((e: Error) => setMsg(e.message))
                                }
                              >
                                撤回
                              </button>
                            )}
                            {item.status === 'published' && (
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() =>
                                  navigate(
                                    item.type === 'practice'
                                      ? `/knowledge/experience/${encodeURIComponent(item.id)}`
                                      : `/knowledge/peers/${encodeURIComponent(item.id)}`,
                                  )
                                }
                              >
                                查看公开详情 →
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </aside>
          </div>

          {/* 审核员快捷审核面板（内联退回理由条，不使用浏览器 prompt） */}
          {canReview && (
            <div className="panel pad" style={{ marginTop: 18, display: 'grid', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, color: '#0b2545' }}>内容审核待办清单</h3>
                  <p className="hint" style={{ margin: '2px 0 0' }}>
                    支持快捷通过、发布与内联填写退回原因；如需对照完整预览请前往「管理后台」
                  </p>
                </div>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate('/admin')}>
                  前往管理后台审核中心 →
                </button>
              </div>

              {!queue ? (
                <p className="hint">加载中…</p>
              ) : reviewItems.length === 0 ? (
                <p className="hint">当前无待审核或待发布内容</p>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {reviewItems.map((item) => {
                    const rowKey = `${item.type}-${item.id}`
                    const st = statusMeta(item.status)
                    const isRejecting = rejectTargetKey === rowKey
                    return (
                      <div
                        key={rowKey}
                        style={{
                          background: '#f7f9fb',
                          border: '1px solid rgba(11,37,69,0.1)',
                          borderRadius: 10,
                          padding: '12px 14px',
                          display: 'grid',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span
                              style={{
                                padding: '2px 8px',
                                borderRadius: 999,
                                background: '#eef3f8',
                                color: '#0b2545',
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              {item.type === 'comment' ? '评论' : item.type === 'news' ? '新闻' : '实践'}
                            </span>
                            <span
                              style={{
                                padding: '2px 8px',
                                borderRadius: 999,
                                background: st.bg,
                                color: st.color,
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              {st.label}
                            </span>
                            <strong style={{ fontSize: 13.5, color: '#0b2545' }}>{item.title}</strong>
                          </div>

                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() =>
                                client
                                  .transition(
                                    item.type,
                                    item.id,
                                    item.status === 'pending' ? 'approve' : 'publish',
                                  )
                                  .then(() => {
                                    setMsg(item.status === 'pending' ? '已审核通过' : '已发布上线')
                                    reload()
                                  })
                                  .catch((e: Error) => setMsg(e.message))
                              }
                            >
                              {item.status === 'pending' ? '通过' : '发布'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => {
                                setRejectTargetKey(isRejecting ? null : rowKey)
                                setRejectInput('')
                              }}
                            >
                              {isRejecting ? '取消退回' : '退回'}
                            </button>
                          </div>
                        </div>

                        {isRejecting && (
                          <div
                            style={{
                              display: 'flex',
                              gap: 8,
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              padding: '8px 10px',
                              borderRadius: 8,
                              background: '#fdecea',
                              border: '1px solid rgba(180,35,24,0.28)',
                            }}
                          >
                            <input
                              value={rejectInput}
                              onChange={(e) => setRejectInput(e.target.value)}
                              placeholder="请填写具体退回修改意见（必填）"
                              style={{
                                flex: 1,
                                minWidth: 220,
                                border: '1px solid rgba(180,35,24,0.35)',
                                borderRadius: 6,
                                padding: '6px 10px',
                                background: '#ffffff',
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{ background: '#b42318', color: '#ffffff' }}
                              onClick={() => {
                                const reason = rejectInput.trim()
                                if (!reason) {
                                  setMsg('请先填写退回原因')
                                  return
                                }
                                client
                                  .transition(item.type, item.id, 'reject', reason)
                                  .then(() => {
                                    setRejectTargetKey(null)
                                    setRejectInput('')
                                    setMsg('已退回并记录审核原因')
                                    reload()
                                  })
                                  .catch((e: Error) => setMsg(e.message))
                              }}
                            >
                              确认退回
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}

export function PageBody({
  path,
  metrics,
  global,
  user,
  ccpm,
  onLogin,
}: {
  path: string
  metrics: Metric[]
  global: GlobalUnitsResponse | null
  user: SessionUser | null
  ccpm: Bootstrap['ccpm'] | null
  onLogin: () => void
}) {
  if (path === '/metrics') return <MetricsPage metrics={metrics} user={user} />
  if (path === '/units/global') return <GlobalPage data={global} />
  if (path === '/plans') return <PlansModule />
  if (path === '/units/domestic') return <DomesticModule />
  if (path === '/projects/hualong') return <HualongModule />
  if (path === '/projects/reactor-benchmark') {
    return <ReactorBenchmarkPage user={user} onLogin={onLogin} />
  }
  if (path === '/projects/schedule-benchmark') {
    return <ScheduleBenchmarkPage user={user} onLogin={onLogin} />
  }
  if (path === '/methodology/three-principles') {
    return <ThreePrinciplesPage user={user} onLogin={onLogin} />
  }
  if (path === '/cost') return <CostModule user={user} />
  if (path === '/topics') return <TopicsModule />
  if (path.startsWith('/topics/')) return <TopicDetailPage id={safeDecode(path.slice('/topics/'.length))} />
  if (path === '/knowledge/experience') return <ExperienceModule user={user} />
  if (path.startsWith('/knowledge/experience/')) {
    return <PracticeDetailPage id={safeDecode(path.slice('/knowledge/experience/'.length))} user={user} />
  }
  if (path === '/knowledge/peers') return <NewsModule user={user} />
  if (path.startsWith('/knowledge/peers/')) {
    return <NewsDetailPage id={safeDecode(path.slice('/knowledge/peers/'.length))} user={user} />
  }
  if (path === '/hot') return <HotModule />
  if (path === '/ccpm') return <CriticalChainModule ccpm={ccpm} />
  if (path === '/contribute') return <ContributePage user={user} onLogin={onLogin} />
  if (path === '/reports') return <ReportsPage user={user} />
  if (path.startsWith('/reports/')) {
    return <ReportDetailPage id={safeDecode(path.slice('/reports/'.length))} user={user} />
  }
  if (path === '/admin') return <AdminPage user={user} />
  return (
    <section className="module workspace-module">
      <h2>页面不存在</h2>
      <p>请返回首页。</p>
    </section>
  )
}
