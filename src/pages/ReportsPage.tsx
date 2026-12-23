import { useEffect, useMemo, useState } from 'react'
import {
  client,
  type ReportBenchmarkItem,
  type ReportCard,
  type ReportCategory,
  type ReportDetail,
  type ReportStructuredPreviewResponse,
  type SessionUser,
} from '../api/client'
import { ExampleBanner } from '../components/ProvenanceNote'
import { navigate } from '../lib/router'

/* ============================================================================
 * 行业报告（研报书架风格）— 纯本地 SVG 封面与对标图示，无任何外链资源
 * ========================================================================== */

const CATEGORY_THEME: Record<
  ReportCategory,
  { from: string; to: string; accent: string; soft: string; label: string }
> = {
  global_trend: {
    from: '#123c7a',
    to: '#2f7f9e',
    accent: '#8fd3e8',
    soft: '#e6f2f8',
    label: 'GLOBAL TREND',
  },
  domestic_gen3: {
    from: '#14532d',
    to: '#2f8f62',
    accent: '#a7e3c1',
    soft: '#e3f3eb',
    label: 'GEN-III CHINA',
  },
  reactor_benchmark: {
    from: '#0b2545',
    to: '#2563a6',
    accent: '#9fc3ef',
    soft: '#eef3f8',
    label: 'BENCHMARK',
  },
  policy_economics: {
    from: '#6b3f0a',
    to: '#c47a12',
    accent: '#f5d9a3',
    soft: '#fff6df',
    label: 'POLICY & ECON',
  },
}

const VISIBILITY_BADGE: Record<string, { cls: string; icon: string }> = {
  public: { cls: 'is-public', icon: '◎' },
  internal: { cls: 'is-internal', icon: '◐' },
  restricted: { cls: 'is-restricted', icon: '▣' },
}

const CATEGORY_TABS: Array<{ id: string; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'global_trend', label: '全球核电趋势' },
  { id: 'domestic_gen3', label: '国内三代前景' },
  { id: 'reactor_benchmark', label: '堆型与施工对标' },
  { id: 'policy_economics', label: '政策与经济性' },
]

