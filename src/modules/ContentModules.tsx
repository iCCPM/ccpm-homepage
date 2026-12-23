import { useEffect, useMemo, useState } from 'react'
import {
  client,
  type SessionUser,
  type TopicAttachmentItem,
  type TopicMetricItem,
  type TopicStepItem,
} from '../api/client'
import { ExampleBanner, SoftLink } from '../components/ProvenanceNote'
import {
  TOPIC_STAGES,
  TopicHeroSchematic,
  TopicMetricGauges,
  TopicStepFlow,
  inferTopicIcon,
  normalizeTopicStage,
} from '../components/TopicVisuals'
import { navigate } from '../lib/router'

type CommentItem = { id: string; body: string; authorDisplay: string; createdAt: string }

const CM_SCOPED_CSS = `
.cm-detail-grid { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(260px, 0.7fr); gap: 18px; align-items: start; }
.cm-sticky-side { position: sticky; top: 72px; display: grid; gap: 14px; }
.cm-split-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.cm-split-ana { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(280px, 1fr); gap: 16px; }
.cm-split-hot { display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(280px, 0.85fr); gap: 16px; align-items: start; }
.cm-split-ccpm { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); gap: 16px; align-items: start; }
.cm-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.cm-card-hover { transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease; }
.cm-card-hover:hover { transform: translateY(-2px); box-shadow: 0 12px 28px rgba(16, 35, 61, 0.1); border-color: rgba(31, 95, 191, 0.35); }
.cm-tl-item { display: grid; grid-template-columns: 92px 32px minmax(0, 1fr); gap: 10px; align-items: start; }
@media (max-width: 1080px) {
  .cm-detail-grid, .cm-split-ana, .cm-split-hot, .cm-split-ccpm, .cm-grid-3, .cm-split-2 { grid-template-columns: 1fr; }
  .cm-sticky-side { position: static; }
  .tv-step-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
  .tv-step-arrow { display: none; }
}
@media (max-width: 680px) {
  .cm-tl-item { grid-template-columns: 1fr; }
  .tv-step-grid { grid-template-columns: 1fr !important; }
}
`

function ScopedStyles() {
  return <style>{CM_SCOPED_CSS}</style>
}

function formatBeijing(iso?: string) {
  if (!iso) return '待接入'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
}

function shortDate(iso?: unknown) {
  const s = String(iso || '')
  return s.length >= 10 ? s.slice(0, 10) : s || '待接入'
}

function truncateText(s: unknown, max: number) {
  const str = String(s || '').trim()
  if (!str) return '待补充'
  return str.length > max ? `${str.slice(0, max)}…` : str
}

function parseStageTags(text: string) {
  return text
    .split(/[,，、;；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

const NEWS_CAT_META: Record<
  string,
  { color: string; bg: string; border: string; label: string }
> = {
  里程碑: { color: '#1f5fbf', bg: '#eef3f8', border: 'rgba(31,95,191,0.28)', label: '里程碑' },
  工期创优: { color: '#1f7a4d', bg: '#e3f3eb', border: 'rgba(31,122,77,0.28)', label: '工期创优' },
  造价创优: { color: '#0f6e8c', bg: '#e4f3f7', border: 'rgba(15,110,140,0.28)', label: '造价创优' },
  停复工: { color: '#b42318', bg: '#fdecea', border: 'rgba(180,35,24,0.28)', label: '停复工' },
}

function NewsCatIcon({ category, size = 14 }: { category: string; size?: number }) {
  const meta = NEWS_CAT_META[category] || NEWS_CAT_META['里程碑']
  if (category === '工期创优') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8.5" r="5.5" stroke={meta.color} strokeWidth="1.6" />
        <path d="M8 5.5V8.5L10.2 10" stroke={meta.color} strokeWidth="1.6" strokeLinecap="round" />
        <path d="M6 2H10" stroke={meta.color} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    )
  }
  if (category === '造价创优') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M8 1.5L13 3.5V7.8C13 11 10.8 13.4 8 14.5C5.2 13.4 3 11 3 7.8V3.5L8 1.5Z"
          stroke={meta.color}
          strokeWidth="1.5"
        />
        <path d="M5.5 9.5V7.5M8 9.5V5.8M10.5 9.5V6.8" stroke={meta.color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    )
  }
  if (category === '停复工') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M6.2 4.5V11.5M9.5 4.5L13.5 8L9.5 11.5V4.5Z"
          stroke={meta.color}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3 2.5V14M3 3H12.5L10.5 6L12.5 9H3"
        stroke={meta.color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/* ============================================================================
 * 1. ExperienceModule & PracticeDetailPage
 * ========================================================================== */

export function ExperienceModule({
  user,
  compact = false,
  action,
}: {
  user: SessionUser | null
  compact?: boolean
  action?: React.ReactNode
}) {
  const [kind, setKind] = useState<'all' | 'good_practice' | 'experience'>('all')
  const [stage, setStage] = useState('')
  const [allItems, setAllItems] = useState<Array<Record<string, unknown>>>([])
  const [stages, setStages] = useState<string[]>([])
  const [loginHint, setLoginHint] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    client
      .practices('')
      .then((r) => {
        if (cancelled) return
        setAllItems(r.items)
        setStages(r.stages)
        setLoginHint(r.loginHint)
        setError('')
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [user, compact, reloadTick])

  const filteredItems = useMemo(() => {
    return allItems.filter((p) => {
      const pKind = p.kind === 'experience' ? 'experience' : 'good_practice'
      if (!compact && kind !== 'all' && pKind !== kind) return false
      if (!compact && stage) {
        const tags = Array.isArray(p.stageTags) ? (p.stageTags as unknown[]).map(String) : []
        if (!tags.some((t) => t.includes(stage))) return false
      }
      return true
    })
  }, [allItems, kind, stage, compact])

  const stats = useMemo(() => {
    const goodCount = allItems.filter((p) => p.kind !== 'experience').length
    const expCount = allItems.filter((p) => p.kind === 'experience').length
    const total = allItems.length
    const linkedCount = allItems.filter((p) => Boolean(p.relatedTopicId)).length

    const baseStages = ['土建', '吊装', '安装', '调试', '采购']
    const extraStages = stages.filter((s) => !baseStages.includes(s))
    const stagePool = [...baseStages, ...extraStages].slice(0, 6)
    const byStage = stagePool.map((st) => {
      const matched = allItems.filter((p) => {
        const tags = Array.isArray(p.stageTags) ? (p.stageTags as unknown[]).map(String) : []
        return tags.some((t) => t.includes(st))
      })
      const g = matched.filter((p) => p.kind !== 'experience').length
      const e = matched.filter((p) => p.kind === 'experience').length
      return { stage: st, good: g, exp: e, total: g + e }
    })
    const maxStageTotal = Math.max(1, ...byStage.map((x) => x.total))
    return { goodCount, expCount, total, linkedCount, byStage, maxStageTotal }
  }, [allItems, stages])

  const donutCirc = 2 * Math.PI * 52
  const goodDash = stats.total > 0 ? (stats.goodCount / stats.total) * donutCirc : donutCirc * 0.5
  const expDash = stats.total > 0 ? (stats.expCount / stats.total) * donutCirc : donutCirc * 0.5
  const displayItems = compact ? filteredItems.slice(0, 3) : filteredItems

  return (
    <section className="module" id="experience">
      <ScopedStyles />
      <div className="module-head">
        <div>
          <h2>{compact ? '经验反馈' : '经验反馈与良好实践'}</h2>
          {!compact && (
            <p className="module-desc">
              现场问题、做法、适用条件与效果沉淀；审核通过前不公开，点赞与评论只在详情页完成。
            </p>
          )}
        </div>
        <div className="module-head-side module-head-side-row">
          <span className="module-helper">现场问题、做法和效果</span>
          {action}
          <ExampleBanner />
        </div>
      </div>

      {!compact && (
        <div className="cm-split-ana" style={{ marginBottom: 16 }}>
          {/* 左侧：可点击阶段堆叠条形图 SVG */}
          <div className="panel pad" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 15, color: '#0b2545' }}>工程阶段分布（点击阶段条实时筛选）</strong>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 12, color: '#3d4754' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <i style={{ width: 9, height: 9, borderRadius: 3, background: '#1f7a4d', display: 'inline-block' }} />
                  良好实践
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <i style={{ width: 9, height: 9, borderRadius: 3, background: '#b42318', display: 'inline-block' }} />
                  经验反馈（问题警示）
                </span>
                <button
                  type="button"
                  onClick={() => setStage('')}
                  style={{
                    border: '1px solid rgba(11,37,69,0.14)',
                    borderRadius: 6,
                    padding: '2px 8px',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: !stage ? '#0b2545' : '#f7f9fb',
                    color: !stage ? '#ffffff' : '#3d4754',
                  }}
                >
                  全部阶段
                </button>
              </div>
            </div>

            <svg
              viewBox={`0 0 740 ${stats.byStage.length * 36 + 6}`}
              width="100%"
              style={{ display: 'block' }}
              role="img"
              aria-label="工程阶段良好实践与经验反馈堆叠条形图"
            >
              {stats.byStage.map((row, idx) => {
                const y = idx * 36 + 3
                const isSelected = stage === row.stage
                const dimmed = Boolean(stage) && !isSelected
                const maxBarW = 420
                const gW = Math.round((row.good / stats.maxStageTotal) * maxBarW)
                const eW = Math.round((row.exp / stats.maxStageTotal) * maxBarW)
                return (
                  <g
                    key={row.stage}
                    style={{ cursor: 'pointer', opacity: dimmed ? 0.38 : 1 }}
                    onClick={() => setStage(isSelected ? '' : row.stage)}
                  >
                    <rect
                      x="2"
                      y={y}
                      width="736"
                      height="31"
                      rx="6"
                      fill={isSelected ? '#eef3f8' : '#f7f9fb'}
                      stroke={isSelected ? '#1f5fbf' : 'rgba(11,37,69,0.07)'}
                      strokeWidth={isSelected ? 1.5 : 1}
                    />
                    <text x="16" y={y + 20} fontSize="12.5" fontWeight="700" fill="#0b2545">
                      {row.stage}
                    </text>
                    <rect x="78" y={y + 9} width={maxBarW} height="13" rx="6.5" fill="#e4eaf0" />
                    {gW > 0 && <rect x="78" y={y + 9} width={gW} height="13" rx="6.5" fill="#1f7a4d" />}
                    {eW > 0 && (
                      <rect
                        x={78 + gW + (gW > 0 ? 3 : 0)}
                        y={y + 9}
                        width={eW}
                        height="13"
                        rx="6.5"
                        fill="#b42318"
                      />
                    )}
                    <text x="514" y={y + 20} fontSize="11.5" fontWeight="700" fill="#0b2545">
                      {row.total} 篇（{row.good} 实践 / {row.exp} 警示）
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>

          {/* 右侧：良好实践 vs 经验反馈 环形占比图 SVG */}
          <div className="panel pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15, color: '#0b2545' }}>双类型占比与专题覆盖</strong>
              <span style={{ fontSize: 11, color: '#5a6570' }}>已审核发布口径</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '146px 1fr', alignItems: 'center', gap: 14, flex: 1 }}>
              <svg viewBox="0 0 144 144" width="144" height="144" role="img" aria-label="良好实践与经验反馈环形占比图">
                <circle cx="72" cy="72" r="52" fill="none" stroke="#e4eaf0" strokeWidth="18" />
                {stats.total > 0 && (
                  <>
                    <circle
                      cx="72"
                      cy="72"
                      r="52"
                      fill="none"
                      stroke="#1f7a4d"
                      strokeWidth="18"
                      strokeDasharray={`${goodDash.toFixed(1)} ${donutCirc.toFixed(1)}`}
                      transform="rotate(-90 72 72)"
                    />
                    <circle
                      cx="72"
                      cy="72"
                      r="52"
                      fill="none"
                      stroke="#b42318"
                      strokeWidth="18"
                      strokeDasharray={`${expDash.toFixed(1)} ${donutCirc.toFixed(1)}`}
                      strokeDashoffset={(-goodDash).toFixed(1)}
                      transform="rotate(-90 72 72)"
                    />
                  </>
                )}
                <text x="72" y="69" textAnchor="middle" fontSize="24" fontWeight="800" fill="#071828">
                  {stats.total}
                </text>
                <text x="72" y="88" textAnchor="middle" fontSize="11" fontWeight="600" fill="#5a6570">
                  条已发布
                </text>
              </svg>
              <div style={{ display: 'grid', gap: 8 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '7px 10px',
                    borderRadius: 8,
                    background: '#f2faf6',
                    border: '1px solid rgba(31,122,77,0.2)',
                    fontSize: 12,
                  }}
                >
                  <span style={{ fontWeight: 700, color: '#1f7a4d' }}>良好实践</span>
                  <strong style={{ color: '#0b2545' }}>
                    {stats.goodCount} 条 ({stats.total ? Math.round((stats.goodCount / stats.total) * 100) : 0}%)
                  </strong>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '7px 10px',
                    borderRadius: 8,
                    background: '#fdf4f3',
                    border: '1px solid rgba(180,35,24,0.2)',
                    fontSize: 12,
                  }}
                >
                  <span style={{ fontWeight: 700, color: '#b42318' }}>经验反馈 / 警示</span>
                  <strong style={{ color: '#0b2545' }}>
                    {stats.expCount} 条 ({stats.total ? Math.round((stats.expCount / stats.total) * 100) : 0}%)
                  </strong>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 10px',
                    borderRadius: 8,
                    background: '#eef3f8',
                    border: '1px solid rgba(31,95,191,0.2)',
                    fontSize: 12,
                    fontWeight: 700,
                    color: '#1f5fbf',
                  }}
                >
                  <span>关联技术专题</span>
                  <span>
                    {stats.linkedCount} / {stats.total} 条
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {!compact && (
        <div className="toolbar" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="tabs">
              <button
                type="button"
                className={kind === 'all' ? 'active' : ''}
                onClick={() => setKind('all')}
              >
                全部 ({stats.total})
              </button>
              <button
                type="button"
                className={kind === 'good_practice' ? 'active' : ''}
                onClick={() => setKind('good_practice')}
              >
                良好实践 ({stats.goodCount})
              </button>
              <button
                type="button"
                className={kind === 'experience' ? 'active' : ''}
                onClick={() => setKind('experience')}
              >
                经验反馈 ({stats.expCount})
              </button>
            </div>
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              aria-label="阶段筛选"
              style={{
                border: '1px solid rgba(11,37,69,0.16)',
                borderRadius: 8,
                padding: '6px 10px',
                background: '#fff',
                fontSize: 12,
              }}
            >
              <option value="">全部阶段</option>
              {stages.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <span className="tag">当前命中 {filteredItems.length} 条</span>
          </div>
          <div>
            {!user ? (
              <span className="hint">{loginHint || '登录普通用户后可投稿、点赞与评论'}</span>
            ) : user.permissions.includes('content:submit') ? (
              <button type="button" className="btn btn-primary" onClick={() => setFormOpen(true)}>
                投稿 +
              </button>
            ) : (
              <span className="hint">当前身份不可投稿（需要 content:submit 权限）</span>
            )}
          </div>
        </div>
      )}

      {error && <p className="hint">{error}</p>}
      {!error && displayItems.length === 0 && <p className="hint">暂无匹配内容</p>}

      <div className="cm-grid-3">
        {displayItems.map((p) => {
          const isExp = p.kind === 'experience'
          const accent = isExp ? '#b42318' : '#1f7a4d'
          const softBg = isExp ? '#fdf4f3' : '#f2faf6'
          const badgeBg = isExp ? '#fdecea' : '#e3f3eb'
          const stageTags = Array.isArray(p.stageTags) ? (p.stageTags as unknown[]).map(String) : []
          return (
            <article
              key={String(p.id)}
              className="panel cm-card-hover"
              onClick={() => navigate(`/knowledge/experience/${String(p.id)}`)}
              style={{
                cursor: 'pointer',
                borderTop: `3px solid ${accent}`,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              {/* 顶部类型带 */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  padding: '10px 14px',
                  background: softBg,
                  borderBottom: '1px solid rgba(11,37,69,0.06)',
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '2px 9px',
                    borderRadius: 999,
                    background: badgeBg,
                    color: accent,
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  {isExp ? (
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path d="M8 1.8L14.5 13.5H1.5L8 1.8Z" stroke="#b42318" strokeWidth="1.6" strokeLinejoin="round" />
                      <path d="M8 6V9.3M8 11.4V12" stroke="#b42318" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                  ) : (
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M8 1.5L13.5 3.8V8.2C13.5 11.4 11.1 13.8 8 14.8C4.9 13.8 2.5 11.4 2.5 8.2V3.8L8 1.5Z"
                        stroke="#1f7a4d"
                        strokeWidth="1.5"
                      />
                      <path d="M5.5 8.2L7.3 10L10.8 6.4" stroke="#1f7a4d" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                  {isExp ? '经验反馈 · 问题警示' : '良好实践'}
                </span>
                <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  {stageTags.slice(0, 2).map((s) => (
                    <span
                      key={s}
                      style={{
                        padding: '1px 7px',
                        borderRadius: 4,
                        background: '#ffffff',
                        border: '1px solid rgba(11,37,69,0.12)',
                        color: '#0b2545',
                        fontSize: 10.5,
                        fontWeight: 700,
                      }}
                    >
                      {s}
                    </span>
                  ))}
                </div>
              </div>

              {/* 卡片正文 + 迷你痛点→做法→效果三段条 */}
              <div style={{ padding: '12px 14px 14px', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
                <h3 style={{ margin: 0, fontSize: 15, color: '#0b2545', lineHeight: 1.4 }}>
                  {String(p.title)}
                </h3>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: 6,
                    background: '#f7f9fb',
                    border: '1px solid rgba(11,37,69,0.07)',
                    borderRadius: 8,
                    padding: '8px',
                  }}
                >
                  <div style={{ display: 'grid', gap: 2, alignContent: 'start' }}>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: '#b42318' }}>● 痛点</span>
                    <span style={{ fontSize: 11, color: '#3d4754', lineHeight: 1.4 }}>
                      {truncateText(p.problem || p.summary, 28)}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gap: 2,
                      alignContent: 'start',
                      borderLeft: '1px dashed rgba(11,37,69,0.12)',
                      paddingLeft: 6,
                    }}
                  >
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: '#1f5fbf' }}>→ 做法</span>
                    <span style={{ fontSize: 11, color: '#3d4754', lineHeight: 1.4 }}>
                      {truncateText(p.approach, 28)}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gap: 2,
                      alignContent: 'start',
                      borderLeft: '1px dashed rgba(11,37,69,0.12)',
                      paddingLeft: 6,
                    }}
                  >
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: '#1f7a4d' }}>✓ 效果</span>
                    <span style={{ fontSize: 11, color: '#3d4754', lineHeight: 1.4 }}>
                      {truncateText(p.effect, 28)}
                    </span>
                  </div>
                </div>

                {/* 底部来源与只读互动统计 */}
                <div
                  style={{
                    marginTop: 'auto',
                    paddingTop: 10,
                    borderTop: '1px solid rgba(11,37,69,0.08)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11.5,
                  }}
                >
                  <span style={{ color: '#5a6570' }}>
                    {String(p.sourceType || p.authorDisplay || '示例经验库')} · {shortDate(p.updatedAt || p.createdAt)}
                  </span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        padding: '1px 7px',
                        borderRadius: 6,
                        background: '#f7f9fb',
                        border: '1px solid rgba(11,37,69,0.1)',
                        color: '#5a6570',
                        fontSize: 11,
                      }}
                    >
                      赞 {String(p.likeCount ?? 0)} · 评 {String(p.commentCount ?? 0)}
                    </span>
                    <span style={{ color: '#1f5fbf', fontWeight: 700 }}>详情 →</span>
                  </div>
                </div>
              </div>
            </article>
          )
        })}
      </div>

      {formOpen && (
        <SubmitPractice
          kind={kind === 'all' ? 'experience' : kind}
          onClose={() => setFormOpen(false)}
          onSaved={() => setReloadTick((t) => t + 1)}
        />
      )}
    </section>
  )
}