const REPORTS_STYLES = `
.rp-root { --rp-navy: #0b2545; --rp-blue: #1f5fbf; --rp-blue-solid: #2563a6; --rp-cobalt: #1f5fbf; --rp-line: rgba(11, 37, 69, 0.1); --rp-soft: #f7f9fb; --rp-mono: ui-monospace, Consolas, Menlo, monospace; }
.rp-head-link-row { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.rp-all-btn { display: inline-flex; align-items: center; gap: 4px; padding: 8px 15px; border-radius: 8px; background: var(--rp-cobalt); color: #fff; font-size: 13px; font-weight: 700; text-decoration: none; white-space: nowrap; box-shadow: 0 2px 8px rgba(31, 95, 191, 0.28); transition: background-color 0.15s ease, transform 0.15s ease; }
.rp-all-btn:hover { background: #174ea6; transform: translateY(-1px); }
.rp-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.rp-card { display: flex; flex-direction: column; background: #fff; border: 1px solid var(--rp-line); border-radius: 12px; overflow: hidden; text-decoration: none; color: inherit; box-shadow: 0 8px 22px rgba(16, 35, 61, 0.06); transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease; min-width: 0; }
.rp-card:hover { transform: translateY(-3px); box-shadow: 0 14px 30px rgba(16, 35, 61, 0.12); border-color: rgba(31, 95, 191, 0.35); }
.rp-card.is-locked { background: #fbfcfe; }
.rp-cover-wrap { position: relative; width: 100%; aspect-ratio: 16 / 9.6; overflow: hidden; background: #0b2545; }
.rp-cover-wrap svg { display: block; width: 100%; height: 100%; }
.rp-card-body { display: flex; flex-direction: column; gap: 9px; padding: 14px 16px 16px; flex: 1; min-width: 0; }
.rp-card-badges { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.rp-badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap; border: 1px solid transparent; }
.rp-badge.is-public { background: #e3f3eb; color: #1f7a4d; border-color: rgba(31, 122, 77, 0.22); }
.rp-badge.is-internal { background: #eef3f8; color: #1f5fbf; border-color: rgba(31, 95, 191, 0.24); }
.rp-badge.is-restricted { background: #fdecea; color: #b42318; border-color: rgba(180, 35, 24, 0.26); }
.rp-badge.is-cat { background: #f2f5f8; color: #3d4754; border-color: var(--rp-line); }
.rp-badge.is-example { background: #fff6df; color: #7a5410; border-color: #f0d7a2; }
.rp-card-title { margin: 0; font-size: 15.5px; line-height: 1.42; font-weight: 750; color: var(--rp-navy); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.rp-card-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; font-size: 12px; color: #5a6570; }
.rp-card-meta .rp-dot { opacity: 0.45; }
.rp-highlights { list-style: none; margin: 2px 0 0; padding: 0; display: grid; gap: 6px; }
.rp-highlights li { position: relative; padding-left: 16px; font-size: 12.5px; line-height: 1.55; color: #2f3a46; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.rp-highlights li::before { content: ''; position: absolute; left: 2px; top: 7px; width: 6px; height: 6px; border-radius: 2px; background: var(--rp-cobalt); }
.rp-lock-line { display: flex; align-items: flex-start; gap: 7px; padding: 9px 11px; border-radius: 8px; background: #f4f6f9; border: 1px dashed rgba(11, 37, 69, 0.2); color: #4a5563; font-size: 12px; line-height: 1.55; }
.rp-lock-line svg { flex-shrink: 0; margin-top: 1px; }
.rp-card-foot { margin-top: auto; padding-top: 8px; display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: #7b8794; border-top: 1px solid var(--rp-line); }
.rp-card-foot strong { color: var(--rp-blue); font-weight: 700; }
.rp-empty { padding: 30px 16px; text-align: center; color: #5a6570; background: #fff; border: 1px dashed var(--rp-line); border-radius: 12px; font-size: 13px; }
.rp-loading { padding: 22px 16px; text-align: center; color: #5a6570; font-size: 13px; }
/* 完整页筛选栏 */
.rp-toolbar { background: #fff; border: 1px solid var(--rp-line); border-radius: 12px; padding: 14px 16px; box-shadow: 0 6px 18px rgba(16, 35, 61, 0.04); display: grid; gap: 12px; margin-bottom: 16px; }
.rp-cat-tabs { display: flex; flex-wrap: wrap; gap: 8px; }
.rp-cat-tab { border: 1px solid rgba(11, 37, 69, 0.16); background: #fff; color: #3d4754; border-radius: 999px; padding: 7px 14px; font-size: 13px; font-weight: 650; cursor: pointer; white-space: nowrap; transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease; }
.rp-cat-tab:hover { border-color: rgba(31, 95, 191, 0.45); color: var(--rp-navy); }
.rp-cat-tab.active { background: var(--rp-blue-solid); border-color: var(--rp-blue-solid); color: #fff; box-shadow: 0 2px 6px rgba(31, 95, 191, 0.24); }
.rp-filters { display: grid; grid-template-columns: minmax(120px, 0.8fr) minmax(160px, 1.1fr) minmax(180px, 1.4fr) auto; gap: 10px; align-items: end; }
.rp-filter-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.rp-filter-field label { font-size: 11.5px; font-weight: 700; color: #5a6570; letter-spacing: 0.02em; }
.rp-filter-field select, .rp-filter-field input { width: 100%; min-width: 0; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 8px; padding: 8px 10px; font-size: 13px; background: #fff; color: #1f2933; }
.rp-filter-field select:focus, .rp-filter-field input:focus { outline: 2px solid rgba(31, 95, 191, 0.22); border-color: var(--rp-blue); }
.rp-filter-actions { display: flex; align-items: center; gap: 8px; }
.rp-result-line { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; font-size: 12.5px; color: #5a6570; }
.rp-result-line strong { color: var(--rp-navy); }
/* 详情页 */
.rp-detail-wrap { position: relative; }
.rp-back-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
.rp-back-link { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 650; color: var(--rp-blue); text-decoration: none; }
.rp-back-link:hover { text-decoration: underline; }
.rp-detail-hero { display: grid; grid-template-columns: minmax(260px, 0.82fr) minmax(0, 1.3fr); gap: 20px; background: #fff; border: 1px solid var(--rp-line); border-radius: 14px; padding: 18px; box-shadow: 0 10px 26px rgba(16, 35, 61, 0.06); margin-bottom: 16px; }
.rp-detail-cover { border-radius: 10px; overflow: hidden; aspect-ratio: 16 / 10; background: #0b2545; box-shadow: 0 8px 20px rgba(11, 37, 69, 0.18); }
.rp-detail-cover svg { display: block; width: 100%; height: 100%; }
.rp-detail-info { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.rp-detail-title { margin: 0; font-size: 22px; line-height: 1.35; color: var(--rp-navy); font-weight: 800; }
.rp-detail-meta { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 13px; color: #4a5563; }
.rp-detail-meta span strong { color: var(--rp-navy); font-weight: 700; }
.rp-detail-summary { margin: 0; font-size: 13.5px; line-height: 1.7; color: #2f3a46; }
.rp-detail-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-top: 4px; }
.rp-download-btn { display: inline-flex; align-items: center; gap: 6px; padding: 9px 16px; border-radius: 8px; background: var(--rp-cobalt); color: #fff; font-size: 13px; font-weight: 700; text-decoration: none; box-shadow: 0 2px 8px rgba(31, 95, 191, 0.28); }
.rp-download-btn:hover { background: #174ea6; }
.rp-file-chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border-radius: 999px; background: var(--rp-soft); border: 1px solid var(--rp-line); font-size: 12px; color: #3d4754; font-weight: 600; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rp-panel { background: #fff; border: 1px solid var(--rp-line); border-radius: 12px; padding: 18px 20px; margin-bottom: 16px; box-shadow: 0 6px 18px rgba(16, 35, 61, 0.04); }
.rp-panel-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.rp-panel-head h3 { margin: 0; font-size: 16px; color: var(--rp-navy); font-weight: 750; }
.rp-panel-sub { font-size: 12px; color: #5a6570; }
.rp-points { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.rp-points li { position: relative; padding: 10px 12px 10px 38px; border-radius: 9px; background: var(--rp-soft); border: 1px solid var(--rp-line); font-size: 13.5px; line-height: 1.65; color: #1f2933; }
.rp-points li .rp-point-num { position: absolute; left: 12px; top: 11px; width: 20px; height: 20px; border-radius: 6px; background: var(--rp-navy); color: #fff; font-size: 11px; font-weight: 700; font-family: var(--rp-mono); display: inline-flex; align-items: center; justify-content: center; }
.rp-body-text { margin: 0; white-space: pre-wrap; word-break: break-word; font-family: inherit; font-size: 13.5px; line-height: 1.85; color: #1f2933; background: #fbfcfd; border: 1px solid var(--rp-line); border-radius: 10px; padding: 14px 16px; max-height: 460px; overflow: auto; }
.rp-bench-wrap { display: grid; gap: 10px; }
.rp-bench-svg { border: 1px solid var(--rp-line); border-radius: 10px; background: #fbfcfd; padding: 8px; overflow-x: auto; }
.rp-bench-svg svg { display: block; width: 100%; min-width: 560px; height: auto; }
.rp-bench-note { margin: 0; font-size: 12px; color: #7a5410; background: #fff6df; border: 1px solid #f0d7a2; border-radius: 8px; padding: 7px 11px; line-height: 1.55; }
.rp-preview-frame { width: 100%; height: 680px; border: 1px solid var(--rp-line); border-radius: 10px; background: #f2f5f8; display: block; }
.rp-preview-hint { margin: 8px 0 0; font-size: 12px; color: #5a6570; line-height: 1.6; }
.rp-structured { border: 1px solid var(--rp-line); border-radius: 10px; background: #fbfcfd; padding: 14px 16px; display: grid; gap: 10px; }
.rp-structured-notice { margin: 0; padding: 8px 11px; border-radius: 8px; background: #eef3f8; border: 1px solid rgba(31, 95, 191, 0.22); color: #1e3a5f; font-size: 12.5px; line-height: 1.6; }
.rp-structured-meta { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: #5a6570; }
.rp-wm-note { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 999px; background: #fdecea; color: #b42318; border: 1px solid rgba(180, 35, 24, 0.24); font-size: 11.5px; font-weight: 700; }
.rp-wm-layer { position: absolute; inset: 0; pointer-events: none; z-index: 30; overflow: hidden; display: grid; grid-template-columns: repeat(3, 1fr); align-content: center; gap: 46px 20px; transform: rotate(-22deg) scale(1.35); opacity: 0.1; user-select: none; }
.rp-wm-layer span { font-size: 17px; font-weight: 800; color: #b42318; white-space: nowrap; text-align: center; letter-spacing: 0.06em; }
/* 锁定页 */
.rp-locked { background: #fff; border: 1px solid rgba(180, 35, 24, 0.22); border-radius: 14px; overflow: hidden; box-shadow: 0 12px 30px rgba(16, 35, 61, 0.08); }
.rp-locked-banner { background: linear-gradient(135deg, #0b2545 0%, #163b63 100%); color: #fff; padding: 26px 24px; display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
.rp-locked-icon { width: 62px; height: 62px; border-radius: 14px; background: rgba(255, 255, 255, 0.1); border: 1px solid rgba(255, 255, 255, 0.22); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.rp-locked-banner h2 { margin: 0 0 4px; font-size: 20px; font-weight: 800; }
.rp-locked-banner p { margin: 0; font-size: 13px; opacity: 0.86; line-height: 1.6; }
.rp-locked-body { padding: 22px 24px 24px; display: grid; gap: 14px; }
.rp-locked-title { margin: 0; font-size: 17px; color: var(--rp-navy); font-weight: 750; line-height: 1.45; }
.rp-locked-reason { margin: 0; padding: 11px 14px; border-radius: 9px; background: #fdecea; border: 1px solid rgba(180, 35, 24, 0.22); border-left: 4px solid #b42318; color: #8a1c12; font-size: 13.5px; line-height: 1.65; }
.rp-locked-meta { display: flex; flex-wrap: wrap; gap: 8px 16px; font-size: 12.5px; color: #4a5563; }
.rp-locked-tips { margin: 0; padding: 12px 14px 12px 32px; border-radius: 9px; background: var(--rp-soft); border: 1px solid var(--rp-line); font-size: 12.5px; color: #3d4754; line-height: 1.8; }
.rp-locked-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
@media (max-width: 1080px) {
  .rp-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .rp-detail-hero { grid-template-columns: 1fr; }
}
@media (max-width: 860px) {
  .rp-filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .rp-filter-actions { grid-column: 1 / -1; }
}
@media (max-width: 680px) {
  .rp-grid, .rp-filters { grid-template-columns: 1fr; }
}
`

/* ------------------------------ 纯矢量封面 ------------------------------ */

function ReportCoverSvg({
  category,
  categoryLabel,
  year,
  format,
  org,
  locked,
  gradientId,
}: {
  category: ReportCategory
  categoryLabel: string
  year: number
  format: string
  org: string
  locked?: boolean
  gradientId: string
}) {
  const theme = CATEGORY_THEME[category] || CATEGORY_THEME.reactor_benchmark
  const shortOrg = org.length > 14 ? `${org.slice(0, 14)}…` : org
  return (
    <svg viewBox="0 0 320 192" preserveAspectRatio="xMidYMid slice" role="img" aria-label={`${categoryLabel}封面`}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={theme.from} />
          <stop offset="100%" stopColor={theme.to} />
        </linearGradient>
        <pattern id={`${gradientId}-grid`} width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="0.8" />
        </pattern>
      </defs>
      <rect width="320" height="192" fill={`url(#${gradientId})`} />
      <rect width="320" height="192" fill={`url(#${gradientId}-grid)`} />
      {/* 书脊 */}
      <rect x="0" y="0" width="14" height="192" fill="rgba(0,0,0,0.22)" />
      <rect x="14" y="0" width="2" height="192" fill="rgba(255,255,255,0.16)" />

      {/* 分类专属矢量图形 */}
      {category === 'global_trend' && (
        <g transform="translate(226 78)" opacity="0.92">
          <circle r="40" fill="none" stroke={theme.accent} strokeWidth="1.6" opacity="0.7" />
          <ellipse rx="40" ry="16" fill="none" stroke={theme.accent} strokeWidth="1.4" opacity="0.65" />
          <ellipse rx="16" ry="40" fill="none" stroke={theme.accent} strokeWidth="1.4" opacity="0.65" />
          <line x1="-40" y1="0" x2="40" y2="0" stroke={theme.accent} strokeWidth="1.2" opacity="0.55" />
          <circle cx="-12" cy="-10" r="4.2" fill={theme.accent} />
          <circle cx="16" cy="12" r="3.4" fill="#ffffff" opacity="0.9" />
          <path d="M -24 22 Q 0 6 26 18" fill="none" stroke="#ffffff" strokeWidth="1.6" strokeDasharray="4 4" opacity="0.8" />
        </g>
      )}
      {category === 'domestic_gen3' && (
        <g transform="translate(224 82)" opacity="0.92">
          <path d="M -44 30 L -44 -8 A 44 40 0 0 1 44 -8 L 44 30 Z" fill="none" stroke={theme.accent} strokeWidth="2" />
          <path d="M -28 30 L -28 -2 A 28 25 0 0 1 28 -2 L 28 30" fill="none" stroke="#ffffff" strokeWidth="1.6" opacity="0.75" />
          <line x1="-52" y1="30" x2="52" y2="30" stroke={theme.accent} strokeWidth="2" />
          <rect x="-8" y="8" width="16" height="22" rx="2" fill={theme.accent} opacity="0.85" />
          <circle cx="0" cy="-14" r="4" fill="#ffffff" opacity="0.9" />
          <path d="M -64 42 H 64" stroke="#ffffff" strokeWidth="1.2" opacity="0.4" />
        </g>
      )}
      {category === 'reactor_benchmark' && (
        <g transform="translate(216 80)" opacity="0.94">
          <rect x="-56" y="-34" width="112" height="76" rx="8" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.28)" />
          <rect x="-42" y="8" width="18" height="24" rx="3" fill={theme.accent} />
          <rect x="-16" y="-6" width="18" height="38" rx="3" fill="#ffffff" opacity="0.88" />
          <rect x="10" y="-20" width="18" height="52" rx="3" fill={theme.accent} opacity="0.85" />
          <rect x="32" y="0" width="14" height="32" rx="3" fill="#ffffff" opacity="0.55" />
          <path d="M -44 -24 L 34 -24" stroke="#ffffff" strokeWidth="1.4" strokeDasharray="5 4" opacity="0.6" />
        </g>
      )}
      {category === 'policy_economics' && (
        <g transform="translate(224 80)" opacity="0.94">
          <rect x="-54" y="-32" width="108" height="70" rx="8" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.28)" />
          <path d="M -40 24 L -18 4 L 0 14 L 24 -12 L 42 -22" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="-18" cy="4" r="3.2" fill={theme.accent} />
          <circle cx="0" cy="14" r="3.2" fill={theme.accent} />
          <circle cx="24" cy="-12" r="3.2" fill={theme.accent} />
          <path d="M -40 -18 H 40" stroke={theme.accent} strokeWidth="1.4" strokeDasharray="4 4" opacity="0.75" />
          <path d="M 30 26 L 42 14 M 42 14 H 32 M 42 14 V 24" fill="none" stroke={theme.accent} strokeWidth="2" strokeLinecap="round" />
        </g>
      )}

      {/* 文案 */}
      <text x="30" y="34" fontSize="9.5" fontWeight="700" letterSpacing="1.6" fill={theme.accent}>
        {theme.label}
      </text>
      <text x="30" y="58" fontSize="15" fontWeight="800" fill="#ffffff">
        {categoryLabel}
      </text>
      <rect x="30" y="68" width="34" height="3" rx="1.5" fill={theme.accent} />
      <text x="30" y="152" fontSize="10.5" fontWeight="600" fill="rgba(255,255,255,0.86)">
        {shortOrg}
      </text>
      <text x="30" y="171" fontSize="10" fontWeight="700" fontFamily="ui-monospace, Consolas, monospace" fill="rgba(255,255,255,0.78)">
        {year} · {format}
      </text>
      {locked && (
        <g transform="translate(268 24)">
          <rect x="-14" y="-13" width="28" height="26" rx="7" fill="rgba(11,37,69,0.55)" stroke="rgba(255,255,255,0.35)" />
          <rect x="-6" y="-1" width="12" height="9" rx="2" fill="#ffffff" />
          <path d="M -4 -1 V -4 A 4 4 0 0 1 4 -4 V -1" fill="none" stroke="#ffffff" strokeWidth="1.8" />
        </g>
      )}
    </svg>
  )
}