function SubmitPractice({
  kind: initialKind,
  onClose,
  onSaved,
}: {
  kind: string
  onClose: () => void
  onSaved: () => void
}) {
  const [kind, setKind] = useState(initialKind === 'good_practice' ? 'good_practice' : 'experience')
  const [title, setTitle] = useState('')
  const [problem, setProblem] = useState('')
  const [approach, setApproach] = useState('')
  const [stageText, setStageText] = useState('')
  const [conditions, setConditions] = useState('')
  const [effect, setEffect] = useState('')
  const [sourceType, setSourceType] = useState('用户投稿（示例）')
  const [saved, setSaved] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = () => {
    if (!title.trim()) {
      setMsg('请填写标题')
      return
    }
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
        stageTags: parseStageTags(stageText),
      })
      .then(() => {
        setSaved(true)
        onSaved()
      })
      .catch((err: Error) => setMsg(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <Modal onClose={onClose} title="投稿经验反馈 / 良好实践（保存为草稿）">
      {saved ? (
        <div>
          <p>已保存为草稿，请到「提交与审核」页面送审。</p>
          <div className="meta-row">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                onClose()
                navigate('/contribute')
              }}
            >
              前往「提交与审核」
            </button>
          </div>
        </div>
      ) : (
        <>
          <label className="field">
            类型
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="experience">经验反馈</option>
              <option value="good_practice">良好实践</option>
            </select>
          </label>
          <label className="field">
            标题
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            问题
            <textarea value={problem} onChange={(e) => setProblem(e.target.value)} />
          </label>
          <label className="field">
            做法
            <textarea value={approach} onChange={(e) => setApproach(e.target.value)} />
          </label>
          <label className="field">
            阶段（逗号分隔，可留空）
            <input
              value={stageText}
              onChange={(e) => setStageText(e.target.value)}
              placeholder="例如：土建，吊装，安装"
            />
          </label>
          <label className="field">
            适用条件
            <textarea value={conditions} onChange={(e) => setConditions(e.target.value)} />
          </label>
          <label className="field">
            效果
            <textarea value={effect} onChange={(e) => setEffect(e.target.value)} />
          </label>
          <label className="field">
            来源说明
            <input value={sourceType} onChange={(e) => setSourceType(e.target.value)} />
          </label>
          {msg && <p className="hint">{msg}</p>}
          <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>
            {busy ? '保存中…' : '保存草稿'}
          </button>
        </>
      )}
    </Modal>
  )
}

export function PracticeDetailPage({
  id,
  user,
}: {
  id: string
  user: SessionUser | null
}) {
  const [item, setItem] = useState<Record<string, unknown> | null>(null)
  const [comments, setComments] = useState<CommentItem[]>([])
  const [commentsError, setCommentsError] = useState('')
  const [banner, setBanner] = useState('示例数据，非生产数据')
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [likeHint, setLikeHint] = useState('')

  const loadItem = () => {
    client
      .practice(id)
      .then((r) => {
        setItem(r.item)
        if (r.exampleBanner) setBanner(r.exampleBanner)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoaded(true))
  }
  const loadComments = () => {
    client
      .comments('practice', id)
      .then((r) => {
        setComments(r.items)
        setCommentsError('')
      })
      .catch((e: Error) => setCommentsError(e.message))
  }
  const load = () => {
    loadItem()
    loadComments()
  }

  useEffect(() => {
    let cancelled = false
    setItem(null)
    setComments([])
    setCommentsError('')
    setError('')
    setLikeHint('')
    setLoaded(false)
    client
      .practice(id)
      .then((r) => {
        if (cancelled) return
        setItem(r.item)
        if (r.exampleBanner) setBanner(r.exampleBanner)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })
    client
      .comments('practice', id)
      .then((r) => {
        if (cancelled) return
        setComments(r.items)
        setCommentsError('')
      })
      .catch((e: Error) => {
        if (!cancelled) setCommentsError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  if (error) return <section className="module"><p>{error}</p></section>
  if (!item) return <section className="module"><p>{loaded ? '暂无内容' : '正在读取详情…'}</p></section>

  const stageTags = Array.isArray(item.stageTags) ? (item.stageTags as unknown[]).map(String) : []
  const isExp = item.kind === 'experience'
  const flowStages = [
    { no: '01', title: '现场痛点', color: '#b42318', bg: '#fdecea', text: truncateText(item.problem, 32) },
    { no: '02', title: '改进做法', color: '#1f5fbf', bg: '#eef3f8', text: truncateText(item.approach, 32) },
    { no: '03', title: '适用条件', color: '#d97706', bg: '#fff6df', text: truncateText(item.conditions, 32) },
    { no: '04', title: '实施效果', color: '#1f7a4d', bg: '#e3f3eb', text: truncateText(item.effect, 32) },
  ]

  return (
    <section className="module workspace-module">
      <ScopedStyles />
      <div className="module-head">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                background: isExp ? '#fdecea' : '#e3f3eb',
                color: isExp ? '#b42318' : '#1f7a4d',
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              {isExp ? '经验反馈 · 问题警示' : '良好实践'}
            </span>
            {stageTags.map((s) => (
              <span key={s} className="tag">
                {s}
              </span>
            ))}
          </div>
          <h2>{String(item.title)}</h2>
          <p className="module-desc">现场问题、做法、适用条件与实施效果闭环；点赞和评论仅在本详情页完成。</p>
        </div>
        <div className="module-head-side">
          <ExampleBanner text={banner} />
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => navigate('/knowledge/experience')}
          >
            ← 返回经验反馈列表
          </button>
        </div>
      </div>

      <div className="cm-detail-grid">
        {/* 左主列 */}
        <div style={{ display: 'grid', gap: 16 }}>
          {/* 4 阶段工程闭环矢量流程图 SVG */}
          <div className="panel pad" style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 15, color: '#0b2545' }}>
                工程实践闭环图解：现场痛点 → 改进做法 → 适用条件 → 实施效果
              </strong>
              <span style={{ fontSize: 11.5, color: '#5a6570' }}>结构化四步沉淀</span>
            </div>
            <svg viewBox="0 0 880 154" width="100%" style={{ display: 'block' }} role="img" aria-label="四阶段工程实践闭环矢量流程图">
              {flowStages.map((st, idx) => {
                const x = 8 + idx * 222
                return (
                  <g key={st.no}>
                    <rect x={x} y="8" width="198" height="136" rx="10" fill="#ffffff" stroke="rgba(11,37,69,0.14)" strokeWidth="1.2" />
                    <path d={`M ${x + 10} 8 H ${x + 188} A 10 10 0 0 1 ${x + 198} 18 V 13 H ${x} V 18 A 10 10 0 0 1 ${x + 10} 8 Z`} fill={st.color} />
                    <rect x={x + 14} y="24" width="34" height="19" rx="5" fill={st.bg} />
                    <text x={x + 31} y="37" textAnchor="middle" fontSize="11" fontWeight="800" fill={st.color}>
                      {st.no}
                    </text>
                    <text x={x + 56} y="38" fontSize="14" fontWeight="700" fill="#0b2545">
                      {st.title}
                    </text>
                    <line x1={x + 14} y1="54" x2={x + 184} y2="54" stroke="#eef3f8" strokeWidth="1.2" />
                    <foreignObject x={x + 14} y="62" width="170" height="72">
                      <div
                        style={{
                          fontSize: 12,
                          color: '#3d4754',
                          lineHeight: 1.45,
                          overflow: 'hidden',
                        }}
                      >
                        {st.text}
                      </div>
                    </foreignObject>
                    {idx < 3 && (
                      <>
                        <line x1={x + 201} y1="76" x2={x + 221} y2="76" stroke="#1f5fbf" strokeWidth="2.2" />
                        <polygon points={`${x + 217},71 ${x + 225},76 ${x + 217},81`} fill="#1f5fbf" />
                      </>
                    )}
                  </g>
                )
              })}
            </svg>
          </div>

          {/* 2x2 结构化详述卡片 */}
          <div className="cm-split-2">
            {[
              { title: '01 现场痛点', border: '#b42318', bg: '#fdf4f3', body: item.problem },
              { title: '02 改进做法', border: '#1f5fbf', bg: '#f4f8fd', body: item.approach },
              { title: '03 适用条件', border: '#d97706', bg: '#fffaf0', body: item.conditions },
              { title: '04 实施效果', border: '#1f7a4d', bg: '#f2faf6', body: item.effect },
            ].map((card) => (
              <div
                key={card.title}
                className="panel pad"
                style={{ borderTop: `3px solid ${card.border}`, background: '#ffffff', display: 'grid', gap: 8, alignContent: 'start' }}
              >
                <span
                  style={{
                    justifySelf: 'start',
                    padding: '2px 9px',
                    borderRadius: 6,
                    background: card.bg,
                    color: card.border,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {card.title}
                </span>
                <p style={{ margin: 0, fontSize: 13.5, color: '#1f2933', lineHeight: 1.65 }}>
                  {String(card.body || '待补充')}
                </p>
              </div>
            ))}
          </div>

          {/* 点赞与审核评论区 */}
          <div className="panel pad">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 10,
                paddingBottom: 12,
                borderBottom: '1px solid rgba(11,37,69,0.1)',
                marginBottom: 12,
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    client
                      .engage({ targetType: 'practice', targetId: id, eventType: 'like' })
                      .then(() => {
                        setLikeHint('已记录点赞（同人同日去重）')
                        load()
                      })
                      .catch((err: Error) => setLikeHint(err.message))
                  }
                >
                  👍 点赞 ({String(item.likeCount ?? 0)})
                </button>
                <span className="tag">已发布评论 {String(item.commentCount ?? comments.length)}</span>
              </div>
              {likeHint && <span className="hint">{likeHint}</span>}
            </div>

            <div
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                background: '#fff6df',
                border: '1px solid #f0d7a2',
                color: '#7a5410',
                fontSize: 12,
                marginBottom: 12,
              }}
            >
              <strong>审核说明：</strong>评论须审核发布后才公开，审前仅作者本人与审核员在后台可见。
            </div>

            <CommentSection comments={comments} error={commentsError} />
            <CommentBox user={user} targetType="practice" targetId={id} onDone={load} />
          </div>
        </div>

        {/* 右侧吸顶溯源栏 */}
        <aside className="cm-sticky-side">
          <div className="panel pad" style={{ display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 15, color: '#0b2545' }}>来源与统计口径</h3>
            <div style={{ display: 'grid', gap: 6, fontSize: 12 }}>
              {[
                ['内容类型', isExp ? '经验反馈' : '良好实践'],
                ['来源说明', String(item.sourceType || '示例经验库')],
                ['贡献者', String(item.authorDisplay || '示例编辑部')],
                ['更新时间', shortDate(item.updatedAt || item.createdAt)],
              ].map(([k, v]) => (
                <div
                  key={k}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 9px',
                    borderRadius: 7,
                    background: '#f7f9fb',
                  }}
                >
                  <span style={{ color: '#5a6570' }}>{k}</span>
                  <strong style={{ color: '#0b2545', textAlign: 'right' }}>{v}</strong>
                </div>
              ))}
            </div>
            <p className="hint" style={{ margin: 0 }}>
              统计口径：登录用户打开已发布详情，由服务端按人、内容、日期去重登记一次有效点击。
            </p>
          </div>

          {item.relatedTopicId ? (
            <div
              className="panel pad"
              style={{ borderTop: '3px solid #1f5fbf', background: '#f4f8fd', display: 'grid', gap: 8 }}
            >
              <strong style={{ fontSize: 13.5, color: '#0b2545' }}>关联先进建造技术专题</strong>
              <p className="hint" style={{ margin: 0 }}>
                技术原理、适用工况与工程边界详见对应技术专题页。
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(`/topics/${String(item.relatedTopicId)}`)}
              >
                查看关联技术专题 →
              </button>
            </div>
          ) : null}
        </aside>
      </div>
    </section>
  )
}

/* ============================================================================
 * 2. NewsModule & NewsDetailPage (ZERO MARQUEE, ZERO DUPLICATE DOM)
 * ========================================================================== */