function VisibilityBadge({ visibility, label }: { visibility: string; label: string }) {
  const b = VISIBILITY_BADGE[visibility] || VISIBILITY_BADGE.internal
  return (
    <span className={`rp-badge ${b.cls}`}>
      <span aria-hidden="true">{b.icon}</span>
      {label}
    </span>
  )
}

function LockGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="2" fill="currentColor" />
      <path d="M5.5 7V5.2A2.5 2.5 0 0 1 10.5 5.2V7" stroke="currentColor" strokeWidth="1.6" fill="none" />
    </svg>
  )
}

function ReportCardView({ report, index }: { report: ReportCard; index: number }) {
  const open = () => navigate(`/reports/${encodeURIComponent(report.id)}`)
  return (
    <a
      className={`rp-card${report.locked ? ' is-locked' : ''}`}
      href={`/reports/${encodeURIComponent(report.id)}`}
      onClick={(e) => {
        e.preventDefault()
        open()
      }}
      aria-label={`查看报告：${report.title}`}
    >
      <div className="rp-cover-wrap">
        <ReportCoverSvg
          category={report.category}
          categoryLabel={report.categoryLabel}
          year={report.publishYear}
          format={report.fileFormat}
          org={report.org}
          locked={report.locked}
          gradientId={`rp-cover-${index}-${report.category}`}
        />
      </div>
      <div className="rp-card-body">
        <div className="rp-card-badges">
          <VisibilityBadge visibility={report.visibility} label={report.visibilityLabel} />
          <span className="rp-badge is-cat">{report.categoryLabel}</span>
          {report.isExample && <span className="rp-badge is-example">示例数据</span>}
        </div>
        <h3 className="rp-card-title">{report.title}</h3>
        <div className="rp-card-meta">
          <span>{report.org}</span>
          <span className="rp-dot">·</span>
          <span>{report.publishYear} 年</span>
          <span className="rp-dot">·</span>
          <span>{report.pageCount} 页</span>
          <span className="rp-dot">·</span>
          <span>{report.fileFormat}</span>
        </div>
        {report.locked ? (
          <div className="rp-lock-line">
            <LockGlyph size={14} />
            <span>{report.lockReason || '当前身份无权查看该报告，登录或申请权限后可阅读。'}</span>
          </div>
        ) : (
          <ul className="rp-highlights">
            {report.highlights.slice(0, 3).map((h, i) => (
              <li key={i}>{h}</li>
            ))}
          </ul>
        )}
        <div className="rp-card-foot">
          <span>{report.locked ? '已锁定 · 仅展示书架元信息' : '核心结论速读'}</span>
          <strong>{report.locked ? '查看权限说明 →' : '阅读详情 →'}</strong>
        </div>
      </div>
    </a>
  )
}

/* ------------------------------ 首页精选模块 ------------------------------ */

export function ReportsModule({ user, compact = true }: { user: SessionUser | null; compact?: boolean }) {
  const [items, setItems] = useState<ReportCard[]>([])
  const [banner, setBanner] = useState('示例数据，非生产数据')
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setError('')
    client
      .reports({ featured: true })
      .then((res) => {
        if (cancelled) return
        setItems(Array.isArray(res.items) ? res.items.slice(0, 3) : [])
        setBanner(res.exampleBanner || '示例数据，非生产数据')
        setLoaded(true)
      })
      .catch((e: Error) => {
        if (cancelled) return
        setError(e.message)
        setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [user?.id])

  return (
    <section className={`module rp-root${compact ? ' is-compact' : ''}`} id="reports">
      <style>{REPORTS_STYLES}</style>
      <div className="module-head">
        <div>
          <h2>行业报告精选</h2>
          <p className="module-desc">
            全球趋势、三代前景与施工/堆型对标研报 · 默认展示最新 3 份，支持分类、年份、机构与关键词筛选
          </p>
        </div>
        <div className="module-head-side rp-head-link-row">
          <ExampleBanner text={banner} />
          <a
            className="rb-jump-btn"
            href="/projects/reactor-benchmark"
            onClick={(e) => {
              e.preventDefault()
              client.recentVisit('/projects/reactor-benchmark').catch(() => undefined)
              navigate('/projects/reactor-benchmark')
            }}
          >
            堆型工程量对标 →
          </a>
          <a
            className="rp-all-btn"
            href="/reports"
            onClick={(e) => {
              e.preventDefault()
              client.recentVisit('/reports').catch(() => undefined)
              navigate('/reports')
            }}
          >
            查看全部行业报告 →
          </a>
        </div>
      </div>

      {error ? (
        <div className="rp-empty">行业报告加载失败：{error}</div>
      ) : !loaded ? (
        <div className="rp-loading">正在读取行业报告书架…</div>
      ) : items.length === 0 ? (
        <div className="rp-empty">暂无已发布的行业报告。</div>
      ) : (
        <div className="rp-grid">
          {items.map((report, i) => (
            <ReportCardView key={report.id} report={report} index={i} />
          ))}
        </div>
      )}
    </section>
  )
}

/* ------------------------------ 独立页 /reports ------------------------------ */

export function ReportsPage({ user }: { user: SessionUser | null }) {
  const [category, setCategory] = useState('all')
  const [year, setYear] = useState('')
  const [org, setOrg] = useState('')
  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [items, setItems] = useState<ReportCard[]>([])
  const [total, setTotal] = useState(0)
  const [years, setYears] = useState<number[]>([])
  const [orgs, setOrgs] = useState<string[]>([])
  const [categories, setCategories] = useState<Array<{ id: string; label: string }>>(CATEGORY_TABS)
  const [banner, setBanner] = useState('示例数据，非生产数据')
  const [loginHint, setLoginHint] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // 关键词输入防抖
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(qInput.trim()), 280)
    return () => window.clearTimeout(timer)
  }, [qInput])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    client
      .reports({ category, year, org, q })
      .then((res) => {
        if (cancelled) return
        setItems(Array.isArray(res.items) ? res.items : [])
        setTotal(Number(res.total ?? res.items?.length ?? 0))
        setYears(Array.isArray(res.years) ? res.years : [])
        setOrgs(Array.isArray(res.orgs) ? res.orgs : [])
        if (Array.isArray(res.categories) && res.categories.length > 0) {
          setCategories(res.categories)
        }
        setBanner(res.exampleBanner || '示例数据，非生产数据')
        setLoginHint(res.loginHint ?? null)
        setLoading(false)
      })
      .catch((e: Error) => {
        if (cancelled) return
        setError(e.message)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [category, year, org, q, user?.id])

  const tabs = useMemo(() => {
    const known = new Set(categories.map((c) => c.id))
    const merged = [{ id: 'all', label: '全部' }]
    for (const c of CATEGORY_TABS) {
      if (c.id !== 'all' && known.has(c.id)) merged.push(c)
    }
    for (const c of categories) {
      if (!merged.some((m) => m.id === c.id)) merged.push(c)
    }
    return merged
  }, [categories])

  const hasFilter = category !== 'all' || year !== '' || org !== '' || qInput.trim() !== '' || q !== ''
  const clearFilters = () => {
    setCategory('all')
    setYear('')
    setOrg('')
    setQInput('')
    setQ('')
  }

  return (
    <section className="module workspace-module rp-root">
      <style>{REPORTS_STYLES}</style>
      <div className="module-head">
        <div>
          <h2>行业报告</h2>
          <p className="module-desc">
            研报书架：全球核电趋势、国内三代前景、堆型与施工对标、政策与经济性；按权限分级阅读、预览与下载。
          </p>
        </div>
        <div className="module-head-side rp-head-link-row">
          <ExampleBanner text={banner} />
          <a
            className="rb-jump-btn"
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

      <div className="rp-toolbar">
        <div className="rp-cat-tabs" role="tablist" aria-label="行业报告主题分类">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={category === t.id}
              className={`rp-cat-tab${category === t.id ? ' active' : ''}`}
              onClick={() => setCategory(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="rp-filters">
          <div className="rp-filter-field">
            <label htmlFor="rp-year">发布年份</label>
            <select id="rp-year" value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">全部年份</option>
              {years.map((y) => (
                <option key={y} value={String(y)}>
                  {y} 年
                </option>
              ))}
            </select>
          </div>
          <div className="rp-filter-field">
            <label htmlFor="rp-org">出品机构</label>
            <select id="rp-org" value={org} onChange={(e) => setOrg(e.target.value)}>
              <option value="">全部机构</option>
              {orgs.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
          <div className="rp-filter-field">
            <label htmlFor="rp-q">关键词</label>
            <input
              id="rp-q"
              type="search"
              placeholder="搜索标题、机构、核心结论…"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setQ(qInput.trim())
              }}
            />
          </div>
          <div className="rp-filter-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={clearFilters}
              disabled={!hasFilter}
            >
              清空筛选
            </button>
          </div>
        </div>
      </div>

      {loginHint && <p className="rp-preview-hint" style={{ marginBottom: 12 }}>{loginHint}</p>}

      <div className="rp-result-line">
        <span>
          共 <strong>{total}</strong> 份已发布报告{hasFilter ? '（已应用筛选）' : ''}
        </span>
        <span>书架默认按发布时间倒序 · 无权报告仅展示基础元信息</span>
      </div>

      {error ? (
        <div className="rp-empty">行业报告加载失败：{error}</div>
      ) : loading ? (
        <div className="rp-loading">正在读取行业报告书架…</div>
      ) : items.length === 0 ? (
        <div className="rp-empty">
          当前筛选条件下没有已发布的行业报告。
          {hasFilter && (
            <div style={{ marginTop: 10 }}>
              <button type="button" className="btn btn-outline" onClick={clearFilters}>
                清空筛选
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="rp-grid">
          {items.map((report, i) => (
            <ReportCardView key={report.id} report={report} index={i} />
          ))}
        </div>
      )}
    </section>
  )
}

/* ------------------------------ 对标矢量图示 ------------------------------ */

function BenchmarkChart({ items }: { items: ReportBenchmarkItem[] }) {
  const maxVal = useMemo(() => {
    let m = 1
    for (const it of items) {
      m = Math.max(m, Math.abs(Number(it.seriesA?.value) || 0), Math.abs(Number(it.seriesB?.value) || 0))
    }
    return m
  }, [items])

  const rowHeight = 96
  const height = items.length * rowHeight + 34
  const labelX = 12
  const barX = 188
  const barMaxW = 400
  const colorA = '#1f5fbf'
  const colorB = '#c47a12'

  return (
    <div className="rp-bench-svg">
      <svg viewBox={`0 0 760 ${height}`} width="100%" role="img" aria-label="对标结论矢量图示">
        <text x={labelX} y="16" fontSize="11" fontWeight="700" fill="#5a6570">
          对标图示 · 示例相对指数（示例数据，非生产数据）
        </text>
        {items.map((it, idx) => {
          const y0 = 30 + idx * rowHeight
          const a = Number(it.seriesA?.value) || 0
          const b = Number(it.seriesB?.value) || 0
          const wa = Math.max(3, (Math.abs(a) / maxVal) * barMaxW)
          const wb = Math.max(3, (Math.abs(b) / maxVal) * barMaxW)
          return (
            <g key={`${it.label}-${idx}`}>
              <text x={labelX} y={y0 + 10} fontSize="12" fontWeight="700" fill="#0b2545">
                {it.label.length > 26 ? `${it.label.slice(0, 26)}…` : it.label}
              </text>
              <rect x={barX} y={y0 + 18} width={barMaxW} height="14" rx="4" fill="#eef2f6" />
              <rect x={barX} y={y0 + 18} width={wa} height="14" rx="4" fill={colorA} />
              <text x={barX} y={y0 + 48} fontSize="11" fill="#3d4754">
                {it.seriesA.name}：<tspan fontWeight="700" fill="#0b2545">{a}</tspan> {it.unit}
              </text>
              <rect x={barX} y={y0 + 56} width={barMaxW} height="14" rx="4" fill="#eef2f6" />
              <rect x={barX} y={y0 + 56} width={wb} height="14" rx="4" fill={colorB} />
              <text x={barX} y={y0 + 86} fontSize="11" fill="#3d4754">
                {it.seriesB.name}：<tspan fontWeight="700" fill="#0b2545">{b}</tspan> {it.unit}
                {it.note ? ` · ${it.note}` : ''}
              </text>
              <line x1={labelX} y1={y0 + rowHeight - 4} x2={748} y2={y0 + rowHeight - 4} stroke="rgba(11,37,69,0.08)" />
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/* ------------------------------ 详情 /reports/:id ------------------------------ */

interface LockedReportData {
  error?: string
  code?: string
  locked?: boolean
  lockReason?: string
  title?: string
  visibility?: string
  visibilityLabel?: string
  report?: {
    id?: string
    title?: string
    category?: ReportCategory
    categoryLabel?: string
    org?: string
    publishYear?: number
    pageCount?: number
    fileFormat?: string
    visibility?: string
    visibilityLabel?: string
    isExample?: boolean
  }
}

function LockedReportView({
  data,
  onBack,
}: {
  data: LockedReportData
  onBack: () => void
}) {
  const info = data.report
  const title = data.title || info?.title || '受控行业报告'
  const visibility = data.visibility || info?.visibility || 'restricted'
  const visibilityLabel = data.visibilityLabel || info?.visibilityLabel || '受限'
  const reason =
    data.lockReason || data.error || '当前身份无权查看该报告，请登录具备相应权限的账号后重试。'
  return (
    <div className="rp-locked" role="alert">
      <div className="rp-locked-banner">
        <span className="rp-locked-icon" aria-hidden="true">
          <svg width="34" height="34" viewBox="0 0 32 32" fill="none">
            <rect x="6" y="14" width="20" height="14" rx="4" fill="#ffffff" />
            <path d="M11 14V10.5A5 5 0 0 1 21 10.5V14" stroke="#ffffff" strokeWidth="2.6" fill="none" />
            <circle cx="16" cy="21" r="2.2" fill="#0b2545" />
          </svg>
        </span>
        <div>
          <h2>该报告已锁定 · 无权访问</h2>
          <p>行业报告按公开 / 内部 / 受限三级权限管控，服务端已拦截正文、对标明细与附件字节。</p>
        </div>
      </div>
      <div className="rp-locked-body">
        <div className="rp-card-badges">
          <VisibilityBadge visibility={visibility} label={visibilityLabel} />
          {info?.categoryLabel && <span className="rp-badge is-cat">{info.categoryLabel}</span>}
          {info?.isExample && <span className="rp-badge is-example">示例数据</span>}
        </div>
        <h3 className="rp-locked-title">{title}</h3>
        <p className="rp-locked-reason">{reason}</p>
        {info && (
          <div className="rp-locked-meta">
            {info.org && <span>出品机构：{info.org}</span>}
            {info.publishYear ? <span>发布年份：{info.publishYear} 年</span> : null}
            {info.pageCount ? <span>页数：{info.pageCount} 页</span> : null}
            {info.fileFormat && <span>格式：{info.fileFormat}</span>}
          </div>
        )}
        <ul className="rp-locked-tips">
          <li>公开报告：游客与所有登录角色均可阅读、预览与下载。</li>
          <li>内部报告：任意登录用户可阅读、预览与下载，未登录游客被锁定。</li>
          <li>受限报告：仅具备受限报告阅读权限的角色可访问，阅读与下载将叠加实名水印并写入审计日志。</li>
        </ul>
        <div className="rp-locked-actions">
          <button type="button" className="btn btn-primary" onClick={onBack}>
            返回行业报告书架
          </button>
          <span className="rp-panel-sub">如需访问受限报告，请联系内容审核或造价授权身份按流程申请。</span>
        </div>
      </div>
    </div>
  )
}

export function ReportDetailPage({ id, user }: { id: string; user: SessionUser | null }) {
  const [detail, setDetail] = useState<ReportDetail | null>(null)
  const [banner, setBanner] = useState('示例数据，非生产数据')
  const [watermark, setWatermark] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [locked, setLocked] = useState<LockedReportData | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState('')

  const [structured, setStructured] = useState<ReportStructuredPreviewResponse | null>(null)
  const [structuredLoading, setStructuredLoading] = useState(false)
  const [structuredError, setStructuredError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setDetail(null)
    setLocked(null)
    setNotFound(false)
    setError('')
    setStructured(null)
    setStructuredError('')
    client
      .report(id)
      .then((res) => {
        if (cancelled) return
        setDetail(res.item)
        setBanner(res.exampleBanner || '示例数据，非生产数据')
        setWatermark(res.watermark ?? res.item.watermark ?? null)
        setLoading(false)
      })
      .catch((e: Error & { status?: number; data?: LockedReportData }) => {
        if (cancelled) return
        if (e.status === 403 && e.data?.locked) {
          setLocked(e.data)
        } else if (e.status === 404) {
          setNotFound(true)
        } else {
          setError(e.message)
        }
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [id, user?.id])

  // PPT / Word：内网离线结构化预览面板（不请求原始字节，不访问外网）
  useEffect(() => {
    if (!detail || detail.previewMode !== 'structured') return
    let cancelled = false
    setStructuredLoading(true)
    setStructuredError('')
    client
      .reportPreview(id)
      .then((res) => {
        if (cancelled) return
        setStructured(res)
        if (res.watermark) setWatermark(res.watermark)
        setStructuredLoading(false)
      })
      .catch((e: Error) => {
        if (cancelled) return
        setStructuredError(e.message)
        setStructuredLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [detail?.id, detail?.previewMode, id, user?.id])

  const goBack = () => navigate('/reports')

  if (loading) {
    return (
      <section className="module workspace-module rp-root">
        <style>{REPORTS_STYLES}</style>
        <div className="rp-loading">正在读取行业报告详情…</div>
      </section>
    )
  }

  if (locked) {
    return (
      <section className="module workspace-module rp-root">
        <style>{REPORTS_STYLES}</style>
        <div className="rp-back-row">
          <a
            className="rp-back-link"
            href="/reports"
            onClick={(e) => {
              e.preventDefault()
              goBack()
            }}
          >
            ← 返回行业报告书架
          </a>
          <ExampleBanner text={banner} />
        </div>
        <LockedReportView data={locked} onBack={goBack} />
      </section>
    )
  }

  if (notFound) {
    return (
      <section className="module workspace-module rp-root">
        <style>{REPORTS_STYLES}</style>
        <div className="rp-empty">
          报告不存在或尚未发布。
          <div style={{ marginTop: 10 }}>
            <button type="button" className="btn btn-outline" onClick={goBack}>
              返回行业报告书架
            </button>
          </div>
        </div>
      </section>
    )
  }

  if (error || !detail) {
    return (
      <section className="module workspace-module rp-root">
        <style>{REPORTS_STYLES}</style>
        <div className="rp-empty">
          行业报告加载失败：{error || '未知错误'}
          <div style={{ marginTop: 10 }}>
            <button type="button" className="btn btn-outline" onClick={goBack}>
              返回行业报告书架
            </button>
          </div>
        </div>
      </section>
    )
  }

  const isRestricted = detail.visibility === 'restricted'
  const showWatermark = Boolean(watermark) && (isRestricted || detail.visibility === 'internal')
  const downloadHref = `/api/reports/${encodeURIComponent(detail.id)}/download`
  const previewHref = `/api/reports/${encodeURIComponent(detail.id)}/preview`

  return (
    <section className="module workspace-module rp-root">
      <style>{REPORTS_STYLES}</style>
      <div className="rp-detail-wrap">
        {isRestricted && watermark && (
          <div className="rp-wm-layer" aria-hidden="true">
            {Array.from({ length: 15 }).map((_, i) => (
              <span key={i}>{watermark}</span>
            ))}
          </div>
        )}

        <div className="rp-back-row">
          <a
            className="rp-back-link"
            href="/reports"
            onClick={(e) => {
              e.preventDefault()
              goBack()
            }}
          >
            ← 返回行业报告书架
          </a>
          <ExampleBanner text={banner} />
        </div>

        <div className="rp-detail-hero">
          <div className="rp-detail-cover">
            <ReportCoverSvg
              category={detail.category}
              categoryLabel={detail.categoryLabel}
              year={detail.publishYear}
              format={detail.fileFormat}
              org={detail.org}
              gradientId={`rp-detail-cover-${detail.id}`}
            />
          </div>
          <div className="rp-detail-info">
            <div className="rp-card-badges">
              <VisibilityBadge visibility={detail.visibility} label={detail.visibilityLabel} />
              <span className="rp-badge is-cat">{detail.categoryLabel}</span>
              {detail.isExample && <span className="rp-badge is-example">示例数据，非生产数据</span>}
              {showWatermark && watermark && (
                <span className="rp-wm-note">
                  <LockGlyph size={12} /> 实名水印：{watermark}
                </span>
              )}
            </div>
            <h2 className="rp-detail-title">{detail.title}</h2>
            <div className="rp-detail-meta">
              <span>
                出品机构：<strong>{detail.org}</strong>
              </span>
              <span>
                发布年份：<strong>{detail.publishYear} 年</strong>
              </span>
              <span>
                页数：<strong>{detail.pageCount} 页</strong>
              </span>
              <span>
                格式：<strong>{detail.fileFormat}</strong>
              </span>
            </div>
            <p className="rp-detail-summary">{detail.summary}</p>
            <div className="rp-detail-actions">
              <a className="rp-download-btn" href={downloadHref} download={detail.attachment?.fileName || undefined}>
                ↓ 本地下载
              </a>
              {detail.attachment && (
                <span className="rp-file-chip" title={detail.attachment.fileName}>
                  附件：{detail.attachment.fileName} · {detail.attachment.sizeLabel}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="rp-panel">
          <div className="rp-panel-head">
            <h3>核心结论速读</h3>
            <span className="rp-panel-sub">共 {detail.highlights.length} 条核心结论</span>
          </div>
          <ol className="rp-points">
            {detail.highlights.map((h, i) => (
              <li key={i}>
                <span className="rp-point-num">{i + 1}</span>
                {h}
              </li>
            ))}
          </ol>
        </div>

        {detail.benchmarkItems.length > 0 && (
          <div className="rp-panel">
            <div className="rp-panel-head">
              <h3>对标结论摘要与矢量图示</h3>
              <span className="rp-panel-sub">全部为示例相对指数，仅用于演示对标方法</span>
            </div>
            <div className="rp-bench-wrap">
              <p className="rp-bench-note">
                示例数据，非生产数据：下列指标均为脱敏示例相对指数，不代表任何真实机组、项目或机构的绩效评价。
              </p>
              <BenchmarkChart items={detail.benchmarkItems} />
            </div>
          </div>
        )}

        <div className="rp-panel">
          <div className="rp-panel-head">
            <h3>完整要点</h3>
            <span className="rp-panel-sub">报告正文要点（脱敏示例口径）</span>
          </div>
          {detail.body ? (
            <pre className="rp-body-text">{detail.body}</pre>
          ) : (
            <p className="rp-preview-hint">本报告未提供结构化正文要点，请通过下方在线预览或本地下载查看原文。</p>
          )}
        </div>

        <div className="rp-panel">
          <div className="rp-panel-head">
            <h3>在线预览</h3>
            <span className="rp-panel-sub">
              {detail.previewMode === 'pdf' ? 'PDF 同源内嵌预览' : 'PPT / Word 内网离线结构化预览'}
              {watermark ? ` · 水印：${watermark}` : ''}
            </span>
          </div>
          {detail.previewMode === 'pdf' ? (
            <>
              <iframe
                className="rp-preview-frame"
                src={previewHref}
                title={`${detail.title} 在线预览`}
                aria-label={`${detail.title} 在线预览`}
              />
              <p className="rp-preview-hint">
                预览由本机同源服务提供，不加载任何外部字体、图片或第三方预览器；预览行为写入审计日志。
              </p>
            </>
          ) : structuredLoading ? (
            <div className="rp-loading">正在读取内网离线结构化预览…</div>
          ) : structuredError ? (
            <div className="rp-empty">结构化预览加载失败：{structuredError}</div>
          ) : structured ? (
            <div className="rp-structured">
              <p className="rp-structured-notice">{structured.notice}</p>
              <div className="rp-structured-meta">
                <span>标题：{structured.report.title}</span>
                <span>机构：{structured.report.org}</span>
                <span>格式：{structured.report.fileFormat}</span>
                {structured.watermark && <span>实名水印：{structured.watermark}</span>}
              </div>
              <ol className="rp-points">
                {structured.report.highlights.map((h, i) => (
                  <li key={i}>
                    <span className="rp-point-num">{i + 1}</span>
                    {h}
                  </li>
                ))}
              </ol>
              {structured.report.body && <pre className="rp-body-text">{structured.report.body}</pre>}
              <p className="rp-preview-hint">
                如需查看原始排版，请使用上方「本地下载」获取 {detail.fileFormat} 文件。
              </p>
            </div>
          ) : (
            <div className="rp-empty">暂无可用的结构化预览内容。</div>
          )}
        </div>
      </div>
    </section>
  )
}