export function NewsModule({
  user,
  compact = false,
  action,
}: {
  user: SessionUser | null
  compact?: boolean
  action?: React.ReactNode
}) {
  const [allItems, setAllItems] = useState<Array<Record<string, unknown>>>([])
  const [cat, setCat] = useState('')
  const [newsForm, setNewsForm] = useState(false)
  const [cats, setCats] = useState<string[]>([])
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    client
      .news('')
      .then((r) => {
        if (cancelled) return
        setAllItems(r.items)
        setCats(r.categories)
        setError('')
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [user, reloadTick])

  const filteredItems = useMemo(() => {
    if (!cat || compact) return allItems
    return allItems.filter((n) => String(n.category) === cat)
  }, [allItems, cat, compact])

  const catSummary = useMemo(() => {
    const ordered = ['里程碑', '工期创优', '造价创优', '停复工']
    const total = allItems.length
    return ordered.map((c) => {
      const count = allItems.filter((n) => String(n.category) === c).length
      const pct = total > 0 ? Math.round((count / total) * 100) : 0
      return { name: c, count, pct, meta: NEWS_CAT_META[c] }
    })
  }, [allItems])

  const monthlyBars = useMemo(() => {
    const map = new Map<string, Record<string, number>>()
    for (const n of allItems) {
      const ym = shortDate(n.createdAt || n.updatedAt).slice(0, 7)
      const key = /^\d{4}-\d{2}$/.test(ym) ? ym : '2026-12'
      const cur = map.get(key) || { 里程碑: 0, 工期创优: 0, 造价创优: 0, 停复工: 0 }
      const c = String(n.category || '里程碑')
      cur[c] = (cur[c] || 0) + 1
      map.set(key, cur)
    }
    const keys = Array.from(map.keys()).sort()
    const recent = keys.slice(-6)
    if (recent.length === 0) return []
    return recent.map((ym) => {
      const counts = map.get(ym)!
      const total = Object.values(counts).reduce((a, b) => a + b, 0)
      return { ym, label: `${ym.slice(5)}月`, counts, total }
    })
  }, [allItems])

  return (
    <section className="module" id={compact ? 'peers' : 'news'}>
      <ScopedStyles />
      <div className="module-head">
        <div>
          <h2>同行动态</h2>
          <p className="module-desc">
            {compact
              ? '最新三条已审核工程动态，点击查看详情。'
              : '按里程碑、工期创优、造价创优、停复工四类追踪行业动态；不伪造消息来源，点赞与评论只在详情页完成。'}
          </p>
        </div>
        <div className="module-head-side module-head-side-row">
          {action}
          <ExampleBanner />
        </div>
      </div>

      {error && <p className="hint">{error}</p>}
      {!error && filteredItems.length === 0 && <p className="hint">暂无内容</p>}

      {compact ? (
        /* 首页精简模式：静态 3 条清晰工程动态列表，彻底消除滚动跑马灯与重复 DOM */
        <div className="panel pad" style={{ display: 'grid', gap: 10 }}>
          {allItems.slice(0, 3).map((n) => {
            const catName = String(n.category || '里程碑')
            const meta = NEWS_CAT_META[catName] || NEWS_CAT_META['里程碑']
            return (
              <article
                key={String(n.id)}
                className="cm-card-hover"
                onClick={() => navigate(`/knowledge/peers/${String(n.id)}`)}
                style={{
                  cursor: 'pointer',
                  display: 'grid',
                  gridTemplateColumns: 'auto 1fr auto',
                  alignItems: 'center',
                  gap: 12,
                  padding: '10px 14px',
                  borderRadius: 9,
                  background: '#f7f9fb',
                  border: '1px solid rgba(11,37,69,0.08)',
                  borderLeft: `3.5px solid ${meta.color}`,
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '3px 9px',
                    borderRadius: 999,
                    background: meta.bg,
                    color: meta.color,
                    fontSize: 11.5,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <NewsCatIcon category={catName} size={13} />
                  {catName}
                </span>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: 14, color: '#0b2545', marginBottom: 2 }}>
                    {String(n.title)}
                  </strong>
                  <span style={{ fontSize: 12, color: '#5a6570' }}>
                    来源：{String(n.sourceLabel)} · {shortDate(n.createdAt || n.updatedAt)}
                  </span>
                </div>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#1f5fbf', whiteSpace: 'nowrap' }}>
                  查看 →
                </span>
              </article>
            )
          })}
        </div>
      ) : (
        <>
          {/* 顶部：四类视觉分布带 + 月度堆叠柱状趋势 SVG */}
          <div className="panel pad cm-split-ana" style={{ marginBottom: 16 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>四类同行动态分布（点击分类联动筛选）</strong>
                <button
                  type="button"
                  onClick={() => setCat('')}
                  style={{
                    border: '1px solid rgba(11,37,69,0.14)',
                    borderRadius: 6,
                    padding: '2px 9px',
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: !cat ? '#0b2545' : '#f7f9fb',
                    color: !cat ? '#ffffff' : '#3d4754',
                  }}
                >
                  全部动态 ({allItems.length})
                </button>
              </div>
              <div className="cm-split-2" style={{ gap: 10 }}>
                {catSummary.map((c) => {
                  const active = cat === c.name
                  return (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => setCat(active ? '' : c.name)}
                      style={{
                        textAlign: 'left',
                        background: active ? '#ffffff' : '#f7f9fb',
                        border: active ? `1.5px solid ${c.meta.color}` : '1px solid rgba(11,37,69,0.1)',
                        borderRadius: 10,
                        padding: '10px 12px',
                        cursor: 'pointer',
                        display: 'grid',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 700, color: '#0b2545', fontSize: 13 }}>
                          <span
                            style={{
                              width: 24,
                              height: 24,
                              borderRadius: 6,
                              background: c.meta.bg,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <NewsCatIcon category={c.name} size={14} />
                          </span>
                          {c.name}
                        </span>
                        <span style={{ fontSize: 13, fontWeight: 800, color: '#0b2545', fontVariantNumeric: 'tabular-nums' }}>
                          {c.count} <small style={{ fontWeight: 600, color: '#5a6570' }}>条 ({c.pct}%)</small>
                        </span>
                      </div>
                      <div style={{ height: 6, borderRadius: 999, background: '#e4eaf0', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${Math.max(c.pct, c.count > 0 ? 12 : 0)}%`, background: c.meta.color, borderRadius: 999 }} />
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 右侧：月度堆叠柱状趋势 SVG */}
            <div style={{ borderLeft: '1px solid rgba(11,37,69,0.08)', paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>月度动态趋势</strong>
                <span className="tag">共 {allItems.length} 条</span>
              </div>
              <svg viewBox="0 0 420 144" width="100%" style={{ display: 'block' }} role="img" aria-label="同行动态月度柱状分布图">
                {[24, 54, 84, 114].map((y) => (
                  <line
                    key={y}
                    x1="18"
                    y1={y}
                    x2="318"
                    y2={y}
                    stroke={y === 114 ? 'rgba(11,37,69,0.18)' : 'rgba(11,37,69,0.08)'}
                    strokeDasharray={y === 114 ? undefined : '3 3'}
                  />
                ))}
                {monthlyBars.map((m, idx) => {
                  const maxTot = Math.max(1, ...monthlyBars.map((b) => b.total))
                  const step = 280 / Math.max(monthlyBars.length, 1)
                  const x = 32 + idx * step + (step - 26) / 2
                  const catsOrder = ['里程碑', '工期创优', '造价创优', '停复工']
                  let curY = 114
                  return (
                    <g key={m.ym}>
                      {catsOrder.map((cname) => {
                        const cnt = m.counts[cname] || 0
                        if (!cnt) return null
                        const h = Math.max(8, Math.round((cnt / maxTot) * 78))
                        curY -= h + 1
                        return (
                          <rect
                            key={cname}
                            x={x}
                            y={curY}
                            width="26"
                            height={h}
                            rx="2.5"
                            fill={NEWS_CAT_META[cname].color}
                          />
                        )
                      })}
                      <text x={x + 13} y={Math.max(16, curY - 4)} textAnchor="middle" fontSize="10" fontWeight="700" fill="#0b2545">
                        {m.total}
                      </text>
                      <text x={x + 13} y="132" textAnchor="middle" fontSize="10.5" fill="#5a6570">
                        {m.label}
                      </text>
                    </g>
                  )
                })}
                <g transform="translate(332, 26)">
                  {(['里程碑', '工期创优', '造价创优', '停复工'] as const).map((cname, i) => (
                    <g key={cname} transform={`translate(0, ${i * 22})`}>
                      <rect x="0" y="0" width="9" height="9" rx="2" fill={NEWS_CAT_META[cname].color} />
                      <text x="14" y="8.5" fontSize="11" fill="#3d4754">
                        {cname}
                      </text>
                    </g>
                  ))}
                </g>
              </svg>
            </div>
          </div>

          {/* 工具栏 */}
          <div className="toolbar" style={{ justifyContent: 'space-between' }}>
            <div className="tabs">
              <button type="button" className={!cat ? 'active' : ''} onClick={() => setCat('')}>
                全部
              </button>
              {cats.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={cat === c ? 'active' : ''}
                  onClick={() => setCat(c)}
                >
                  {c}
                </button>
              ))}
            </div>
            <div>
              {!user ? (
                <span className="hint">登录普通用户后可投稿、点赞与评论</span>
              ) : user.permissions.includes('content:submit') ? (
                <button type="button" className="btn btn-primary" onClick={() => setNewsForm(true)}>
                  投稿同行动态 +
                </button>
              ) : (
                <span className="hint">当前身份不可投稿（需要 content:submit 权限）</span>
              )}
            </div>
          </div>

          {/* 垂直日期工程事件时间线 */}
          <div style={{ display: 'grid', gap: 14 }}>
            {filteredItems.map((n, idx) => {
              const catName = String(n.category || '里程碑')
              const meta = NEWS_CAT_META[catName] || NEWS_CAT_META['里程碑']
              const dateStr = shortDate(n.createdAt || n.updatedAt)
              const sourceUrl = typeof n.sourceUrl === 'string' ? n.sourceUrl.trim() : ''
              return (
                <article key={String(n.id)} className="cm-tl-item">
                  {/* 左侧日期 */}
                  <div style={{ textAlign: 'right', paddingTop: 10 }}>
                    <strong style={{ display: 'block', fontSize: 13, color: '#0b2545', fontVariantNumeric: 'tabular-nums' }}>
                      {dateStr}
                    </strong>
                    <span style={{ fontSize: 11, color: '#5a6570' }}>#{String(idx + 1).padStart(2, '0')}</span>
                  </div>

                  {/* 中央竖轴与彩色 SVG 节点 */}
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%' }}>
                    <span
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        background: meta.bg,
                        border: `2px solid ${meta.color}`,
                        display: 'grid',
                        placeItems: 'center',
                        marginTop: 8,
                        flexShrink: 0,
                      }}
                    >
                      <NewsCatIcon category={catName} size={13} />
                    </span>
                    {idx < filteredItems.length - 1 && (
                      <div style={{ width: 2, flex: 1, minHeight: 24, background: 'rgba(11,37,69,0.12)', marginTop: 4 }} />
                    )}
                  </div>

                  {/* 右侧动态卡片 */}
                  <div
                    className="panel pad cm-card-hover"
                    style={{ borderLeft: `4px solid ${meta.color}`, display: 'grid', gap: 8 }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '2px 9px',
                          borderRadius: 999,
                          background: meta.bg,
                          color: meta.color,
                          fontSize: 11.5,
                          fontWeight: 700,
                        }}
                      >
                        {catName}
                      </span>
                      <span
                        style={{
                          padding: '2px 9px',
                          borderRadius: 999,
                          background: '#f7f9fb',
                          border: '1px solid rgba(11,37,69,0.1)',
                          color: '#5a6570',
                          fontSize: 11,
                        }}
                      >
                        来源：{String(n.sourceLabel)}
                        {sourceUrl ? (
                          <>
                            {' '}·{' '}
                            <a href={sourceUrl} target="_blank" rel="noreferrer" style={{ color: '#1f5fbf', fontWeight: 700 }}>
                              来源链接
                            </a>
                          </>
                        ) : (
                          ' · 无外链（不编造出处）'
                        )}
                      </span>
                    </div>

                    <h3
                      style={{ margin: 0, fontSize: 16, color: '#0b2545', cursor: 'pointer' }}
                      onClick={() => navigate(`/knowledge/peers/${String(n.id)}`)}
                    >
                      {String(n.title)}
                    </h3>
                    <p style={{ margin: 0, fontSize: 13, color: '#3d4754', lineHeight: 1.6 }}>
                      {String(n.summary || '暂无摘要')}
                    </p>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 8,
                        paddingTop: 8,
                        borderTop: '1px solid rgba(11,37,69,0.08)',
                        fontSize: 12,
                      }}
                    >
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, color: '#5a6570' }}>
                        <span>投稿：{String(n.submitterDisplay || '示例编辑部')}</span>
                        <span
                          style={{
                            padding: '1px 8px',
                            borderRadius: 6,
                            background: '#f7f9fb',
                            border: '1px solid rgba(11,37,69,0.1)',
                          }}
                        >
                          赞 {String(n.likeCount ?? 0)} · 评 {String(n.commentCount ?? 0)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => navigate(`/knowledge/peers/${String(n.id)}`)}
                      >
                        查看详情 →
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}

      {newsForm && (
        <SubmitNews
          onClose={() => setNewsForm(false)}
          onSaved={() => setReloadTick((t) => t + 1)}
        />
      )}
    </section>
  )
}

function SubmitNews({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [category, setCategory] = useState('里程碑')
  const [sourceLabel, setSourceLabel] = useState('用户投稿（示例）')
  const [sourceUrl, setSourceUrl] = useState('')
  const [saved, setSaved] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = () => {
    if (!title.trim()) {
      setMsg('请填写标题')
      return
    }
    setBusy(true)
    setMsg('')
    const payload: Record<string, unknown> = {
      category,
      title: title.trim(),
      summary,
      sourceLabel: sourceLabel.trim() || '用户投稿（示例）',
    }
    if (sourceUrl.trim()) payload.sourceUrl = sourceUrl.trim()
    client
      .submitNews(payload)
      .then(() => {
        setSaved(true)
        onSaved()
      })
      .catch((err: Error) => setMsg(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <Modal onClose={onClose} title="投稿新闻（保存为草稿）">
      {saved ? (
        <div>
          <p>已保存为草稿，请到「提交与审核」页面送审。</p>
          <div className="meta-row">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                onClose()
                navigate('/contribute')
              }}
            >
              前往「提交与审核」
            </button>
          </div>
        </div>
      ) : (
        <>
          <label className="field">
            分类
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {['停复工', '工期创优', '造价创优', '里程碑'].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            标题
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            摘要
            <textarea value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <label className="field">
            来源说明
            <input value={sourceLabel} onChange={(e) => setSourceLabel(e.target.value)} />
          </label>
          <label className="field">
            来源链接（可选）
            <input
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="没有真实来源可留空"
            />
          </label>
          {msg && <p className="hint">{msg}</p>}
          <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>
            {busy ? '保存中…' : '保存草稿'}
          </button>
        </>
      )}
    </Modal>
  )
}

const FCD_COD_MILESTONES = [
  { label: 'FCD', offset: '0m', x: 68, y: 118 },
  { label: '主体土建', offset: '+18m', x: 192, y: 88 },
  { label: '穹顶吊装', offset: '+32m', x: 326, y: 68 },
  { label: '主设备安装', offset: '+40m', x: 456, y: 50 },
  { label: '冷态调试', offset: '+46m', x: 582, y: 34 },
  { label: '装料', offset: '+53m', x: 706, y: 22 },
  { label: 'COD 商运', offset: '+58m', x: 820, y: 16 },
]

function inferMilestoneIndex(title: string, summary: string) {
  const s = `${title} ${summary}`
  if (s.includes('商运') || s.includes('COD') || s.includes('并网')) return 6
  if (s.includes('装料')) return 5
  if (s.includes('冷试') || s.includes('热试') || s.includes('调试')) return 4
  if (s.includes('安装') || s.includes('主管道') || s.includes('蒸发器') || s.includes('扣盖')) return 3
  if (s.includes('穹顶') || s.includes('吊装')) return 2
  if (s.includes('土建') || s.includes('海工') || s.includes('钢筋')) return 1
  if (s.includes('FCD') || s.includes('开工')) return 0
  return 2
}

export function NewsDetailPage({
  id,
  user,
}: {
  id: string
  user: SessionUser | null
}) {
  const [item, setItem] = useState<Record<string, unknown> | null>(null)
  const [comments, setComments] = useState<CommentItem[]>([])
  const [commentsError, setCommentsError] = useState('')
  const [banner, setBanner] = useState('示例数据，非生产数据')
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [likeHint, setLikeHint] = useState('')

  const loadItem = () => {
    client
      .newsItem(id)
      .then((r) => {
        setItem(r.item)
        if (r.exampleBanner) setBanner(r.exampleBanner)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoaded(true))
  }
  const loadComments = () => {
    client
      .comments('news', id)
      .then((r) => {
        setComments(r.items)
        setCommentsError('')
      })
      .catch((e: Error) => setCommentsError(e.message))
  }
  const load = () => {
    loadItem()
    loadComments()
  }

  useEffect(() => {
    let cancelled = false
    setItem(null)
    setComments([])
    setCommentsError('')
    setError('')
    setLikeHint('')
    setLoaded(false)
    client
      .newsItem(id)
      .then((r) => {
        if (cancelled) return
        setItem(r.item)
        if (r.exampleBanner) setBanner(r.exampleBanner)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })
    client
      .comments('news', id)
      .then((r) => {
        if (cancelled) return
        setComments(r.items)
        setCommentsError('')
      })
      .catch((e: Error) => {
        if (!cancelled) setCommentsError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  if (error) return <section className="module"><p>{error}</p></section>
  if (!item) return <section className="module"><p>{loaded ? '暂无内容' : '正在读取详情…'}</p></section>

  const sourceUrl = typeof item.sourceUrl === 'string' ? item.sourceUrl.trim() : ''
  const catName = String(item.category || '里程碑')
  const meta = NEWS_CAT_META[catName] || NEWS_CAT_META['里程碑']
  const activeIdx = inferMilestoneIndex(String(item.title || ''), String(item.summary || ''))
  const anchor = FCD_COD_MILESTONES[activeIdx]

  const donePath = FCD_COD_MILESTONES.slice(0, activeIdx + 1)
    .map((m, i) => `${i === 0 ? 'M' : 'L'} ${m.x} ${m.y}`)
    .join(' ')
  const todoPath = FCD_COD_MILESTONES.slice(activeIdx)
    .map((m, i) => `${i === 0 ? 'M' : 'L'} ${m.x} ${m.y}`)
    .join(' ')

  return (
    <section className="module workspace-module">
      <ScopedStyles />
      <div className="module-head">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '3px 10px',
                borderRadius: 999,
                background: meta.bg,
                color: meta.color,
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              <NewsCatIcon category={catName} size={13} />
              {catName}
            </span>
            <span className="hint">{shortDate(item.createdAt || item.updatedAt)}</span>
          </div>
          <h2>{String(item.title)}</h2>
          <p className="module-desc">{String(item.summary)}</p>
        </div>
        <div className="module-head-side">
          <ExampleBanner text={banner} />
          <button type="button" className="btn btn-outline" onClick={() => navigate('/knowledge/peers')}>
            ← 返回同行动态
          </button>
        </div>
      </div>

      <div className="cm-detail-grid">
        {/* 左主列 */}
        <div style={{ display: 'grid', gap: 16 }}>
          {/* FCD -> COD 7 节点基准进度曲线锚定图 SVG */}
          <div className="panel pad" style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 15, color: '#0b2545' }}>
                本动态在核电建造 FCD → COD 七节点基准曲线中的位置坐标
              </strong>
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
                当前定位：{anchor.label}（{anchor.offset} · 示例参照）
              </span>
            </div>

            <div style={{ background: '#f7f9fb', border: '1px solid rgba(11,37,69,0.08)', borderRadius: 10, padding: '8px 6px' }}>
              <svg viewBox="0 0 880 176" width="100%" style={{ display: 'block' }} role="img" aria-label="FCD 到 COD 七节点基准曲线锚定图">
                <line x1="40" y1="128" x2="846" y2="128" stroke="#dce2e8" strokeWidth="1" />
                {donePath && <path d={donePath} fill="none" stroke="#1f7a4d" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />}
                {todoPath && <path d={todoPath} fill="none" stroke="#9aa6b2" strokeWidth="2.5" strokeDasharray="6 4" strokeLinecap="round" strokeLinejoin="round" />}

                {FCD_COD_MILESTONES.map((m, i) => {
                  const isCurrent = i === activeIdx
                  const isDone = i < activeIdx
                  const calloutX = Math.max(96, Math.min(784, m.x))
                  return (
                    <g key={m.label}>
                      {isCurrent && (
                        <>
                          <circle cx={m.x} cy={m.y} r="15" fill="#1f5fbf" fillOpacity="0.16" />
                          <circle cx={m.x} cy={m.y} r="9.5" fill="#ffffff" stroke="#1f5fbf" strokeWidth="3" />
                          <circle cx={m.x} cy={m.y} r="4.5" fill="#1f5fbf" />
                          <rect x={calloutX - 88} y="4" width="176" height="24" rx="12" fill="#1f5fbf" />
                          <text x={calloutX} y="20" textAnchor="middle" fontSize="11" fontWeight="700" fill="#ffffff">
                            本动态锚定节点：{m.label}
                          </text>
                        </>
                      )}
                      {!isCurrent && (
                        <circle
                          cx={m.x}
                          cy={m.y}
                          r="6"
                          fill={isDone ? '#1f7a4d' : '#ffffff'}
                          stroke={isDone ? '#1f7a4d' : '#8eabc8'}
                          strokeWidth="2"
                        />
                      )}
                      <text
                        x={m.x}
                        y="148"
                        textAnchor="middle"
                        fontSize={isCurrent ? '12' : '11'}
                        fontWeight={isCurrent ? '800' : '700'}
                        fill={isCurrent ? '#1f5fbf' : '#0b2545'}
                      >
                        {m.label}
                        {isCurrent ? ' ★' : ''}
                      </text>
                      <text x={m.x} y="164" textAnchor="middle" fontSize="10.5" fill={isCurrent ? '#1f5fbf' : '#5a6570'}>
                        {m.offset}
                      </text>
                    </g>
                  )
                })}
              </svg>
            </div>
          </div>

          {/* 核心看点结构化 3 列卡片 */}
          <div className="cm-grid-3">
            <article className="panel pad" style={{ borderTop: `3px solid ${meta.color}`, display: 'grid', gap: 6, alignContent: 'start' }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: meta.color }}>01 节点进展要点</span>
              <p style={{ margin: 0, fontSize: 13, color: '#1f2933', lineHeight: 1.55 }}>
                {String(item.summary || '暂无摘要说明')}
              </p>
            </article>
            <article className="panel pad" style={{ borderTop: '3px solid #1f7a4d', display: 'grid', gap: 6, alignContent: 'start' }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: '#1f7a4d' }}>02 工程管理对标意义</span>
              <p style={{ margin: 0, fontSize: 13, color: '#1f2933', lineHeight: 1.55 }}>
                聚焦「{catName}」维度，用于辅助对照核电建设关键路径组织、接口协同及窗口风险识别。
              </p>
            </article>
            <article className="panel pad" style={{ borderTop: '3px solid #d97706', display: 'grid', gap: 6, alignContent: 'start' }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: '#7a5410' }}>03 消息来源与边界</span>
              <p style={{ margin: 0, fontSize: 13, color: '#1f2933', lineHeight: 1.55 }}>
                来源：{String(item.sourceLabel)}。
                {sourceUrl ? '已登记外部参考链接。' : '未提供外部链接时明确标示无外链，不编造消息出处。'}
              </p>
            </article>
          </div>

          {/* 互动点赞与审核评论区 */}
          <div className="panel pad">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 10,
                paddingBottom: 12,
                borderBottom: '1px solid rgba(11,37,69,0.1)',
                marginBottom: 12,
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    client
                      .engage({ targetType: 'news', targetId: id, eventType: 'like' })
                      .then(() => {
                        setLikeHint('已记录点赞（同人同日去重）')
                        load()
                      })
                      .catch((err: Error) => setLikeHint(err.message))
                  }
                >
                  👍 点赞 ({String(item.likeCount ?? 0)})
                </button>
                <span className="tag">已发布评论 {String(item.commentCount ?? comments.length)}</span>
              </div>
              {likeHint && <span className="hint">{likeHint}</span>}
            </div>

            <div
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                background: '#fff6df',
                border: '1px solid #f0d7a2',
                color: '#7a5410',
                fontSize: 12,
                marginBottom: 12,
              }}
            >
              <strong>审核说明：</strong>评论须审核发布后才公开，严禁录入涉密或未公开真实项目数据。
            </div>

            <CommentSection comments={comments} error={commentsError} />
            <CommentBox user={user} targetType="news" targetId={id} onDone={load} />
          </div>
        </div>

        {/* 右侧吸顶溯源栏 */}
        <aside className="cm-sticky-side">
          <div className="panel pad" style={{ display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 15, color: '#0b2545' }}>来源核验与溯源信息</h3>
            <div style={{ display: 'grid', gap: 6, fontSize: 12 }}>
              {[
                ['动态分类', catName],
                ['来源说明', String(item.sourceLabel || '示例编辑部')],
                ['投稿人', String(item.submitterDisplay || '示例编辑部')],
                ['发布时间', formatBeijing(String(item.createdAt || ''))],
              ].map(([k, v]) => (
                <div
                  key={k}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 9px',
                    borderRadius: 7,
                    background: '#f7f9fb',
                  }}
                >
                  <span style={{ color: '#5a6570' }}>{k}</span>
                  <strong style={{ color: '#0b2545', textAlign: 'right' }}>{v}</strong>
                </div>
              ))}
            </div>
            {sourceUrl ? (
              <a className="btn btn-outline" href={sourceUrl} target="_blank" rel="noreferrer">
                打开登记的来源链接 ↗
              </a>
            ) : (
              <p className="hint" style={{ margin: 0 }}>
                无外链：没有真实来源时标明待接入，不编造消息出处。
              </p>
            )}
          </div>

          <div className="panel pad" style={{ display: 'grid', gap: 8 }}>
            <strong style={{ fontSize: 13.5, color: '#0b2545' }}>关联知识入口</strong>
            <button type="button" className="btn btn-outline" onClick={() => navigate('/topics')}>
              浏览先进建造技术专题 →
            </button>
            <button type="button" className="btn btn-outline" onClick={() => navigate('/knowledge/experience')}>
              浏览经验反馈与良好实践 →
            </button>
          </div>
        </aside>
      </div>
    </section>
  )
}

/* ============================================================================
 * 3. TopicsModule & TopicDetailPage
 * ========================================================================== */

export function TopicsModule({
  compact = false,
  action,
}: {
  compact?: boolean
  action?: React.ReactNode
}) {
  const [items, setItems] = useState<Array<Record<string, unknown>>>([])
  const [stageFilter, setStageFilter] = useState<string>('all')
  const [banner, setBanner] = useState('示例数据，非生产数据')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    client
      .topics()
      .then((r) => {
        if (cancelled) return
        setItems(r.items)
        if (r.exampleBanner) setBanner(r.exampleBanner)
        setError('')
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const enriched = useMemo(() => {
    return items.map((t, idx) => {
      const stageId = normalizeTopicStage(String(t.stageId || ''), String(t.title || ''), String(t.id || ''))
      const iconId = inferTopicIcon(String(t.heroIcon || ''), String(t.id || ''), String(t.title || ''))
      const stageObj = TOPIC_STAGES.find((s) => s.id === stageId) || TOPIC_STAGES[0]
      const relatedCount = Array.isArray(t.relatedPracticeIds) ? t.relatedPracticeIds.length : 0
      return { raw: t, code: `T-${String(idx + 1).padStart(2, '0')}`, stageId, iconId, stageObj, relatedCount }
    })
  }, [items])

  const visible = useMemo(() => {
    if (compact) return enriched.slice(0, 3)
    if (stageFilter === 'all') return enriched
    return enriched.filter((x) => x.stageId === stageFilter)
  }, [enriched, compact, stageFilter])

  const stageSpan: Record<string, { x: number; w: number; color: string }> = {
    civil: { x: 248, w: 186, color: '#0b2545' },
    lift: { x: 446, w: 190, color: '#1f5fbf' },
    install: { x: 646, w: 190, color: '#2563a6' },
    commission: { x: 846, w: 196, color: '#1f7a4d' },
  }

  return (
    <section className="module" id="topics">
      <ScopedStyles />
      <div className="module-head">
        <div>
          <h2>先进建造技术专题</h2>
          <p className="module-desc">
            {compact
              ? '专题讲技术是什么、适用于什么、边界在哪里（工程蓝视觉标识，与经验反馈严格区分）。'
              : '专题讲技术是什么、适用于什么、边界在哪里；现场问题、做法与效果属于经验反馈，二者互相链接不重复刊登。'}
          </p>
        </div>
        <div className="module-head-side module-head-side-row">
          {action}
          <ExampleBanner text={banner} />
        </div>
      </div>

      {/* 完整页顶部：核电建造阶段 × 先进技术应用图谱 SVG */}
      {!compact && enriched.length > 0 && (
        <div className="panel pad" style={{ marginBottom: 20, display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <strong style={{ fontSize: 16, color: '#0b2545' }}>核电建造阶段 × 先进技术应用图谱</strong>
            <div className="tabs">
              <button
                type="button"
                className={stageFilter === 'all' ? 'active' : ''}
                onClick={() => setStageFilter('all')}
              >
                全部阶段 ({enriched.length})
              </button>
              {TOPIC_STAGES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={stageFilter === st.id ? 'active' : ''}
                  onClick={() => setStageFilter(stageFilter === st.id ? 'all' : st.id)}
                >
                  {st.short}
                </button>
              ))}
            </div>
          </div>

          <div style={{ border: '1px solid rgba(11,37,69,0.1)', borderRadius: 10, overflow: 'hidden', background: '#f7f9fb' }}>
            <svg
              viewBox={`0 0 1280 ${Math.max(120, 62 + enriched.length * 42)}`}
              width="100%"
              style={{ display: 'block' }}
              role="img"
              aria-label="核电建造阶段与先进技术应用泳道图谱"
            >
              <defs>
                <pattern id="topicsAtlasGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                  <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#e5ecf2" strokeWidth="0.8" />
                </pattern>
              </defs>
              <rect width="1280" height={62 + enriched.length * 42} fill="#f7f9fb" />
              <rect width="1280" height={62 + enriched.length * 42} fill="url(#topicsAtlasGrid)" />

              {/* 列头 */}
              <rect x="12" y="10" width="222" height="34" rx="6" fill="#e8eef5" stroke="rgba(11,37,69,0.12)" />
              <text x="24" y="31" fontSize="12" fontWeight="700" fill="#0b2545">
                先进建造技术泳道
              </text>

              <polygon points="242,10 430,10 442,27 430,44 242,44" fill="#0b2545" style={{ cursor: 'pointer' }} onClick={() => setStageFilter(stageFilter === 'civil' ? 'all' : 'civil')} />
              <text x="338" y="31" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff" style={{ pointerEvents: 'none' }}>
                01 土建施工
              </text>

              <polygon points="438,10 630,10 642,27 630,44 438,44 450,27" fill="#1f5fbf" style={{ cursor: 'pointer' }} onClick={() => setStageFilter(stageFilter === 'lift' ? 'all' : 'lift')} />
              <text x="542" y="31" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff" style={{ pointerEvents: 'none' }}>
                02 穹顶与重件吊装
              </text>

              <polygon points="638,10 830,10 842,27 830,44 638,44 650,27" fill="#2563a6" style={{ cursor: 'pointer' }} onClick={() => setStageFilter(stageFilter === 'install' ? 'all' : 'install')} />
              <text x="742" y="31" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff" style={{ pointerEvents: 'none' }}>
                03 核岛/常规岛安装
              </text>

              <polygon points="838,10 1044,10 1056,27 1044,44 838,44 850,27" fill="#1f7a4d" style={{ cursor: 'pointer' }} onClick={() => setStageFilter(stageFilter === 'commission' ? 'all' : 'commission')} />
              <text x="948" y="31" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff" style={{ pointerEvents: 'none' }}>
                04 联合调试与数字化移交
              </text>

              <rect x="1064" y="10" width="204" height="34" rx="6" fill="#eef3f8" stroke="rgba(11,37,69,0.12)" />
              <text x="1166" y="31" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0b2545">
                适用焦点与跳转
              </text>

              {/* 纵向辅助线 */}
              {[442, 642, 842, 1056].map((lx) => (
                <line key={lx} x1={lx} y1="50" x2={lx} y2={56 + enriched.length * 42} stroke="rgba(11,37,69,0.12)" strokeDasharray="4 4" />
              ))}

              {/* 泳道行 */}
              {enriched.map((item, idx) => {
                const y = 54 + idx * 42
                const span = stageSpan[item.stageId] || stageSpan.civil
                const dimmed = stageFilter !== 'all' && stageFilter !== item.stageId
                return (
                  <g
                    key={String(item.raw.id)}
                    style={{ cursor: 'pointer', opacity: dimmed ? 0.28 : 1 }}
                    onClick={() => navigate(`/topics/${String(item.raw.id)}`)}
                  >
                    <rect
                      x="12"
                      y={y}
                      width="1256"
                      height="36"
                      rx="6"
                      fill={idx % 2 === 0 ? '#ffffff' : '#f4f7fa'}
                      stroke="rgba(11,37,69,0.06)"
                    />
                    <rect x="20" y={y + 9} width="38" height="18" rx="4" fill={item.stageObj.soft} />
                    <text x="39" y={y + 22} textAnchor="middle" fontSize="10.5" fontWeight="700" fill={item.stageObj.color}>
                      {item.code}
                    </text>
                    <text x="66" y={y + 22} fontSize="12" fontWeight="700" fill="#0b2545">
                      {truncateText(item.raw.title, 12)}
                    </text>

                    {/* 阶段跨度条 */}
                    <rect x={span.x} y={y + 12} width={span.w} height="12" rx="6" fill={span.color} fillOpacity="0.86" />
                    <circle cx={span.x + 6} cy={y + 18} r="4" fill="#ffffff" stroke={span.color} strokeWidth="1.8" />
                    <circle cx={span.x + span.w - 6} cy={y + 18} r="4" fill={span.color} stroke="#ffffff" strokeWidth="1.5" />

                    {/* 右侧关联与点击提示 */}
                    <text x="1076" y={y + 22} fontSize="11" fill="#3d4754">
                      关联经验 {item.relatedCount} 篇
                    </text>
                    <text x="1256" y={y + 22} textAnchor="end" fontSize="11" fontWeight="700" fill="#1f5fbf">
                      进入专题 →
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>
          <p className="hint" style={{ margin: 0 }}>
            点击阶段箭头或上方阶段胶囊筛选下方专题卡片；点击任意技术泳道直接进入技术专题详情。
          </p>
        </div>
      )}

      {error ? (
        <p className="hint">{error}</p>
      ) : visible.length === 0 ? (
        <p className="hint">暂无匹配技术专题</p>
      ) : (
        <div className="cm-grid-3">
          {visible.map(({ raw: t, code, iconId, stageObj, relatedCount }) => (
            <article
              key={String(t.id)}
              className="panel cm-card-hover"
              onClick={() => navigate(`/topics/${String(t.id)}`)}
              style={{
                cursor: 'pointer',
                borderTop: '3px solid #1f5fbf',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              {/* 纯 SVG 工程原理简图或上传图片 */}
              <div style={{ padding: '10px 10px 0' }}>
                <TopicHeroSchematic
                  iconId={iconId}
                  imageData={t.heroImageData ? String(t.heroImageData) : null}
                  title={String(t.title)}
                  compact
                />
              </div>

              <div style={{ padding: '12px 14px 14px', display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: stageObj.soft,
                      color: stageObj.color,
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {stageObj.label}
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#1f5fbf', fontVariantNumeric: 'tabular-nums' }}>
                    {code}
                  </span>
                </div>

                <h3 style={{ margin: 0, fontSize: 15.5, color: '#0b2545', lineHeight: 1.35 }}>{String(t.title)}</h3>
                <p style={{ margin: 0, fontSize: 12.5, color: '#3d4754', lineHeight: 1.5 }}>
                  {truncateText(t.summary || t.applicability, compact ? 52 : 76)}
                </p>

                {!compact && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: '#f7f9fb',
                      border: '1px solid rgba(11,37,69,0.07)',
                      fontSize: 11.5,
                    }}
                  >
                    <div>
                      <strong style={{ display: 'block', color: '#1f7a4d', marginBottom: 2 }}>● 适用工况</strong>
                      <span style={{ color: '#3d4754', lineHeight: 1.4 }}>{truncateText(t.applicability, 34)}</span>
                    </div>
                    <div style={{ borderLeft: '1px dashed rgba(11,37,69,0.12)', paddingLeft: 8 }}>
                      <strong style={{ display: 'block', color: '#7a5410', marginBottom: 2 }}>▲ 边界约束</strong>
                      <span style={{ color: '#3d4754', lineHeight: 1.4 }}>{truncateText(t.boundary, 34)}</span>
                    </div>
                  </div>
                )}

                <div
                  style={{
                    marginTop: 'auto',
                    paddingTop: 10,
                    borderTop: '1px solid rgba(11,37,69,0.08)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 12,
                  }}
                >
                  <span style={{ color: '#5a6570' }}>关联已发布经验 {relatedCount} 篇</span>
                  <span style={{ color: '#1f5fbf', fontWeight: 700 }}>进入专题详情 →</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

export function TopicDetailPage({ id }: { id: string }) {
  const [item, setItem] = useState<Record<string, unknown> | null>(null)
  const [banner, setBanner] = useState('示例数据，非生产数据')
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoaded(false)
    setError('')
    client
      .topic(id)
      .then((r) => {
        if (cancelled) return
        setItem(r.item)
        if (r.exampleBanner) setBanner(r.exampleBanner)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  if (error) return <section className="module"><p>{error}</p></section>
  if (!item) {
    return (
      <section className="module">
        <p>{loaded ? '暂无内容' : '正在读取专题…'}</p>
      </section>
    )
  }

  const related = (item.relatedPractices as Array<{ id: string; title: string }> | undefined) || []
  const metrics = Array.isArray(item.metrics) ? (item.metrics as TopicMetricItem[]) : []
  const steps = Array.isArray(item.steps) ? (item.steps as TopicStepItem[]) : []
  const attachments = Array.isArray(item.attachments) ? (item.attachments as TopicAttachmentItem[]) : []
  const stageId = normalizeTopicStage(String(item.stageId || ''), String(item.title || ''), String(item.id || ''))
  const stageObj = TOPIC_STAGES.find((s) => s.id === stageId) || TOPIC_STAGES[0]
  const iconId = inferTopicIcon(String(item.heroIcon || ''), String(item.id || ''), String(item.title || ''))

  return (
    <section className="module workspace-module">
      <ScopedStyles />
      <div className="module-head">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 999,
                background: stageObj.soft,
                color: stageObj.color,
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              {stageObj.label}
            </span>
            <span className="hint">技术原理 · 适用工况 · 工程边界</span>
          </div>
          <h2>{String(item.title)}</h2>
          <p className="module-desc">{String(item.summary)}</p>
        </div>
        <div className="module-head-side">
          <ExampleBanner text={banner} />
          <button type="button" className="btn btn-outline" onClick={() => navigate('/topics')}>
            ← 返回专题目录
          </button>
        </div>
      </div>

      <div className="cm-detail-grid">
        {/* 左侧主列 */}
        <div style={{ display: 'grid', gap: 16 }}>
          {/* 01 工程原理简图 */}
          <section className="panel pad" id="sec-schematic" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 15.5, color: '#0b2545' }}>01 工程机理与核心工艺示意图</strong>
              <span className="tag">纯矢量工程简图 / 专题附图</span>
            </div>
            <TopicHeroSchematic
              iconId={iconId}
              imageData={item.heroImageData ? String(item.heroImageData) : null}
              title={String(item.title)}
            />
          </section>

          {/* 02 关键工效可视化仪表 */}
          <section className="panel pad" id="sec-metrics" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 15.5, color: '#0b2545' }}>02 关键工效指标仪表</strong>
              <span className="hint" style={{ margin: 0 }}>
                示例参考区间，非已核实生产结论
              </span>
            </div>
            <TopicMetricGauges metrics={metrics} />
          </section>

          {/* 03 核心工序步骤流 */}
          <section className="panel pad" id="sec-steps" style={{ display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: 15.5, color: '#0b2545' }}>03 标准化实施工序流</strong>
            <TopicStepFlow steps={steps} />
          </section>

          {/* 04 适用工况（绿）与边界约束（琥珀）双栏卡片 */}
          <section className="cm-split-2" id="sec-boundary">
            <div className="panel pad" style={{ borderTop: '3px solid #1f7a4d', display: 'grid', gap: 8, alignContent: 'start' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>适用工况</strong>
                <span style={{ padding: '2px 8px', borderRadius: 999, background: '#e3f3eb', color: '#1f7a4d', fontSize: 11, fontWeight: 700 }}>
                  推荐应用场景
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 13.5, color: '#1f2933', lineHeight: 1.65 }}>
                {String(item.applicability || '待补充')}
              </p>
            </div>

            <div className="panel pad" style={{ borderTop: '3px solid #d97706', display: 'grid', gap: 8, alignContent: 'start' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>边界与约束</strong>
                <span style={{ padding: '2px 8px', borderRadius: 999, background: '#fff6df', color: '#7a5410', fontSize: 11, fontWeight: 700, border: '1px solid #f0d7a2' }}>
                  实施前置风险
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 13.5, color: '#1f2933', lineHeight: 1.65 }}>
                {String(item.boundary || '待补充')}
              </p>
            </div>
          </section>

          {/* 05 结构化技术说明与附件 */}
          <section className="panel pad" id="sec-body" style={{ display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: 15.5, color: '#0b2545' }}>04 技术说明与资料清单</strong>
            <p style={{ margin: 0, fontSize: 13.5, color: '#1f2933', lineHeight: 1.75, whiteSpace: 'pre-wrap' }}>
              {String(item.body || '暂无详细说明')}
            </p>
            {attachments.length > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 8, borderTop: '1px dashed rgba(11,37,69,0.12)' }}>
                {attachments.map((att, idx) => (
                  <span
                    key={`${att.name}-${idx}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 12px',
                      borderRadius: 8,
                      background: '#eef3f8',
                      border: '1px solid rgba(31,95,191,0.2)',
                      color: '#0b2545',
                      fontSize: 12,
                      fontWeight: 650,
                    }}
                  >
                    <span
                      style={{
                        padding: '1px 5px',
                        borderRadius: 4,
                        background: '#1f5fbf',
                        color: '#ffffff',
                        fontSize: 10,
                        fontWeight: 800,
                      }}
                    >
                      {String(att.ext || 'DOC').toUpperCase()}
                    </span>
                    <span>{att.name}</span>
                    {att.sizeText && <small style={{ color: '#5a6570' }}>({att.sizeText})</small>}
                  </span>
                ))}
              </div>
            ) : (
              <p className="hint" style={{ margin: 0 }}>
                相关公开资料：待接入（有正式来源后补充）。本专题为示例摘要，不是已核实的工程结论。
              </p>
            )}
          </section>
        </div>

        {/* 右侧吸顶边栏 */}
        <aside className="cm-sticky-side">
          <div className="panel pad" style={{ display: 'grid', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 14.5, color: '#0b2545' }}>章节速览</h3>
            {[
              ['#sec-schematic', '01 工程机理示意图'],
              ['#sec-metrics', '02 关键工效指标'],
              ['#sec-steps', '03 标准化实施工序'],
              ['#sec-boundary', '04 适用工况与边界'],
              ['#sec-body', '05 技术说明与资料'],
            ].map(([href, label]) => (
              <a
                key={href}
                href={href}
                style={{
                  padding: '6px 10px',
                  borderRadius: 7,
                  background: '#f7f9fb',
                  color: '#0b2545',
                  fontSize: 12.5,
                  fontWeight: 650,
                  borderLeft: '3px solid #1f5fbf',
                }}
              >
                {label}
              </a>
            ))}
          </div>

          <div className="panel pad" style={{ display: 'grid', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 14.5, color: '#0b2545' }}>专题溯源</h3>
            {[
              ['建造阶段', stageObj.label],
              ['更新时间', shortDate(item.updatedAt)],
              ['内容定位', '技术方法与工程边界'],
              ['数据性质', '示例文稿（非生产）'],
            ].map(([k, v]) => (
              <div
                key={k}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '6px 9px',
                  borderRadius: 7,
                  background: '#f7f9fb',
                  fontSize: 12,
                }}
              >
                <span style={{ color: '#5a6570' }}>{k}</span>
                <strong style={{ color: '#0b2545' }}>{v}</strong>
              </div>
            ))}
          </div>

          <div className="panel pad" style={{ display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 14.5, color: '#0b2545' }}>
              关联已发布经验 ({related.length})
            </h3>
            {related.length === 0 ? (
              <p className="hint" style={{ margin: 0 }}>暂无关联的已发布经验反馈条目。</p>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {related.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => navigate(`/knowledge/experience/${p.id}`)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: 9,
                      border: '1px solid rgba(31,122,77,0.25)',
                      background: '#f5fbf8',
                      cursor: 'pointer',
                      display: 'grid',
                      gap: 4,
                    }}
                  >
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#1f7a4d' }}>已发布现场经验</span>
                    <strong style={{ fontSize: 13, color: '#0b2545', lineHeight: 1.4 }}>{p.title}</strong>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: '#1f5fbf' }}>查看实践详情 →</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </section>
  )
}

/* ============================================================================
 * 4. HotModule (Podium + Interactive Stacked Heat SVG + Donut)
 * ========================================================================== */

export function HotModule({
  compact = false,
  action,
}: {
  compact?: boolean
  action?: React.ReactNode
}) {
  const [category, setCategory] = useState('all')
  const [windowDays, setWindowDays] = useState(7)
  const [sort, setSort] = useState<'clicks' | 'score'>('score')
  const [data, setData] = useState<Awaited<ReturnType<typeof client.hot>> | null>(null)
  const [selectedKey, setSelectedKey] = useState<string>('')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    const req = compact
      ? client.hot('all', 7, 'score')
      : client.hot(category, windowDays, sort)
    req
      .then((r) => {
        if (cancelled) return
        setData(r)
        setError('')
        if (r.items.length > 0) {
          const first = r.items[0]
          setSelectedKey(`${String(first.contentType)}-${String(first.id)}`)
        } else {
          setSelectedKey('')
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [category, windowDays, sort, compact])

  const wClick = Number(data?.weights?.click ?? 1)
  const wLike = Number(data?.weights?.like ?? 3)
  const wComment = Number(data?.weights?.comment ?? 5)

  const hotItems = useMemo(() => {
    const raw = data?.items || []
    return (compact ? raw.slice(0, 5) : raw.slice(0, 10)).map((it) => {
      const clicks = Number(it.clicks ?? 0)
      const likes = Number(it.likes ?? 0)
      const comments = Number(it.comments ?? 0)
      const clickPts = clicks * wClick
      const likePts = likes * wLike
      const commentPts = comments * wComment
      const score = Number(it.score ?? clickPts + likePts + commentPts)
      const cType = String(it.contentType)
      const typeLabel =
        cType === 'news' ? (compact ? '同行动态' : '同行新闻') : cType === 'experience' ? '经验反馈' : '良好实践'
      const typeColor = cType === 'news' ? '#1f5fbf' : cType === 'experience' ? '#d97706' : '#1f7a4d'
      const key = `${cType}-${String(it.id)}`
      const href =
        cType === 'news'
          ? `/knowledge/peers/${String(it.id)}`
          : `/knowledge/experience/${String(it.id)}`
      return {
        raw: it,
        key,
        rank: Number(it.rank ?? 0),
        title: String(it.title ?? ''),
        sourceLabel: String(it.sourceLabel ?? ''),
        cType,
        typeLabel,
        typeColor,
        clicks,
        likes,
        comments,
        clickPts,
        likePts,
        commentPts,
        score,
        href,
      }
    })
  }, [data, compact, wClick, wLike, wComment])

  const maxScore = Math.max(1, ...hotItems.map((x) => Math.max(x.score, x.clickPts + x.likePts + x.commentPts)))
  const selectedItem = hotItems.find((x) => x.key === selectedKey) || hotItems[0] || null

  const catTotals = useMemo(() => {
    const groups = [
      { id: 'news', label: '同行新闻', color: '#1f5fbf' },
      { id: 'good_practice', label: '良好实践', color: '#1f7a4d' },
      { id: 'experience', label: '经验反馈', color: '#d97706' },
    ]
    const sumAll = Math.max(1, hotItems.reduce((acc, it) => acc + it.score, 0))
    return groups.map((g) => {
      const pts = hotItems.filter((it) => it.cType === g.id).reduce((acc, it) => acc + it.score, 0)
      return { ...g, pts, pct: Math.round((pts / sumAll) * 100) }
    })
  }, [hotItems])

  return (
    <section className="module" id="hot">
      <ScopedStyles />
      <div className="module-head">
        <div>
          <h2>热门内容排行</h2>
          {!compact && (
            <p className="module-desc">
              仅纳入已审核发布内容。按时间窗口内去重有效点击、点赞与已审核评论加权计分；专题首期不进入热门榜单。
            </p>
          )}
        </div>
        <div className="module-head-side module-head-side-row">
          {!compact && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 10,
                background: '#ffffff',
                border: '1px solid rgba(11,37,69,0.1)',
                borderRadius: 999,
                padding: '5px 12px',
                fontSize: 12,
                fontWeight: 700,
                color: '#0b2545',
              }}
            >
              <span style={{ color: '#5a6570', fontWeight: 600 }}>公式</span>
              <span style={{ color: '#1f5fbf' }}>● 点击×{wClick}</span>
              <span style={{ color: '#1f7a4d' }}>● 点赞×{wLike}</span>
              <span style={{ color: '#d97706' }}>● 评论×{wComment}</span>
            </div>
          )}
          <span className="module-helper">{compact ? '近 7 日前五名' : '按窗口、指标与类型筛选'}</span>
          {action}
          <ExampleBanner text={data?.exampleBanner} />
        </div>
      </div>

      {compact ? (
        /* 首页精简模式：Top-5 排行 + 行内 3 段热度拆解迷你条 SVG */
        <div className="panel hot-board">
          {error ? (
            <p className="hint">{error}</p>
          ) : hotItems.length === 0 ? (
            <p className="hint">暂无内容</p>
          ) : (
            <ol className="hot-list">
              {hotItems.map((it) => {
                const denom = Math.max(1, it.clickPts + it.likePts + it.commentPts)
                const totalW = Math.max(24, Math.round((it.score / maxScore) * 140))
                const w1 = Math.round((it.clickPts / denom) * totalW)
                const w2 = Math.round((it.likePts / denom) * totalW)
                const w3 = Math.max(0, totalW - w1 - w2)
                return (
                  <li key={it.key} style={{ gridTemplateColumns: '34px 1fr 150px auto auto' }}>
                    <span className="hot-rank" style={{ color: it.rank <= 3 ? '#1f5fbf' : '#5a6570' }}>
                      {String(it.rank)}
                    </span>
                    <div>
                      <button type="button" className="hot-title" onClick={() => navigate(it.href)}>
                        {it.title}
                      </button>
                    </div>
                    <svg viewBox="0 0 144 14" width="144" height="14" role="img" aria-label={`热度拆解：点击${it.clicks} 点赞${it.likes} 评论${it.comments}`}>
                      <rect x="0" y="3" width="140" height="8" rx="4" fill="#e4eaf0" />
                      {w1 > 0 && <rect x="0" y="3" width={w1} height="8" rx="3" fill="#1f5fbf" />}
                      {w2 > 0 && <rect x={w1} y="3" width={w2} height="8" fill="#1f7a4d" />}
                      {w3 > 0 && <rect x={w1 + w2} y="3" width={w3} height="8" rx="3" fill="#d97706" />}
                    </svg>
                    <span className="tag" style={{ color: it.typeColor }}>
                      {it.typeLabel}
                    </span>
                    <strong style={{ fontSize: 13, color: '#0b2545', fontVariantNumeric: 'tabular-nums' }}>
                      {it.score} 分
                    </strong>
                  </li>
                )
              })}
            </ol>
          )}
          <p className="hint hot-note">
            首页展示近 7 日前五名，彩色条依次代表点击(×{wClick})、点赞(×{wLike})、评论(×{wComment})。专题首期不进入热门。示例数据，非生产数据。
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 18 }}>
          {/* 筛选工具条 */}
          <div className="panel pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div className="tabs">
                {[
                  { days: 7, label: '近 7 天' },
                  { days: 30, label: '近 30 天' },
                  { days: 365, label: '全部' },
                ].map((opt) => (
                  <button
                    key={opt.days}
                    type="button"
                    className={windowDays === opt.days ? 'active' : ''}
                    onClick={() => setWindowDays(opt.days)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="tabs">
                <button
                  type="button"
                  className={sort === 'score' ? 'active' : ''}
                  onClick={() => setSort('score')}
                >
                  综合互动分
                </button>
                <button
                  type="button"
                  className={sort === 'clicks' ? 'active' : ''}
                  onClick={() => setSort('clicks')}
                >
                  点击最高
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {(
                data?.categories || [
                  { id: 'all', label: '全部' },
                  { id: 'experience', label: '经验反馈' },
                  { id: 'good_practice', label: '良好实践' },
                  { id: 'news', label: '同行新闻' },
                ]
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  style={{
                    border: category === c.id ? '1px solid #0b2545' : '1px solid rgba(11,37,69,0.14)',
                    background: category === c.id ? '#0b2545' : '#f7f9fb',
                    color: category === c.id ? '#ffffff' : '#3d4754',
                    borderRadius: 999,
                    padding: '4px 12px',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {c.id === 'all' ? '全部类型' : c.label}
                </button>
              ))}
            </div>
          </div>

          {error ? (
            <div className="panel pad"><p className="hint">{error}</p></div>
          ) : hotItems.length === 0 ? (
            <div className="panel pad"><p className="hint">当前筛选窗口内暂无热门内容</p></div>
          ) : (
            <>
              {/* Top-3 可视化领奖台卡片组 */}
              <div className="cm-grid-3">
                {hotItems.slice(0, 3).map((it, idx) => {
                  const accent = idx === 0 ? '#d97706' : idx === 1 ? '#1f5fbf' : '#1f7a4d'
                  const focused = selectedItem?.key === it.key
                  const denom = Math.max(1, it.clickPts + it.likePts + it.commentPts)
                  const w1 = Math.round((it.clickPts / denom) * 200)
                  const w2 = Math.round((it.likePts / denom) * 200)
                  const w3 = Math.max(0, 200 - w1 - w2)
                  return (
                    <article
                      key={it.key}
                      className="panel pad cm-card-hover"
                      onClick={() => setSelectedKey(it.key)}
                      style={{
                        cursor: 'pointer',
                        borderTop: `4px solid ${accent}`,
                        boxShadow: focused ? `0 0 0 2px ${accent}33, 0 10px 24px rgba(16,35,61,0.09)` : undefined,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span
                          style={{
                            padding: '2px 10px',
                            borderRadius: 999,
                            background: idx === 0 ? '#fff6df' : idx === 1 ? '#eef3f8' : '#e3f3eb',
                            color: accent,
                            fontSize: 11.5,
                            fontWeight: 800,
                          }}
                        >
                          TOP 0{idx + 1}
                        </span>
                        <span className="tag" style={{ color: it.typeColor }}>
                          {it.typeLabel}
                        </span>
                      </div>
                      <h3 style={{ margin: 0, fontSize: 15, color: '#0b2545', lineHeight: 1.4 }}>{it.title}</h3>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                        <strong style={{ fontSize: 28, fontWeight: 800, color: '#071828', fontVariantNumeric: 'tabular-nums' }}>
                          {sort === 'clicks' ? it.clicks : it.score}
                        </strong>
                        <span style={{ fontSize: 12, color: '#5a6570' }}>
                          {sort === 'clicks' ? '次去重点击' : '综合互动分'}
                        </span>
                      </div>
                      <svg viewBox="0 0 200 10" width="100%" height="10" role="img" aria-label="热度构成条">
                        <rect x="0" y="1" width="200" height="8" rx="4" fill="#e4eaf0" />
                        {w1 > 0 && <rect x="0" y="1" width={w1} height="8" rx="3" fill="#1f5fbf" />}
                        {w2 > 0 && <rect x={w1} y="1" width={w2} height="8" fill="#1f7a4d" />}
                        {w3 > 0 && <rect x={w1 + w2} y="1" width={w3} height="8" rx="3" fill="#d97706" />}
                      </svg>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: '#5a6570', marginTop: 'auto' }}>
                        <span>点击 {it.clicks} · 赞 {it.likes} · 评 {it.comments}</span>
                        <button
                          type="button"
                          className="hot-title"
                          style={{ color: '#1f5fbf', fontSize: 12 }}
                          onClick={(e) => {
                            e.stopPropagation()
                            navigate(it.href)
                          }}
                        >
                          详情 →
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>

              {/* 交互式堆叠横向热度拆解图 + 右侧环形拆解与计分守则 */}
              <div className="cm-split-hot">
                <div className="panel pad" style={{ display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <strong style={{ fontSize: 15.5, color: '#0b2545' }}>热度堆叠横向拆解图</strong>
                      <p className="hint" style={{ margin: '2px 0 0' }}>
                        点击任意条同步查看右侧环形占比与权重计算式；点击标题直达详情。
                      </p>
                    </div>
                    <div style={{ display: 'inline-flex', gap: 10, fontSize: 11.5, color: '#3d4754' }}>
                      <span><i style={{ width: 9, height: 9, borderRadius: 2, background: '#1f5fbf', display: 'inline-block', marginRight: 4 }} />点击×{wClick}</span>
                      <span><i style={{ width: 9, height: 9, borderRadius: 2, background: '#1f7a4d', display: 'inline-block', marginRight: 4 }} />点赞×{wLike}</span>
                      <span><i style={{ width: 9, height: 9, borderRadius: 2, background: '#d97706', display: 'inline-block', marginRight: 4 }} />评论×{wComment}</span>
                    </div>
                  </div>

                  <svg
                    viewBox={`0 0 820 ${Math.max(120, hotItems.length * 52 + 12)}`}
                    width="100%"
                    style={{ display: 'block' }}
                    role="img"
                    aria-label="热门内容综合热度堆叠横向柱状图"
                  >
                    {hotItems.map((it, idx) => {
                      const y = idx * 52 + 6
                      const isSel = selectedItem?.key === it.key
                      const barMax = 410
                      const w1 = Math.round((it.clickPts / maxScore) * barMax)
                      const w2 = Math.round((it.likePts / maxScore) * barMax)
                      const w3 = Math.round((it.commentPts / maxScore) * barMax)
                      return (
                        <g key={it.key} style={{ cursor: 'pointer' }} onClick={() => setSelectedKey(it.key)}>
                          <rect
                            x="2"
                            y={y}
                            width="816"
                            height="44"
                            rx="8"
                            fill={isSel ? '#eef3f8' : idx % 2 === 0 ? '#f7f9fb' : '#ffffff'}
                            stroke={isSel ? '#1f5fbf' : 'rgba(11,37,69,0.07)'}
                            strokeWidth={isSel ? 1.5 : 1}
                          />
                          <text x="20" y={y + 27} fontSize="14" fontWeight="800" fill={idx < 3 ? '#1f5fbf' : '#5a6570'}>
                            {String(it.rank).padStart(2, '0')}
                          </text>
                          <text
                            x="48"
                            y={y + 20}
                            fontSize="12.5"
                            fontWeight="700"
                            fill="#0b2545"
                            onClick={(e) => {
                              e.stopPropagation()
                              navigate(it.href)
                            }}
                          >
                            {truncateText(it.title, 18)}
                          </text>
                          <text x="48" y={y + 36} fontSize="10.5" fill="#5a6570">
                            {it.typeLabel} · {truncateText(it.sourceLabel, 14)}
                          </text>

                          {/* 堆叠柱 */}
                          <rect x="302" y={y + 15} width={barMax} height="14" rx="7" fill="#e4eaf0" />
                          {w1 > 0 && <rect x="302" y={y + 15} width={w1} height="14" rx="4" fill="#1f5fbf" />}
                          {w2 > 0 && <rect x={302 + w1} y={y + 15} width={w2} height="14" fill="#1f7a4d" />}
                          {w3 > 0 && <rect x={302 + w1 + w2} y={y + 15} width={w3} height="14" rx="4" fill="#d97706" />}

                          <text x="802" y={y + 27} textAnchor="end" fontSize="13" fontWeight="800" fill="#0b2545">
                            {sort === 'clicks' ? `${it.clicks} 点击` : `${it.score} 分`}
                          </text>
                        </g>
                      )
                    })}
                  </svg>
                </div>

                {/* 右侧洞察列 */}
                <aside style={{ display: 'grid', gap: 14 }}>
                  {selectedItem && (
                    <div className="panel pad" style={{ display: 'grid', gap: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: 14.5, color: '#0b2545' }}>选中条目热度构成</strong>
                        <span className="tag" style={{ color: selectedItem.typeColor }}>
                          {selectedItem.typeLabel}
                        </span>
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#0b2545', lineHeight: 1.4 }}>
                        {selectedItem.title}
                      </div>
                      {(() => {
                        const c = 2 * Math.PI * 44
                        const tot = Math.max(1, selectedItem.clickPts + selectedItem.likePts + selectedItem.commentPts)
                        const d1 = (selectedItem.clickPts / tot) * c
                        const d2 = (selectedItem.likePts / tot) * c
                        const d3 = (selectedItem.commentPts / tot) * c
                        return (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                            <svg viewBox="0 0 120 120" width="116" height="116" style={{ flexShrink: 0 }} role="img" aria-label="选中条目热度环形图">
                              <circle cx="60" cy="60" r="44" fill="none" stroke="#e4eaf0" strokeWidth="14" />
                              <circle cx="60" cy="60" r="44" fill="none" stroke="#1f5fbf" strokeWidth="14" strokeDasharray={`${d1.toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 60 60)" />
                              <circle cx="60" cy="60" r="44" fill="none" stroke="#1f7a4d" strokeWidth="14" strokeDasharray={`${d2.toFixed(1)} ${c.toFixed(1)}`} strokeDashoffset={(-d1).toFixed(1)} transform="rotate(-90 60 60)" />
                              <circle cx="60" cy="60" r="44" fill="none" stroke="#d97706" strokeWidth="14" strokeDasharray={`${d3.toFixed(1)} ${c.toFixed(1)}`} strokeDashoffset={(-(d1 + d2)).toFixed(1)} transform="rotate(-90 60 60)" />
                              <text x="60" y="57" textAnchor="middle" fontSize="20" fontWeight="800" fill="#071828">
                                {selectedItem.score}
                              </text>
                              <text x="60" y="73" textAnchor="middle" fontSize="10" fill="#5a6570">
                                综合分
                              </text>
                            </svg>
                            <div style={{ display: 'grid', gap: 6, flex: 1, fontSize: 12 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: '#1f5fbf', fontWeight: 700 }}>● 点击分</span>
                                <strong>{selectedItem.clickPts} ({selectedItem.clicks}×{wClick})</strong>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: '#1f7a4d', fontWeight: 700 }}>● 点赞分</span>
                                <strong>{selectedItem.likePts} ({selectedItem.likes}×{wLike})</strong>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: '#d97706', fontWeight: 700 }}>● 评论分</span>
                                <strong>{selectedItem.commentPts} ({selectedItem.comments}×{wComment})</strong>
                              </div>
                            </div>
                          </div>
                        )
                      })()}
                      <button type="button" className="btn btn-outline" onClick={() => navigate(selectedItem.href)}>
                        打开该条目详情 →
                      </button>
                    </div>
                  )}

                  {/* 三类内容窗口热度贡献 */}
                  <div className="panel pad" style={{ display: 'grid', gap: 8 }}>
                    <strong style={{ fontSize: 14, color: '#0b2545' }}>三类内容窗口热度贡献</strong>
                    {catTotals.map((g) => (
                      <div key={g.id} style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontWeight: 700, color: '#0b2545' }}>{g.label}</span>
                          <span style={{ color: '#5a6570' }}>
                            {g.pts} 分 ({g.pct}%)
                          </span>
                        </div>
                        <div style={{ height: 7, borderRadius: 999, background: '#e4eaf0', overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${g.pct}%`, background: g.color, borderRadius: 999 }} />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* 计分守则 */}
                  <div className="panel pad" style={{ display: 'grid', gap: 8 }}>
                    <strong style={{ fontSize: 14, color: '#0b2545' }}>榜单计分守则</strong>
                    <div className="cm-split-2" style={{ gap: 8 }}>
                      {[
                        ['同人同日去重', '同用户当日打开同一详情仅记 1 次点击'],
                        ['评论审后计入', '仅已审核发布的评论计入加权得分'],
                        ['窗口与累计分列', '窗口得分与历史累计赞评口径分离'],
                        ['专题首期不入榜', '先进技术专题独立展示不参与排名'],
                      ].map(([t, d]) => (
                        <div key={t} style={{ padding: 8, borderRadius: 8, background: '#f7f9fb', border: '1px solid rgba(11,37,69,0.08)' }}>
                          <strong style={{ display: 'block', fontSize: 11.5, color: '#0b2545', marginBottom: 2 }}>{t}</strong>
                          <span style={{ fontSize: 11, color: '#5a6570', lineHeight: 1.4 }}>{d}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}

/* ============================================================================
 * 5. CriticalChainModule (CPM vs CCPM Gantt SVG + Buffer Fever + Methodology)
 * ========================================================================== */

function CcpmGanttCompareSvg() {
  return (
    <svg viewBox="0 0 1320 386" width="100%" style={{ display: 'block' }} role="img" aria-label="CPM 传统排程与 CCPM 关键链排程甘特缓冲对比图">
      {/* 上下背景区 */}
      <rect x="16" y="12" width="1288" height="162" rx="10" fill="#f7f9fb" stroke="rgba(11,37,69,0.1)" />
      <rect x="16" y="190" width="1288" height="184" rx="10" fill="#f7f9fb" stroke="rgba(31,95,191,0.24)" />

      {/* 垂直时间参考线 */}
      <g stroke="rgba(11,37,69,0.07)" strokeDasharray="4 4">
        {[250, 450, 650, 850, 1050, 1210].map((x) => (
          <line key={x} x1={x} y1="20" x2={x} y2="366" />
        ))}
      </g>

      {/* 上半区：传统关键路径法 (CPM) */}
      <rect x="30" y="24" width="180" height="26" rx="6" fill="#e4eaf0" />
      <text x="120" y="41" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0b2545">
        传统关键路径法 (CPM)
      </text>
      <text x="30" y="68" fontSize="11" fill="#5a6570">
        每项任务各自预留局部安全余量，
      </text>
      <text x="30" y="84" fontSize="11" fill="#5a6570">
        易被学生综合征与帕金森定律吞噬
      </text>

      {[
        { x: 250, name: '任务 A' },
        { x: 462, name: '任务 B' },
        { x: 674, name: '任务 C' },
        { x: 886, name: '任务 D' },
      ].map((t) => (
        <g key={t.name}>
          <rect x={t.x} y="40" width="126" height="36" rx="6" fill="#5a6570" />
          <text x={t.x + 63} y="62" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff">
            {t.name}
          </text>
          <rect x={t.x + 128} y="40" width="76" height="36" rx="6" fill="#eef2f6" stroke="#8a96a3" strokeDasharray="4 3" />
          <text x={t.x + 166} y="62" textAnchor="middle" fontSize="11" fontWeight="600" fill="#5a6570">
            局部余量
          </text>
        </g>
      ))}

      {/* CPM 交付线 */}
      <line x1="1096" y1="28" x2="1096" y2="164" stroke="#b42318" strokeWidth="1.6" strokeDasharray="4 3" />
      <rect x="1108" y="42" width="146" height="32" rx="6" fill="#fdecea" stroke="rgba(180,35,24,0.3)" />
      <text x="1181" y="62" textAnchor="middle" fontSize="12" fontWeight="700" fill="#b42318">
        CPM 总交付线拉长
      </text>

      {/* CPM 支线 E */}
      <rect x="400" y="106" width="140" height="34" rx="6" fill="#7b8794" />
      <text x="470" y="127" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff">
        支线任务 E
      </text>
      <rect x="542" y="106" width="84" height="34" rx="6" fill="#eef2f6" stroke="#8a96a3" strokeDasharray="4 3" />
      <text x="584" y="127" textAnchor="middle" fontSize="11" fontWeight="600" fill="#5a6570">
        独立冗余
      </text>
      <path d="M626 123 L674 123 L674 82" fill="none" stroke="#8a96a3" strokeWidth="1.5" />
      <polygon points="670,84 678,84 674,76" fill="#8a96a3" />

      {/* 下半区：关键链方法 (CCPM) */}
      <rect x="30" y="204" width="180" height="26" rx="6" fill="#eef3f8" stroke="rgba(31,95,191,0.28)" />
      <text x="120" y="221" textAnchor="middle" fontSize="12" fontWeight="700" fill="#1f5fbf">
        关键链方法 (CCPM)
      </text>
      <rect x="30" y="242" width="180" height="28" rx="6" fill="#ffffff" stroke="rgba(31,95,191,0.2)" />
      <text x="120" y="260" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b2545">
        已识别资源约束关键链
      </text>
      <text x="30" y="294" fontSize="11" fill="#5a6570">
        剥离隐性余量并集中设置
      </text>
      <text x="30" y="310" fontSize="11" fill="#5a6570">
        项目缓冲 (PB) 与接驳缓冲 (FB)
      </text>

      {/* CCPM 紧凑关键链 */}
      {[
        { x: 250, name: '任务 A' },
        { x: 378, name: '任务 B' },
        { x: 506, name: '任务 C' },
        { x: 634, name: '任务 D' },
      ].map((t) => (
        <g key={t.name}>
          <rect x={t.x} y="216" width="122" height="38" rx="6" fill="#1f5fbf" />
          <text x={t.x + 61} y="239" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff">
            {t.name}
          </text>
        </g>
      ))}

      {/* 项目缓冲 (PB)：高对比实心浅琥珀块，严禁斜线底纹 */}
      <rect x="762" y="216" width="200" height="38" rx="7" fill="#fff6df" stroke="#d9a441" strokeWidth="1.8" />
      <text x="862" y="239" textAnchor="middle" fontSize="12" fontWeight="800" fill="#7a5410">
        项目缓冲 (PB) · 集中保护总工期
      </text>

      {/* CCPM 支线 E + 实心浅琥珀接驳缓冲 (FB) */}
      <rect x="292" y="292" width="132" height="36" rx="6" fill="#2563a6" />
      <text x="358" y="314" textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffffff">
        支线任务 E
      </text>
      <rect x="430" y="292" width="102" height="36" rx="7" fill="#fff6df" stroke="#d9a441" strokeWidth="1.8" />
      <text x="481" y="314" textAnchor="middle" fontSize="12" fontWeight="800" fill="#7a5410">
        接驳缓冲 (FB)
      </text>
      <path d="M532 310 L567 310 L567 260" fill="none" stroke="#1f7a4d" strokeWidth="2" />
      <polygon points="562,263 572,263 567,255" fill="#1f7a4d" />

      {/* 工期前移窗口标注 */}
      <line x1="970" y1="204" x2="970" y2="354" stroke="#1f7a4d" strokeWidth="1.8" strokeDasharray="5 3" />
      <path d="M970 200 L970 194 L1096 194 L1096 200" fill="none" stroke="#1f7a4d" strokeWidth="2" />
      <rect x="978" y="214" width="114" height="58" rx="8" fill="#e3f3eb" stroke="rgba(31,122,77,0.35)" />
      <text x="1035" y="236" textAnchor="middle" fontSize="12" fontWeight="800" fill="#1f7a4d">
        工期前移窗口
      </text>
      <text x="1035" y="253" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#1f7a4d">
        提前暴露资源冲突
      </text>
      <text x="1035" y="267" textAnchor="middle" fontSize="10" fill="#5a6570">
        （示意对比）
      </text>
    </svg>
  )
}

export function CriticalChainModule({
  ccpm,
  compact = false,
  action,
}: {
  ccpm: {
    configured: boolean
    url: string | null
    label: string
    officialConfigured?: boolean
    officialUrl?: string | null
    officialLabel?: string
    ssoConfigured: boolean
    ssoUrl: string | null
  } | null
  compact?: boolean
  action?: React.ReactNode
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof client.criticalChain>> | null>(null)
  const [error, setError] = useState('')
  const [activeUnit, setActiveUnit] = useState<'all' | 'unitA' | 'unitB' | 'unitC'>('all')

  useEffect(() => {
    let cancelled = false
    client
      .criticalChain()
      .then((r) => {
        if (cancelled) return
        setData(r)
        setError('')
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const effectData = (data?.effect || {}) as {
    expected?: string[]
    pilot?: string[]
    verified?: string[]
    note?: string
  }
  const verified = effectData.verified || []
  const caseCount = data?.cases?.length ?? 0
  const terms = ((data?.theory as { terms?: Array<{ term: string; def: string }> } | undefined)?.terms || []).slice(0, 6)
  const methodSteps = ((data?.method as { steps?: string[] } | undefined)?.steps || []).slice(0, 3)

  return (
    <section className="module" id="ccpm">
      <ScopedStyles />
      <div className="module-head">
        <div>
          <h2>关键链方法 (CCPM)</h2>
          {!compact && (
            <p className="module-desc">
              资源约束下的核电多机组工期排程方法论、缓冲消耗可视化监控与关键链系统联调入口。
            </p>
          )}
        </div>
        <div className="module-head-side module-head-side-row">
          <span className="module-helper">
            资源约束下的工期管理{caseCount > 0 ? ` · 应用案例 ${caseCount} 条` : ' · 应用案例待接入'}
          </span>
          {action}
          <ExampleBanner text={data?.exampleBanner} />
        </div>
      </div>

      {/* 顶部 CCPM360 系统入口横幅（使用 SoftLink） */}
      <div
        className="panel pad"
        style={{
          marginBottom: 16,
          borderLeft: '4px solid #1f5fbf',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: '#eef3f8',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <rect x="3" y="5" width="9" height="6" rx="2" fill="#1f5fbf" />
              <rect x="16" y="5" width="9" height="6" rx="2" fill="#1f7a4d" />
              <rect x="9.5" y="17" width="9" height="6" rx="2" fill="#0b2545" />
              <path d="M7.5 11v3h13v-3M14 14v3" stroke="#0b2545" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </div>
          <div style={{ display: 'grid', gap: 5 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 15, color: '#0b2545' }}>关键链项目进度管理系统（CCPM360）</strong>
              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: ccpm?.configured ? '#e3f3eb' : '#fff6df',
                  color: ccpm?.configured ? '#1f7a4d' : '#7a5410',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                本机联调：{ccpm?.url || '待接入'}
              </span>
              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: '#fff6df',
                  color: '#7a5410',
                  border: '1px solid #f0d7a2',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                正式地址：{ccpm?.officialConfigured && ccpm.officialUrl ? ccpm.officialLabel || ccpm.officialUrl : ccpm?.officialLabel || '待接入'}
              </span>
              {ccpm?.ssoConfigured && ccpm.ssoUrl ? (
                <a href={ccpm.ssoUrl} style={{ fontSize: 11.5, color: '#1f5fbf', fontWeight: 700 }}>
                  内部 SSO ↗
                </a>
              ) : (
                <span className="hint" style={{ margin: 0 }}>INTERNAL_SSO_URL 预留</span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {['多级 WBS', '甘特排程', '缓冲燃尽', '多项目对比'].map((cap) => (
                <span key={cap} className="tag">
                  {cap}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <SoftLink
            href={ccpm?.url || null}
            configured={Boolean(ccpm?.configured && ccpm.url)}
            className="btn btn-primary"
          >
            {ccpm?.label || '进入关键链系统 CCPM360'} →
          </SoftLink>
          {ccpm?.officialConfigured && ccpm.officialUrl && (
            <a className="btn btn-outline" href={ccpm.officialUrl} target="_blank" rel="noreferrer">
              正式内网入口 ↗
            </a>
          )}
        </div>
      </div>

      {/* 核心主图：CPM vs CCPM 甘特缓冲对比图 SVG（首页和完整页均展示） */}
      <div className="panel pad" style={{ marginBottom: 16, display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <strong style={{ fontSize: 15.5, color: '#0b2545' }}>CPM 传统排程 vs CCPM 关键链排程甘特缓冲对比图</strong>
            <p className="hint" style={{ margin: '2px 0 0' }}>
              剥离分散在各任务中的局部安全余量，集中至链尾项目缓冲 (PB) 与支线汇入接驳缓冲 (FB) 统一管理。
            </p>
          </div>
          <span
            style={{
              padding: '3px 10px',
              borderRadius: 999,
              background: '#fff6df',
              border: '1px solid #d9a441',
              color: '#7a5410',
              fontSize: 11,
              fontWeight: 700,
            }}
          >
            纯矢量示意对比 · 非真实工程工期
          </span>
        </div>
        <CcpmGanttCompareSvg />
      </div>

      {compact ? (
        /* 首页精简模式：3 张方法论精要图卡 */
        <div className="cm-grid-3">
          {[
            {
              no: '01',
              title: '资源约束关键链',
              desc: '在逻辑依赖之外引入大型吊机、核心安装班组等资源约束，锁定真正决定工期的制约链。',
              accent: '#1f5fbf',
            },
            {
              no: '02',
              title: '集中缓冲 (PB / FB)',
              desc: '去掉单任务隐性余量，在总链尾设项目缓冲 (PB)、支线汇入点设接驳缓冲 (FB)，消除局部浪费。',
              accent: '#d9a441',
            },
            {
              no: '03',
              title: '绿 / 黄 / 红三区预警',
              desc: '按缓冲消耗率与关键链完成率之比实时触发预警，实现从“事后救火”到“事前资源重配”的跃迁。',
              accent: '#1f7a4d',
            },
          ].map((c) => (
            <article key={c.no} className="panel pad" style={{ borderTop: `3px solid ${c.accent}`, display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 11.5, fontWeight: 800, color: c.accent }}>{c.no}</span>
              <h3 style={{ margin: 0, fontSize: 15, color: '#0b2545' }}>{c.title}</h3>
              <p style={{ margin: 0, fontSize: 12.5, color: '#5a6570', lineHeight: 1.55 }}>{c.desc}</p>
            </article>
          ))}
        </div>
      ) : error ? (
        <div className="panel pad">{error}</div>
      ) : (
        <div style={{ display: 'grid', gap: 18 }}>
          {/* 双栏可视化分析区：左三区缓冲仪表与发烧图 + 右三维对照与三步法 */}
          <div className="cm-split-ccpm">
            <div className="panel pad" style={{ display: 'grid', gap: 12 }}>
              <div>
                <strong style={{ fontSize: 15.5, color: '#0b2545' }}>三区缓冲消耗管理图（Buffer Fever Chart）</strong>
                <p className="hint" style={{ margin: '2px 0 0' }}>
                  以项目缓冲消耗率相对关键链完成率，实时判定绿区稳健、黄区预警与红区纠偏状态。
                </p>
              </div>

              {/* 3 个半圆缓冲仪表盘 SVG */}
              <div className="cm-grid-3" style={{ gap: 10 }}>
                {[
                  { pct: '<33%', arc: 'M12 48 A36 36 0 0 1 40 13', color: '#1f7a4d', title: '绿区稳健', sub: '正常可控 · 无需干预' },
                  { pct: '33%-67%', arc: 'M12 48 A36 36 0 0 1 68 18', color: '#d9a441', title: '黄区预警', sub: '制定纠偏预案' },
                  { pct: '>67%', arc: 'M12 48 A36 36 0 0 1 82 32', color: '#b42318', title: '红区纠偏', sub: '立即触发资源重配' },
                ].map((g) => (
                  <div
                    key={g.title}
                    style={{
                      background: '#f7f9fb',
                      border: '1px solid rgba(11,37,69,0.08)',
                      borderRadius: 10,
                      padding: '10px 8px',
                      display: 'grid',
                      justifyItems: 'center',
                      gap: 2,
                    }}
                  >
                    <svg width="96" height="56" viewBox="0 0 96 56" role="img" aria-label={`${g.title} ${g.pct}`}>
                      <path d="M12 48 A36 36 0 0 1 84 48" fill="none" stroke="#e4eaf0" strokeWidth="9" strokeLinecap="round" />
                      <path d={g.arc} fill="none" stroke={g.color} strokeWidth="9" strokeLinecap="round" />
                      <text x="48" y="46" textAnchor="middle" fontSize="12" fontWeight="800" fill={g.color === '#d9a441' ? '#7a5410' : g.color}>
                        {g.pct}
                      </text>
                    </svg>
                    <strong style={{ fontSize: 12.5, color: '#0b2545' }}>{g.title}</strong>
                    <span style={{ fontSize: 10.5, color: '#5a6570' }}>{g.sub}</span>
                  </div>
                ))}
              </div>

              {/* 轨迹筛选按钮 */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {[
                  { id: 'all' as const, label: '全部轨迹', color: '#0b2545' },
                  { id: 'unitA' as const, label: '示意机组 A · 绿区', color: '#1f7a4d' },
                  { id: 'unitB' as const, label: '示意机组 B · 黄区', color: '#d9a441' },
                  { id: 'unitC' as const, label: '示意机组 C · 红区', color: '#b42318' },
                ].map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setActiveUnit(u.id)}
                    style={{
                      border: activeUnit === u.id ? `1px solid ${u.color}` : '1px solid rgba(11,37,69,0.14)',
                      background: activeUnit === u.id ? u.color : '#ffffff',
                      color: activeUnit === u.id ? '#ffffff' : '#3d4754',
                      borderRadius: 999,
                      padding: '3px 10px',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {u.label}
                  </button>
                ))}
              </div>

              {/* 缓冲发烧图 SVG */}
              <svg viewBox="0 0 660 326" width="100%" style={{ display: 'block' }} role="img" aria-label="关键链项目缓冲消耗发烧图">
                <rect x="60" y="16" width="576" height="264" fill="#fdecea" />
                <polygon points="60,188 636,16 636,280 60,280" fill="#fff6df" />
                <polygon points="60,246 636,112 636,280 60,280" fill="#e3f3eb" />
                <line x1="60" y1="188" x2="636" y2="16" stroke="#b42318" strokeWidth="1.4" strokeDasharray="5 4" opacity="0.7" />
                <line x1="60" y1="246" x2="636" y2="112" stroke="#1f7a4d" strokeWidth="1.4" strokeDasharray="5 4" opacity="0.7" />
                <text x="76" y="38" fontSize="11.5" fontWeight="700" fill="#b42318">红区 · 立即触发资源重配</text>
                <text x="480" y="96" fontSize="11.5" fontWeight="700" fill="#7a5410">黄区 · 制定纠偏预案</text>
                <text x="476" y="254" fontSize="11.5" fontWeight="700" fill="#1f7a4d">绿区 · 正常可控</text>

                <line x1="60" y1="16" x2="60" y2="280" stroke="#0b2545" strokeWidth="1.5" />
                <line x1="60" y1="280" x2="636" y2="280" stroke="#0b2545" strokeWidth="1.5" />
                {[0, 20, 40, 60, 80, 100].map((v) => {
                  const y = 280 - (v / 100) * 264
                  const x = 60 + (v / 100) * 576
                  return (
                    <g key={v} fontSize="10.5" fill="#5a6570">
                      <text x="52" y={y + 4} textAnchor="end">{v}%</text>
                      <text x={x} y="298" textAnchor="middle">{v}%</text>
                    </g>
                  )
                })}
                <text x="16" y="150" fontSize="11" fontWeight="700" fill="#0b2545" transform="rotate(-90 16 150)" textAnchor="middle">
                  缓冲消耗率 (%)
                </text>
                <text x="348" y="318" fontSize="11" fontWeight="700" fill="#0b2545" textAnchor="middle">
                  关键链完成率 (%)
                </text>

                {/* 机组轨迹 */}
                <g opacity={activeUnit === 'all' || activeUnit === 'unitA' ? 1 : 0.2}>
                  <polyline points="60,280 175,264 290,244 405,220 498,195" fill="none" stroke="#1f7a4d" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx="498" cy="195" r="5.5" fill="#1f7a4d" stroke="#ffffff" strokeWidth="2" />
                  <rect x="448" y="166" width="110" height="21" rx="5" fill="#ffffff" stroke="#1f7a4d" />
                  <text x="503" y="180" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1f7a4d">机组 A (76%/32%)</text>
                </g>
                <g opacity={activeUnit === 'all' || activeUnit === 'unitB' ? 1 : 0.2}>
                  <polyline points="60,280 156,252 252,214 348,170 428,136" fill="none" stroke="#d9a441" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx="428" cy="136" r="5.5" fill="#d9a441" stroke="#ffffff" strokeWidth="2" />
                  <rect x="322" y="108" width="110" height="21" rx="5" fill="#ffffff" stroke="#d9a441" />
                  <text x="377" y="122" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#7a5410">机组 B (64%/55%)</text>
                </g>
                <g opacity={activeUnit === 'all' || activeUnit === 'unitC' ? 1 : 0.2}>
                  <polyline points="60,280 136,230 214,166 290,104 336,72" fill="none" stroke="#b42318" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx="336" cy="72" r="5.5" fill="#b42318" stroke="#ffffff" strokeWidth="2" />
                  <rect x="268" y="44" width="110" height="21" rx="5" fill="#ffffff" stroke="#b42318" />
                  <text x="323" y="58" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#b42318">机组 C (48%/79%)</text>
                </g>
              </svg>
            </div>

            {/* 右栏：三维视觉对照 + 三步法原理图卡 */}
            <div style={{ display: 'grid', gap: 16 }}>
              <div className="panel pad" style={{ display: 'grid', gap: 10 }}>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>CPM vs CCPM 三维对照</strong>
                {[
                  { dim: '排程依据', cpm: '仅考虑逻辑依赖', ccpm: '逻辑依赖 + 资源约束' },
                  { dim: '安全余量', cpm: '分散隐蔽在各任务', ccpm: '集中透明缓冲 (PB/FB)' },
                  { dim: '控制焦点', cpm: '关注单任务按期', ccpm: '监控缓冲消耗斜率' },
                ].map((r) => (
                  <div
                    key={r.dim}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '74px 1fr 18px 1fr',
                      gap: 6,
                      alignItems: 'center',
                      fontSize: 12,
                    }}
                  >
                    <strong style={{ color: '#0b2545' }}>{r.dim}</strong>
                    <span style={{ padding: '6px 8px', borderRadius: 7, background: '#f4f7fa', color: '#5a6570' }}>
                      {r.cpm}
                    </span>
                    <span style={{ textAlign: 'center', color: '#1f5fbf', fontWeight: 800 }}>→</span>
                    <span style={{ padding: '6px 8px', borderRadius: 7, background: '#eef3f8', color: '#1f5fbf', fontWeight: 700 }}>
                      {r.ccpm}
                    </span>
                  </div>
                ))}
              </div>

              <div className="panel pad" style={{ display: 'grid', gap: 10 }}>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>关键链实施三步法</strong>
                {[
                  {
                    no: '01',
                    title: '识别资源约束关键链',
                    desc: methodSteps[0] || '消除多任务切换与资源冲突，锁定决定工期的制约链。',
                    svg: (
                      <svg width="72" height="30" viewBox="0 0 72 30" aria-hidden="true">
                        <rect x="2" y="9" width="18" height="12" rx="3" fill="#1f5fbf" />
                        <rect x="26" y="9" width="18" height="12" rx="3" fill="#1f5fbf" />
                        <rect x="50" y="9" width="18" height="12" rx="3" fill="#0b2545" />
                        <path d="M20 15h6M44 15h6" stroke="#0b2545" strokeWidth="1.5" />
                      </svg>
                    ),
                  },
                  {
                    no: '02',
                    title: '设置接驳与项目缓冲',
                    desc: methodSteps[1] || '将压缩出的安全时间按比例汇聚至链尾 PB 与汇入点 FB。',
                    svg: (
                      <svg width="72" height="30" viewBox="0 0 72 30" aria-hidden="true">
                        <rect x="2" y="9" width="30" height="12" rx="3" fill="#1f5fbf" />
                        <rect x="36" y="9" width="34" height="12" rx="3" fill="#fff6df" stroke="#d9a441" strokeWidth="1.5" />
                        <text x="53" y="18" textAnchor="middle" fontSize="8" fontWeight="800" fill="#7a5410">PB/FB</text>
                      </svg>
                    ),
                  },
                  {
                    no: '03',
                    title: '按缓冲燃尽触发纠偏',
                    desc: methodSteps[2] || '依据绿/黄/红三区阈值分级预警，及时触发资源重配。',
                    svg: (
                      <svg width="72" height="30" viewBox="0 0 72 30" aria-hidden="true">
                        <rect x="2" y="4" width="68" height="22" rx="4" fill="#fdecea" />
                        <polygon points="2,20 70,4 70,26 2,26" fill="#fff6df" />
                        <polygon points="2,24 70,13 70,26 2,26" fill="#e3f3eb" />
                        <polyline points="4,25 26,20 48,13 64,9" fill="none" stroke="#1f5fbf" strokeWidth="2" />
                      </svg>
                    ),
                  },
                ].map((s) => (
                  <div
                    key={s.no}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '32px 1fr auto',
                      gap: 10,
                      alignItems: 'center',
                      padding: '10px',
                      borderRadius: 9,
                      background: '#f7f9fb',
                      border: '1px solid rgba(11,37,69,0.08)',
                    }}
                  >
                    <span
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 8,
                        background: '#0b2545',
                        color: '#ffffff',
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      {s.no}
                    </span>
                    <div>
                      <strong style={{ display: 'block', fontSize: 13, color: '#0b2545' }}>{s.title}</strong>
                      <span style={{ fontSize: 11.5, color: '#5a6570', lineHeight: 1.45 }}>{s.desc}</span>
                    </div>
                    {s.svg}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 成效分级看板（严格三列分列） */}
          <div className="cm-grid-3">
            <article className="panel pad" style={{ borderTop: '3px solid #1f5fbf', display: 'grid', gap: 8, alignContent: 'start' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>预期目标</strong>
                <span className="tag">方法论预期</span>
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: '#3d4754', display: 'grid', gap: 5 }}>
                {(effectData.expected && effectData.expected.length > 0
                  ? effectData.expected
                  : ['缩短多工序安全时间叠加，压缩非必要等待窗口。', '提前暴露关键共享资源冲突。']
                ).map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </article>

            <article className="panel pad" style={{ borderTop: '3px solid #d9a441', display: 'grid', gap: 8, alignContent: 'start' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>示意试点</strong>
                <span style={{ padding: '2px 8px', borderRadius: 999, background: '#fff6df', color: '#7a5410', fontSize: 11, fontWeight: 700 }}>
                  示例试点 · 非生产
                </span>
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: '#3d4754', display: 'grid', gap: 5 }}>
                {(effectData.pilot && effectData.pilot.length > 0
                  ? effectData.pilot
                  : ['构建多机组缓冲可视看板与周度燃尽跟踪演练。']
                ).map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </article>

            <article
              className="panel pad"
              style={{
                borderTop: '3px solid #5a6570',
                background: verified.length === 0 ? '#f7f9fb' : '#ffffff',
                borderStyle: verified.length === 0 ? 'dashed' : 'solid',
                display: 'grid',
                gap: 8,
                alignContent: 'start',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>已验证生产成效</strong>
                <span className="tag">{verified.length > 0 ? `${verified.length} 条` : '空态 · 待实证接入'}</span>
              </div>
              {verified.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: '#3d4754', display: 'grid', gap: 5 }}>
                  {verified.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              ) : (
                <p className="hint" style={{ margin: 0 }}>
                  当前无已验证生产成效。系统严格区分预期目标、示意试点与已验证成效，不将示例演练混写为生产结论。
                </p>
              )}
              {effectData.note && <p className="hint" style={{ margin: 0 }}>{effectData.note}</p>}
            </article>
          </div>

          {/* 案例演进 4 步时间轴 SVG */}
          <div className="panel pad" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>
                  {data?.cases && data.cases[0] ? String(data.cases[0].title) : '示意案例：多项目资源缓冲监控'}
                </strong>
                <p className="hint" style={{ margin: '2px 0 0' }}>
                  {data?.cases && data.cases[0]
                    ? `范围：${String(data.cases[0].scope)} · 背景：${String(data.cases[0].background)} · 出处：${String(data.cases[0].source)}`
                    : '脱敏示意演进流程，非真实项目计划。'}
                </p>
              </div>
              <span className="tag">案例数 {caseCount}</span>
            </div>
            <svg viewBox="0 0 1280 102" width="100%" style={{ display: 'block' }} role="img" aria-label="关键链应用案例四步演进时间轴">
              <line x1="150" y1="42" x2="1130" y2="42" stroke="#c5ced6" strokeWidth="3" />
              <line x1="150" y1="42" x2="800" y2="42" stroke="#1f5fbf" strokeWidth="3" />
              {[
                { x: 16, no: '01', title: '资源冲突识别', sub: '梳理跨机组共享吊装与调试班组', fill: '#1f5fbf', bg: '#f7f9fb' },
                { x: 334, no: '02', title: 'PB/FB 缓冲配置', sub: '剥离局部余量并核定集中缓冲池', fill: '#1f5fbf', bg: '#f7f9fb' },
                { x: 652, no: '03', title: '燃尽看板监测', sub: '按周追踪三区消耗斜率与预警线', fill: '#1f5fbf', bg: '#eef3f8' },
                { x: 970, no: '04', title: '纠偏闭环', sub: '触发跨专业资源重配并回补缓冲', fill: '#1f7a4d', bg: '#f2faf6' },
              ].map((step) => (
                <g key={step.no}>
                  <rect x={step.x} y="12" width="294" height="76" rx="10" fill={step.bg} stroke="rgba(11,37,69,0.14)" />
                  <circle cx={step.x + 28} cy="42" r="13" fill={step.fill} />
                  <text x={step.x + 28} y="46" textAnchor="middle" fontSize="11" fontWeight="800" fill="#ffffff">
                    {step.no}
                  </text>
                  <text x={step.x + 50} y="42" fontSize="13" fontWeight="700" fill="#0b2545">
                    {step.title}
                  </text>
                  <text x={step.x + 50} y="62" fontSize="11" fill="#5a6570">
                    {step.sub}
                  </text>
                </g>
              ))}
            </svg>
          </div>

          {/* 术语视觉卡片 */}
          <div className="cm-grid-3">
            {(terms.length > 0
              ? terms
              : [
                  { term: '关键链 (CC)', def: '同时考虑工序逻辑依赖与共享资源约束的最长任务序列，决定最短合理工期。' },
                  { term: '接驳缓冲 (FB)', def: '设置在非关键支线汇入关键链接口处，吸收支线波动防止冲击主链。' },
                  { term: '项目缓冲 (PB)', def: '集中在关键链末端保护总交付目标，以三区消耗率衡量工期健康度。' },
                ]
            ).map((t, i) => (
              <article key={t.term} className="panel pad" style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 9,
                      background: i % 3 === 0 ? '#eef3f8' : i % 3 === 1 ? '#fff6df' : '#e3f3eb',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <rect x="2" y="9" width="8" height="6" rx="2" fill="#1f5fbf" />
                      <rect x="12" y="9" width="10" height="6" rx="2" fill="#fff6df" stroke="#d9a441" strokeWidth="1.6" />
                    </svg>
                  </span>
                  <strong style={{ fontSize: 14.5, color: '#0b2545' }}>{t.term}</strong>
                </div>
                <p style={{ margin: 0, fontSize: 12.5, color: '#3d4754', lineHeight: 1.55 }}>{t.def}</p>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

/* ============================================================================
 * 6. Shared Comment & Modal helpers
 * ========================================================================== */

function CommentSection({
  comments,
  error,
}: {
  comments: CommentItem[]
  error: string
}) {
  return (
    <div className="comment-section">
      <h4 style={{ margin: '0 0 8px', color: '#0b2545' }}>已发布评论 ({comments.length})</h4>
      {error ? (
        <p className="hint">评论加载失败：{error}</p>
      ) : comments.length === 0 ? (
        <p className="hint">暂无已发布评论</p>
      ) : (
        <ul className="comment-list">
          {comments.map((c) => (
            <li key={c.id} style={{ alignItems: 'flex-start' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <span
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    background: '#eef3f8',
                    color: '#1f5fbf',
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: 12,
                    fontWeight: 800,
                    flexShrink: 0,
                  }}
                >
                  {(c.authorDisplay || '用').slice(0, 1)}
                </span>
                <div>
                  <strong style={{ color: '#0b2545' }}>{c.authorDisplay}</strong>
                  <p style={{ margin: '4px 0 0', color: '#3d4754', lineHeight: 1.5 }}>{c.body}</p>
                </div>
              </div>
              <span className="hint" style={{ whiteSpace: 'nowrap' }}>
                北京时间 {formatBeijing(c.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CommentBox({
  user,
  targetType,
  targetId,
  onDone,
}: {
  user: SessionUser | null
  targetType: 'practice' | 'news'
  targetId: string
  onDone: () => void
}) {
  const [body, setBody] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  if (!user) return <p className="hint">登录普通用户后可发表评论，审核前不公开。</p>
  if (!user.permissions.includes('content:submit')) {
    return <p className="hint">当前身份不可评论（需要 content:submit 权限）。</p>
  }
  const submit = () => {
    if (!body.trim()) {
      setMsg('请先填写评论内容')
      return
    }
    setBusy(true)
    setMsg('')
    client
      .engage({ targetType, targetId, eventType: 'comment', body })
      .then(() => {
        setBody('')
        setMsg('评论已提交，待审核通过并发布后公开')
        onDone()
      })
      .catch((err: Error) => setMsg(err.message))
      .finally(() => setBusy(false))
  }
  return (
    <div className="comment-box">
      <label className="field">
        发表评论
        <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="请围绕工程方法、接口条件或对标参考发表意见（审核通过后公开）" />
      </label>
      {msg && <p className="hint">{msg}</p>}
      <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>
        {busy ? '提交中…' : '提交评论'}
      </button>
    </div>
  )
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <h3>{title}</h3>
        {children}
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
