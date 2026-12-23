import { useEffect, useRef, useState } from 'react'
import {
  client,
  type AdminAnalyticsResponse,
  type AdminAuditItem,
  type AdminCatalogResponse,
  type AdminMajorEventItem,
  type AdminNewsDetail,
  type AdminNewsListItem,
  type AdminOverview,
  type AdminPracticeDetail,
  type AdminPracticeListItem,
  type AdminTopicItem,
  type CatalogBatchItem,
  type CatalogMeta,
  type CriticalChainResponse,
  type CsvImportResponse,
  type MajorEventLevel,
  type MajorEventUpdateInput,
  type MajorEventVisibility,
  type ReviewResponse,
  type SessionUser,
  type TopicAttachmentItem,
  type TopicMetricItem,
  type TopicStepItem,
} from '../api/client'
import { ExampleBanner } from '../components/ProvenanceNote'
import { normalizeTopicStage } from '../components/TopicVisuals'
import { ReportsTab } from './AdminReportsTab'
import { AdminReactorBenchmarkTab } from './AdminReactorBenchmarkTab'
import { AdminScheduleBenchmarkTab } from './AdminScheduleBenchmarkTab'
import { AdminMethodologyTab } from './AdminMethodologyTab'

type CatalogKey = 'units' | 'plans' | 'hualong' | 'cost'
type SetMsg = (message: string) => void
type TransitionAction = 'submit' | 'approve' | 'publish' | 'reject' | 'withdraw'

const STATUS_LABELS: Record<string, string> = {
  draft: '草稿',
  pending: '待审核',
  approved: '已通过',
  published: '已发布',
  rejected: '已退回',
  withdrawn: '已撤回',
}

const ACTION_LABELS: Record<string, string> = {
  submit: '提交审核',
  approve: '通过',
  publish: '发布',
  reject: '退回',
  withdraw: '撤回',
  revise: '退回修改',
  activate: '切回批次',
}

const NEWS_CATEGORIES = ['停复工', '工期创优', '造价创优', '里程碑']

const CATALOG_TITLES: Record<CatalogKey, string> = {
  units: '全球机组目录',
  plans: '核电发展规划',
  hualong: '华龙项目群',
  cost: '造价明细（仅造价维护身份可见）',
}

const TOPIC_STAGES: Array<{ id: string; code: string; label: string }> = [
  { id: 'civil', code: '01', label: '01 土建施工' },
  { id: 'lift', code: '02', label: '02 穹顶与重件吊装' },
  { id: 'install', code: '03', label: '03 核岛/常规岛安装' },
  { id: 'commission', code: '04', label: '04 联合调试与数字化移交' },
]

const HERO_ICONS: Array<{ id: string; label: string }> = [
  { id: 'auto-weld', label: '主管道自动焊' },
  { id: 'open-top', label: '开顶法吊装' },
  { id: 'modular', label: '模块化建造' },
  { id: 'civil', label: '核岛土建' },
  { id: 'coastal', label: '海工取排水' },
  { id: 'digital', label: '三维数字化移交' },
]

const SAMPLE_UNITS_CSV = `id,name,country,status,reactor,model,modelShort,capacityMw,startDate,fcdDate,firstGridDate,commercialDate,durationMonths,lat,lon
ex-cn-a1,示例站 A-1,示例国·东海,operating,PWR,HPR1000,HPR1000,1150,2014-03-01,2014-03-01,2019-08-15,2019-11-01,65,28.5,121.2
ex-cn-b2,示例站 B-2,示例国·东海,under_construction,PWR,HPR1000,HPR1000,1200,2022-06-01,2022-06-01,,,54,27.1,120.4
ex-cn-new1,示例站 H-1（CSV导入）,示例国·东海,under_construction,PWR,HPR1000,HPR1000,1212,2024-09-01,2024-09-01,,,28,26.8,120.1`

const SAMPLE_HUALONG_CSV = `id,group,name,stage,completionPct,attention,attentionText,fcdMonth,targetPct,delayReason,recent,next,risk
hl-10-a,hpr10,示例华龙 1.0 · 机组甲,调试,92,normal,正常,54,95,,完成冷态功能试验并转入热试准备,启动热态功能试验,主泵试运行接口需前置复核
hl-20-csv1,hpr20,示例华龙 2.0 · 机组己（CSV导入）,安装,68,watch,关注,38,74,蒸汽发生器大件供货窗口微调,完成核岛穹顶吊装与主管道组对,开展主管道窄间隙自动焊,常规岛主设备到货节拍需跟踪`

const SAMPLE_TOPIC_JSON = JSON.stringify(
  {
    title: '核岛主管道窄间隙自动焊技术（示例）',
    summary:
      '采用轨道式窄间隙热丝 TIG 自动焊替代传统手工焊，显著压缩主管道焊接关键路径工期并提升一次合格率。',
    stageId: 'install',
    heroIcon: 'auto-weld',
    metrics: [
      { label: '单口焊接工期', chartType: 'compare', beforeValue: 14, afterValue: 6, unit: '天', deltaText: '-57%' },
      { label: '焊缝射线一次合格率', chartType: 'arc', value: 99.4, unit: '%', deltaText: '优等达标' },
      { label: '高辐照区人工暴露', chartType: 'ring', value: 62, unit: '%', deltaText: '-62%' },
    ],
    steps: [
      { title: '窄间隙坡口机加工', tag: '工序准备', detail: '坡口组对精度控制 ±0.3mm' },
      { title: '轨道装夹与激光自动对中', tag: '精度校准', detail: '视觉引导消除偏焊风险' },
      { title: '窄间隙热丝 TIG 自动焊', tag: '核心施焊', detail: '多层多道连续自动熔敷' },
      { title: 'PAUT 相控阵无损检验', tag: '质量闭环', detail: '数字化扫查自动留痕归档' },
    ],
    applicability:
      '三代核电主管道不锈钢/低合金钢大厚壁环焊缝\n主泵/蒸发器接管嘴等关键路径工期受限区域\n需降低焊工近距离高劳动强度与辐照暴露作业',
    boundary:
      '坡口组对精度须控制在 ±0.3mm 以内并完成清根\n现场须具备 380V 稳压电源及高纯氩气集中供气\n操作人员须持核安全局认可的自动焊操作资格证',
    body: '本专题系统阐述核岛主管道窄间隙热丝 TIG 自动焊工艺原理、核心工装配置、实施工序及验收控制要点，可供华龙及三代在建项目主管道安装阶段直接复用。',
    attachments: [
      { name: '主管道窄间隙自动焊工艺汇报（示例）.pptx', ext: 'PPTX', sizeText: '4.2 MB' },
      { name: '自动焊施工工法与现场交底书（示例）.pdf', ext: 'PDF', sizeText: '1.8 MB' },
    ],
  },
  null,
  2,
)

const ADMIN_STYLES = `
.adm-root { --adm-navy: #0b2545; --adm-navy-deep: #071828; --adm-blue: #1f5fbf; --adm-blue-solid: #2563a6; --adm-blue-soft: #eef3f8; --adm-green: #1f7a4d; --adm-green-soft: #e3f3eb; --adm-amber: #7a5410; --adm-amber-bg: #fff6df; --adm-amber-border: #f0d7a2; --adm-red: #b42318; --adm-red-bg: #fdecea; --adm-surface-low: #f7f9fb; --adm-track: #e4eaf0; --adm-line: rgba(11, 37, 69, 0.1); --adm-mono: ui-monospace, Consolas, Menlo, monospace; }
.adm-tabs-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; margin-bottom: 14px; }
.adm-seg-tabs { display: inline-flex; flex-wrap: wrap; padding: 4px; background: var(--adm-track); border-radius: 10px; gap: 4px; }
.adm-seg-tabs button { border: 0; background: transparent; padding: 7px 14px; border-radius: 7px; font-size: 13px; font-weight: 650; color: #3d4754; cursor: pointer; transition: background-color 0.15s ease, color 0.15s ease; }
.adm-seg-tabs button:hover { color: var(--adm-navy); }
.adm-seg-tabs button.active { background: var(--adm-blue-solid); color: #fff; box-shadow: 0 2px 6px rgba(31, 95, 191, 0.25); }
.adm-role-pill { font-size: 12px; color: #3d4754; background: #fff; border: 1px solid var(--adm-line); border-radius: 999px; padding: 5px 12px; font-weight: 600; }
.adm-panel { background: #fff; border: 1px solid var(--adm-line); border-radius: 12px; box-shadow: 0 8px 24px rgba(16, 35, 61, 0.05); padding: 18px 20px; margin-bottom: 16px; }
.adm-panel-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
.adm-panel-head h3 { margin: 0; font-size: 17px; color: var(--adm-navy); font-weight: 700; }
.adm-head-left { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.adm-tag { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap; }
.adm-tag-amber { background: var(--adm-amber-bg); color: var(--adm-amber); border: 1px solid var(--adm-amber-border); }
.adm-tag-green { background: var(--adm-green-soft); color: var(--adm-green); }
.adm-tag-blue { background: var(--adm-blue-soft); color: var(--adm-blue); }
.adm-tag-red { background: var(--adm-red-bg); color: var(--adm-red); }
.adm-tag-gray { background: var(--adm-track); color: #3d4754; }
.adm-mono { font-family: var(--adm-mono); }
.adm-meta-strip { display: flex; flex-wrap: wrap; gap: 8px 18px; padding: 10px 14px; border-radius: 8px; background: var(--adm-surface-low); border: 1px solid var(--adm-line); font-size: 12px; color: #3d4754; margin-bottom: 14px; }
.adm-meta-strip strong { color: var(--adm-navy); font-weight: 700; }
.adm-meta-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 12px; }
.adm-batch-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding-top: 12px; border-top: 1px solid var(--adm-line); margin-top: 8px; }
.adm-batch-left { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.adm-note-input { width: 280px; max-width: 100%; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 8px; padding: 7px 10px; font-size: 12.5px; background: #fff; }
.adm-csv-drawer { margin-top: 14px; border: 1px solid rgba(31, 95, 191, 0.28); background: var(--adm-blue-soft); border-radius: 10px; padding: 14px 16px; display: grid; gap: 10px; }
.adm-csv-drawer textarea { width: 100%; font-family: var(--adm-mono); font-size: 12px; border: 1px solid rgba(11, 37, 69, 0.18); border-radius: 8px; padding: 8px 10px; background: #fff; color: #1f2933; }
.adm-plan-editor-note { margin-bottom: 10px; padding: 9px 12px; border-radius: 8px; background: var(--adm-blue-soft); border: 1px solid rgba(31, 95, 191, 0.22); color: #1e3a5f; font-size: 12px; line-height: 1.6; }
.adm-approval-block { margin-top: 14px; padding: 12px 14px; border: 1px solid var(--adm-line); border-radius: 10px; background: var(--adm-surface-low); min-width: 0; }
.adm-approval-head { display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 8px 12px; }
.adm-approval-head strong { color: var(--adm-navy); font-size: 13px; }
.adm-approval-table { min-width: 640px; }
.adm-approval-table input { width: 100%; min-width: 72px; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 6px; padding: 5px 7px; font-size: 12px; background: #fff; color: #1f2933; }
.adm-approval-table td { padding: 5px 6px; }
.adm-master-detail { display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: 16px; align-items: start; margin-top: 14px; }
.adm-sidebar { background: var(--adm-surface-low); border: 1px solid var(--adm-line); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 9px; }
.adm-search { width: 100%; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 8px; padding: 7px 10px; background: #fff; font-size: 12.5px; }
.adm-btn-dashed { width: 100%; border: 1px dashed var(--adm-blue); background: #fff; color: var(--adm-blue); border-radius: 8px; padding: 7px 10px; font-size: 12px; font-weight: 700; cursor: pointer; }
.adm-btn-dashed:hover { background: var(--adm-blue-soft); }
.adm-scroll-list { display: grid; gap: 6px; max-height: 540px; overflow-y: auto; padding-right: 2px; }
.adm-item-card { width: 100%; text-align: left; border: 1px solid var(--adm-line); background: #fff; border-radius: 8px; padding: 9px 11px; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 8px; transition: border-color 0.15s ease, background-color 0.15s ease; }
.adm-item-card:hover { border-color: rgba(31, 95, 191, 0.45); }
.adm-item-card.active { border: 1.5px solid var(--adm-blue); background: var(--adm-blue-soft); box-shadow: 0 0 0 1px rgba(31, 95, 191, 0.15); }
.adm-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
.adm-detail-box { background: #fff; border: 1px solid var(--adm-line); border-radius: 12px; padding: 16px 18px; min-width: 0; }
.adm-detail-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding-bottom: 10px; margin-bottom: 14px; border-bottom: 1px solid var(--adm-line); }
.adm-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 14px; }
.adm-reject-bar { margin-top: 12px; background: #fff9f8; border: 1px solid rgba(180, 35, 24, 0.25); border-left: 4px solid var(--adm-red); border-radius: 8px; padding: 11px 14px; display: grid; gap: 8px; }
.adm-reject-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.adm-reject-input { flex: 1 1 300px; border: 1px solid rgba(180, 35, 24, 0.3); border-radius: 8px; padding: 7px 10px; background: #fff; font-size: 13px; }
.adm-btn-danger { background: var(--adm-red); color: #fff; border: 1px solid transparent; }
.adm-btn-danger-outline { background: #fff; color: var(--adm-red); border: 1px solid rgba(180, 35, 24, 0.35); }
.adm-btn-danger-outline:hover { background: var(--adm-red-bg); }
.adm-btn-green { background: var(--adm-green); color: #fff; border: 1px solid transparent; }
.adm-review-drawer { display: grid; grid-template-columns: minmax(0, 1.85fr) minmax(300px, 1fr); gap: 16px; align-items: start; }
.adm-stepper { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin: 10px 0 14px; }
.adm-step { background: var(--adm-surface-low); border: 1px solid var(--adm-line); border-radius: 8px; padding: 8px 4px; text-align: center; font-size: 11.5px; font-weight: 700; color: #5a6570; }
.adm-step.done { background: var(--adm-green-soft); border-color: rgba(31, 122, 77, 0.25); color: var(--adm-green); }
.adm-step.current { background: var(--adm-blue-soft); border-color: var(--adm-blue); color: var(--adm-blue); }
.adm-step.rejected { background: var(--adm-red-bg); border-color: rgba(180, 35, 24, 0.25); color: var(--adm-red); }
.adm-meta-dl { display: grid; gap: 6px; margin: 0 0 14px; }
.adm-meta-row { display: flex; justify-content: space-between; gap: 10px; padding: 7px 10px; background: var(--adm-surface-low); border: 1px solid var(--adm-line); border-radius: 7px; font-size: 12px; }
.adm-meta-row dt { color: #5a6570; }
.adm-meta-row dd { margin: 0; font-weight: 700; color: var(--adm-navy); text-align: right; }
.adm-tr-selected td { background: var(--adm-blue-soft) !important; }
/* Topic Visual Builder 60:40 */
.adm-builder-bar { background: #fff; border: 1px solid var(--adm-line); border-radius: 12px; padding: 12px 16px; margin-bottom: 16px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; box-shadow: 0 6px 18px rgba(16, 35, 61, 0.04); }
.adm-workbench { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 18px; align-items: start; }
.adm-builder-col { display: grid; gap: 14px; min-width: 0; }
.adm-preview-col { position: sticky; top: 72px; min-width: 0; }
.adm-card-badge { display: inline-flex; padding: 2px 8px; border-radius: 6px; background: var(--adm-blue-soft); color: var(--adm-blue); font-size: 11px; font-weight: 700; font-family: var(--adm-mono); }
.adm-stage-pills { display: flex; flex-wrap: wrap; gap: 8px; }
.adm-stage-pill { border: 1px solid rgba(11, 37, 69, 0.18); background: var(--adm-surface-low); color: #3d4754; border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 650; cursor: pointer; }
.adm-stage-pill.active { background: var(--adm-blue-solid); border-color: var(--adm-blue-solid); color: #fff; }
.adm-kpi-edit-row { background: var(--adm-surface-low); border: 1px solid var(--adm-line); border-radius: 8px; padding: 10px 12px; display: grid; gap: 8px; }
.adm-kpi-top-row { display: grid; grid-template-columns: minmax(120px, 1.4fr) auto auto auto; gap: 8px; align-items: center; }
.adm-kpi-vals { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 12px; color: #3d4754; }
.adm-num-in { width: 72px; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 6px; padding: 4px 7px; background: #fff; font-weight: 700; text-align: center; font-size: 12.5px; }
.adm-dropzone { border: 1.5px dashed rgba(31, 95, 191, 0.45); border-radius: 8px; background: var(--adm-surface-low); padding: 14px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.adm-icon-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; margin-top: 8px; }
.adm-icon-card { border: 1px solid var(--adm-line); border-radius: 8px; background: #fff; padding: 9px 6px; display: flex; flex-direction: column; align-items: center; gap: 5px; cursor: pointer; text-align: center; }
.adm-icon-card.active { border: 1.5px solid var(--adm-blue); background: var(--adm-blue-soft); box-shadow: 0 0 0 1px rgba(31, 95, 191, 0.15); }
.adm-icon-card span { font-size: 11px; font-weight: 650; color: var(--adm-navy); line-height: 1.25; }
.adm-step-row { display: grid; grid-template-columns: auto minmax(0, 1.3fr) minmax(90px, 0.7fr) auto; gap: 8px; align-items: center; padding: 8px 10px; background: var(--adm-surface-low); border: 1px solid var(--adm-line); border-radius: 8px; }
.adm-step-num { width: 26px; height: 26px; border-radius: 6px; background: var(--adm-navy); color: #fff; font-size: 11px; font-weight: 700; font-family: var(--adm-mono); display: inline-flex; align-items: center; justify-content: center; }
.adm-cond-box { border: 1px solid var(--adm-line); border-radius: 8px; padding: 12px; background: var(--adm-surface-low); border-top: 3px solid var(--adm-green); }
.adm-cond-box.amber { border-top-color: #c87f12; }
.adm-preview-card { background: #fff; border: 1px solid rgba(11, 37, 69, 0.14); border-radius: 12px; box-shadow: 0 12px 28px rgba(16, 35, 61, 0.08); overflow: hidden; }
.adm-preview-bar { background: var(--adm-surface-low); border-bottom: 1px solid var(--adm-line); padding: 10px 14px; display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.adm-live-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--adm-green); box-shadow: 0 0 0 3px rgba(31, 122, 77, 0.18); display: inline-block; }
.adm-pv-body { padding: 14px 16px; display: grid; gap: 12px; }
.adm-pv-svg-frame { border: 1px solid var(--adm-line); border-radius: 8px; background: #f8fafc; padding: 8px; }
.adm-pv-gauges { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.adm-pv-gauge { border: 1px solid var(--adm-line); border-radius: 8px; background: var(--adm-surface-low); padding: 8px 6px; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 3px; }
.adm-pv-conds { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.adm-pv-cond { border: 1px solid var(--adm-line); border-radius: 8px; padding: 8px 10px; background: var(--adm-surface-low); border-top: 2.5px solid var(--adm-green); font-size: 11.5px; }
.adm-pv-cond.amber { border-top-color: #c87f12; }
/* Analytics Dashboard */
.adm-kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
.adm-kpi-card { background: #fff; border: 1px solid var(--adm-line); border-radius: 12px; padding: 15px 16px 13px; border-top: 3px solid var(--adm-blue); box-shadow: 0 6px 18px rgba(16, 35, 61, 0.04); display: flex; flex-direction: column; justify-content: space-between; gap: 8px; }
.adm-kpi-card.navy { border-top-color: var(--adm-navy); }
.adm-kpi-card.green { border-top-color: var(--adm-green); }
.adm-kpi-val { font-size: 26px; font-weight: 800; color: var(--adm-navy-deep); font-variant-numeric: tabular-nums; line-height: 1.15; }
.adm-row-65-35 { display: grid; grid-template-columns: minmax(0, 1.85fr) minmax(0, 1fr); gap: 16px; margin-bottom: 16px; }
.adm-row-60-40 { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 16px; margin-bottom: 16px; }
.adm-donut-wrap { display: grid; grid-template-columns: 185px minmax(0, 1fr); gap: 14px; align-items: center; }
.adm-audit-panel { background: #fff; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 12px; overflow: hidden; box-shadow: 0 8px 22px rgba(16, 35, 61, 0.05); }
.adm-security-strip { background: repeating-linear-gradient(-45deg, #f7f9fb, #f7f9fb 8px, #eef2f6 8px, #eef2f6 16px); border-bottom: 1px solid var(--adm-line); padding: 10px 18px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; font-size: 12px; font-weight: 700; color: var(--adm-navy); }
.adm-range-tabs { display: inline-flex; padding: 3px; background: var(--adm-track); border-radius: 8px; gap: 2px; }
.adm-range-tabs button { border: 0; background: transparent; padding: 5px 11px; border-radius: 6px; font-size: 12px; font-weight: 650; color: #3d4754; cursor: pointer; }
.adm-range-tabs button.active { background: var(--adm-navy); color: #fff; }
/* 重大事件 tab */
.adm-major-count { display: inline-flex; align-items: center; padding: 4px 10px; border-radius: 999px; background: #eef3f8; color: #1f5fbf; border: 1px solid rgba(31, 95, 191, 0.25); font-size: 12.5px; font-weight: 750; font-variant-numeric: tabular-nums; white-space: nowrap; }
.adm-major-count.is-full { background: #fdecea; color: #b42318; border-color: rgba(180, 35, 24, 0.3); }
.adm-major-tip { margin: 0 0 12px; font-size: 12px; color: #5a6570; background: #f7f9fb; border: 1px solid var(--adm-line); border-left: 3px solid var(--adm-blue); border-radius: 8px; padding: 9px 12px; line-height: 1.55; }
.adm-major-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.adm-major-toolbar .adm-major-search { width: 240px; max-width: 100%; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 8px; padding: 6px 10px; font-size: 12.5px; background: #fff; }
.adm-major-toolbar .adm-major-filter { display: inline-flex; padding: 3px; background: var(--adm-track); border-radius: 8px; gap: 2px; }
.adm-major-toolbar .adm-major-filter button { border: 0; background: transparent; padding: 5px 11px; border-radius: 6px; font-size: 12px; font-weight: 650; color: #3d4754; cursor: pointer; }
.adm-major-toolbar .adm-major-filter button.active { background: var(--adm-navy); color: #fff; }
.adm-major-list { display: flex; flex-direction: column; gap: 10px; }
.adm-major-row { border: 1px solid var(--adm-line); border-radius: 10px; background: #fff; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
.adm-major-row.is-active { border-color: rgba(31, 95, 191, 0.35); box-shadow: 0 4px 14px rgba(31, 95, 191, 0.07); }
.adm-major-main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.adm-major-title-line { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.adm-major-title-line strong { font-size: 13.5px; color: var(--adm-navy); font-weight: 700; line-height: 1.4; }
.adm-major-level-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; background: #1f5fbf; display: inline-block; }
.adm-major-level-dot.is-safety { background: #b42318; }
.adm-major-level-dot.is-group_warning { background: #c47a12; }
.adm-major-level-dot.is-milestone { background: #1f5fbf; }
.adm-major-sub { margin: 0; font-size: 12px; color: #5a6570; line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.adm-major-meta { font-size: 11.5px; color: #7b8794; font-family: var(--adm-mono); word-break: break-all; }
.adm-major-controls { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr); gap: 10px 14px; padding-top: 10px; border-top: 1px dashed var(--adm-line); align-items: start; }
.adm-major-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.adm-major-field.is-expiry { grid-column: 1 / -1; }
.adm-major-label { font-size: 11px; font-weight: 700; color: #5a6570; letter-spacing: 0.03em; }
.adm-major-seg { display: flex; flex-wrap: wrap; gap: 6px; }
.adm-major-chip { border: 1px solid rgba(11, 37, 69, 0.18); background: #fff; color: #3d4754; border-radius: 7px; padding: 5px 10px; font-size: 12px; font-weight: 650; cursor: pointer; white-space: nowrap; transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease; }
.adm-major-chip:hover:not(:disabled) { border-color: rgba(31, 95, 191, 0.45); }
.adm-major-chip:disabled, .adm-exp-btn:disabled, .adm-major-switch:disabled { opacity: 0.55; cursor: not-allowed; }
.adm-major-chip.is-selected { background: var(--adm-navy); border-color: var(--adm-navy); color: #fff; }
.adm-major-chip.is-safety.is-selected { background: #b42318; border-color: #b42318; }
.adm-major-chip.is-group_warning.is-selected { background: #b45309; border-color: #b45309; }
.adm-major-chip.is-milestone.is-selected { background: #1f5fbf; border-color: #1f5fbf; }
.adm-major-switch { display: inline-flex; align-items: center; gap: 8px; border: 1px solid rgba(11, 37, 69, 0.18); background: #fff; border-radius: 999px; padding: 4px 12px 4px 5px; font-size: 12px; font-weight: 700; color: #3d4754; cursor: pointer; white-space: nowrap; justify-self: start; }
.adm-major-switch-track { width: 32px; height: 18px; border-radius: 999px; background: #cbd5e1; position: relative; display: inline-block; transition: background-color 0.15s ease; flex-shrink: 0; }
.adm-major-switch-track i { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25); transition: transform 0.15s ease; }
.adm-major-switch.is-on { border-color: #1f7a4d; color: #1f7a4d; background: #e3f3eb; }
.adm-major-switch.is-on .adm-major-switch-track { background: #1f7a4d; }
.adm-major-switch.is-on .adm-major-switch-track i { transform: translateX(14px); }
.adm-major-exp { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.adm-exp-btn { border: 1px solid rgba(11, 37, 69, 0.18); background: #fff; color: #3d4754; border-radius: 7px; padding: 5px 11px; font-size: 12px; font-weight: 650; cursor: pointer; white-space: nowrap; transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease; }
.adm-exp-btn:hover:not(:disabled) { border-color: rgba(31, 95, 191, 0.45); }
.adm-exp-btn.is-selected { background: #0b2545; border-color: #0b2545; color: #fff; box-shadow: 0 2px 6px rgba(11, 37, 69, 0.22); }
.adm-exp-btn.is-expired { border: 1.5px solid #d92d20; color: #b42318; background: #fff; }
.adm-exp-btn.is-expired.is-selected, .adm-exp-btn.is-expired[aria-pressed='true'] { background: #fdecea; border: 1.5px solid #d92d20; color: #b42318; font-weight: 750; box-shadow: inset 0 0 0 1px rgba(180, 35, 24, 0.14); }
.adm-major-date { display: inline-flex; align-items: center; gap: 6px; border: 1px solid rgba(11, 37, 69, 0.18); border-radius: 7px; padding: 3px 8px; background: #fff; font-size: 11.5px; color: #5a6570; font-weight: 650; }
.adm-major-date input { border: 0; background: transparent; font: inherit; color: var(--adm-navy); font-weight: 700; outline: none; padding: 2px 0; }
.adm-major-date.is-selected { background: #eef3f8; border-color: var(--adm-navy); color: var(--adm-navy); box-shadow: 0 0 0 1px rgba(11, 37, 69, 0.14); }
.adm-major-empty { padding: 22px 12px; text-align: center; color: #5a6570; font-size: 12.5px; background: #f7f9fb; border: 1px dashed var(--adm-line); border-radius: 10px; }
.adm-plan-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.adm-plan-tab { border: 1px solid rgba(11, 37, 69, 0.16); background: #fff; color: #3d4754; border-radius: 9px; padding: 8px 14px; font-size: 13px; font-weight: 650; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease; }
.adm-plan-tab:hover { border-color: rgba(31, 95, 191, 0.45); }
.adm-plan-tab.active { background: var(--adm-blue-solid); border-color: var(--adm-blue-solid); color: #fff; box-shadow: 0 2px 8px rgba(31, 95, 191, 0.22); }
.adm-plan-tab small { font-size: 11px; opacity: 0.78; font-weight: 600; }
.adm-plan-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.adm-plan-title { margin: 0; font-size: 16px; color: var(--adm-navy); font-weight: 750; }
.adm-plan-sub { margin: 4px 0 0; font-size: 12px; color: #5a6570; line-height: 1.55; }
.adm-plan-toolbar { display: grid; grid-template-columns: minmax(190px, 1.4fr) repeat(4, minmax(110px, 0.8fr)) auto; gap: 8px; align-items: end; padding: 12px; border: 1px solid var(--adm-line); border-radius: 10px; background: var(--adm-surface-low); margin-bottom: 10px; }
.adm-plan-toolbar .field { margin: 0; font-size: 11.5px; color: #5a6570; gap: 4px; min-width: 0; }
.adm-plan-toolbar input, .adm-plan-toolbar select { width: 100%; min-width: 0; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 7px; padding: 6px 8px; font-size: 12.5px; background: #fff; color: #1f2933; }
.adm-plan-toolbar-actions { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.adm-plan-addbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; }
.adm-plan-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin-bottom: 10px; }
.adm-plan-stat { border: 1px solid var(--adm-line); background: #fff; border-radius: 9px; padding: 8px 10px; min-width: 0; }
.adm-plan-stat span { display: block; font-size: 11px; color: #5a6570; margin-bottom: 2px; }
.adm-plan-stat strong { font-size: 13px; color: var(--adm-navy); font-weight: 750; line-height: 1.4; word-break: break-word; }
.adm-plan-errors { margin-bottom: 10px; padding: 9px 12px; border-radius: 8px; border: 1px solid rgba(180, 35, 24, 0.28); background: var(--adm-red-bg); color: var(--adm-red); font-size: 12px; line-height: 1.6; }
.adm-plan-errors ul { margin: 4px 0 0; padding-left: 18px; }
.adm-plan-table-wrap { overflow-x: auto; border: 1px solid var(--adm-line); border-radius: 10px; background: #fff; max-width: 100%; }
.adm-plan-table { width: 100%; min-width: 1040px; border-collapse: collapse; font-size: 12.5px; }
.adm-plan-table.is-wide { min-width: 1180px; }
.adm-plan-table th, .adm-plan-table td { border-bottom: 1px solid var(--adm-line); padding: 6px 7px; text-align: left; vertical-align: middle; white-space: nowrap; }
.adm-plan-table th { background: var(--adm-surface-low); color: #3d4754; font-size: 11.5px; font-weight: 700; }
.adm-plan-table tbody tr:hover td { background: #fafcff; }
.adm-plan-table tr.is-draft td { background: #fffbf1; }
.adm-plan-table tr.is-draft:hover td { background: #fff7e6; }
.adm-plan-sort { border: 0; background: transparent; padding: 0; font: inherit; color: inherit; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 3px; }
.adm-plan-sort:hover { color: var(--adm-blue); }
.adm-plan-sort-arrow { font-size: 11px; color: #8a94a0; }
.adm-plan-sort.is-active .adm-plan-sort-arrow { color: var(--adm-blue); }
.adm-plan-input { width: 100%; min-width: 0; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 6px; padding: 5px 6px; font-size: 12px; background: #fff; color: #1f2933; }
.adm-plan-input:focus { outline: 2px solid rgba(31, 95, 191, 0.22); border-color: var(--adm-blue); }
.adm-plan-input.num { width: 82px; text-align: right; font-family: var(--adm-mono); }
.adm-plan-input.year { width: 76px; text-align: center; font-family: var(--adm-mono); }
.adm-plan-input.text { min-width: 180px; width: 100%; }
.adm-plan-input.is-error { border-color: var(--adm-red); background: #fff7f6; box-shadow: 0 0 0 1px rgba(180, 35, 24, 0.25); }
.adm-plan-num-cell { min-width: 92px; }
.adm-plan-text-cell { min-width: 200px; }
.adm-plan-na { color: #8a94a0; text-align: center !important; }
.adm-plan-empty { padding: 22px 12px; text-align: center !important; color: #5a6570; font-size: 12.5px; white-space: normal !important; }
.adm-plan-schema-grid { display: grid; gap: 14px; }
.adm-plan-schema-block { min-width: 0; }
.adm-plan-schema-block h4 { margin: 0 0 6px; font-size: 13px; color: var(--adm-navy); }
.adm-plan-schema-wrap { overflow-x: auto; border: 1px solid var(--adm-line); border-radius: 9px; max-width: 100%; }
.adm-plan-schema-table { width: 100%; min-width: 820px; border-collapse: collapse; font-size: 12px; }
.adm-plan-schema-table th, .adm-plan-schema-table td { border-bottom: 1px solid var(--adm-line); padding: 6px 8px; text-align: left; vertical-align: top; }
.adm-plan-schema-table th { background: var(--adm-surface-low); color: #3d4754; font-weight: 700; white-space: nowrap; }
.adm-plan-schema-table td { white-space: normal; line-height: 1.5; color: #1f2933; }
.adm-plan-schema-table code, .adm-plan-schema-note code { font-family: var(--adm-mono); font-size: 11.5px; background: var(--adm-blue-soft); color: var(--adm-blue); border-radius: 4px; padding: 1px 5px; white-space: nowrap; }
.adm-plan-schema-note { margin: 0 0 10px; font-size: 12px; color: #5a6570; line-height: 1.6; }
.adm-plan-file-chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 999px; background: var(--adm-blue-soft); color: var(--adm-blue); font-size: 11.5px; font-weight: 700; max-width: 100%; }
.adm-plan-file-chip button { border: 0; background: transparent; color: inherit; cursor: pointer; font-weight: 800; padding: 0 2px; }
@media (max-width: 900px) {
  .adm-major-controls { grid-template-columns: 1fr; }
}
@media (max-width: 1180px) {
  .adm-meta-grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .adm-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .adm-workbench, .adm-row-65-35, .adm-row-60-40, .adm-review-drawer, .adm-master-detail { grid-template-columns: 1fr; }
  .adm-preview-col { position: static; }
  .adm-icon-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .adm-plan-toolbar { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .adm-plan-toolbar-actions { grid-column: 1 / -1; }
}
@media (max-width: 720px) {
  .adm-meta-grid-4, .adm-kpi-grid, .adm-grid-2, .adm-pv-gauges, .adm-pv-conds, .adm-donut-wrap, .adm-plan-toolbar { grid-template-columns: 1fr; }
}
`

function errText(e: unknown) {
  return e instanceof Error ? e.message : String(e)
}

function textOf(value: unknown) {
  return value == null ? '' : String(value)
}

function parseCsvList(value: string) {
  return value
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function parseLines(value: string) {
  return value
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function statusLabel(status: string) {
  return STATUS_LABELS[status] || status || '—'
}

function statusTagClass(status: string) {
  if (status === 'published' || status === 'approved') return 'adm-tag adm-tag-green'
  if (status === 'pending') return 'adm-tag adm-tag-amber'
  if (status === 'rejected') return 'adm-tag adm-tag-red'
  return 'adm-tag adm-tag-gray'
}

function actionLabel(action: string) {
  return ACTION_LABELS[action] || action
}

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function dateText(value: unknown) {
  const s = textOf(value)
  if (!s) return '—'
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return s
  return DATE_TIME_FORMATTER.format(d)
}

function formatDurationSec(seconds: number) {
  const safe = Math.max(0, Math.round(seconds || 0))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  if (m === 0) return `${s}秒`
  return `${m}分 ${String(s).padStart(2, '0')}秒`
}

function safeJson(value: unknown) {
  try {
    const text = JSON.stringify(value ?? {})
    return text ?? String(value)
  } catch {
    return String(value)
  }
}

function truncate(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function formatLines(value: unknown) {
  if (!Array.isArray(value)) return ''
  return value.map((x) => textOf(x)).join('\n')
}

function formatTerms(value: unknown) {
  if (!Array.isArray(value)) return ''
  return value
    .map((raw) => {
      if (raw && typeof raw === 'object') {
        const t = raw as { term?: unknown; def?: unknown }
        return `${textOf(t.term)}｜${textOf(t.def)}`
      }
      return textOf(raw)
    })
    .filter((line) => line.replace(/[｜|]/g, '').trim() !== '')
    .join('\n')
}

function parseTerms(value: string) {
  const out: Array<{ term: string; def: string }> = []
  for (const rawLine of value.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const full = line.indexOf('｜')
    const half = line.indexOf('|')
    const idx = full >= 0 ? full : half
    if (idx < 0) {
      out.push({ term: line, def: '' })
      continue
    }
    const term = line.slice(0, idx).trim()
    const def = line.slice(idx + 1).trim()
    if (term || def) out.push({ term, def })
  }
  return out
}

function computeMetricDelta(m: TopicMetricItem): string {
  if (m.chartType === 'compare') {
    const b = Number(m.beforeValue ?? 0)
    const a = Number(m.afterValue ?? 0)
    if (Number.isFinite(b) && b > 0 && Number.isFinite(a)) {
      const pct = Math.round(((a - b) / b) * 100)
      return `${pct > 0 ? '+' : ''}${pct}%`
    }
    return m.deltaText || '—'
  }
  if (m.chartType === 'ring') {
    const v = Number(m.value ?? 0)
    return m.deltaText?.trim() || (Number.isFinite(v) ? `-${v}%` : '—')
  }
  return m.deltaText?.trim() || '优等达标'
}

export function AdminPage({ user }: { user: SessionUser | null }) {
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('review')
  const [msg, setMsg] = useState('')

  useEffect(() => {
    if (!user) {
      setOverview(null)
      setError('')
      setMsg('')
      return
    }
    let cancelled = false
    setOverview(null)
    setError('')
    setMsg('')
    client
      .adminOverview()
      .then((r) => {
        if (!cancelled) setOverview(r)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [user])

  const refreshOverview = () => {
    client
      .adminOverview()
      .then(setOverview)
      .catch(() => undefined)
  }

  if (!user) {
    return (
      <section className="module workspace-module">
        <h2>管理后台</h2>
        <p>请先登录具备后台权限的示例身份。</p>
      </section>
    )
  }
  if (error) {
    return (
      <section className="module workspace-module">
        <h2>管理后台</h2>
        <p>{error}</p>
      </section>
    )
  }
  if (!overview) {
    return (
      <section className="module workspace-module">
        <p>正在读取后台…</p>
      </section>
    )
  }

  const sections = overview.sections
  const pending = overview.counts?.pending ?? 0
  const tabs: Array<[string, string]> = []
  if (sections.review) tabs.push(['review', pending > 0 ? `审核（${pending}）` : '审核'])
  if (sections.content) {
    tabs.push(['experience', '经验'], ['peers', '同行'], ['topics', '专题'], ['ccpm', '关键链介绍'])
  }
  if (sections.majorEvents ?? sections.review) tabs.push(['major', '重大事件'])
  if (sections.reports) tabs.push(['reports', '行业报告'])
  if (sections.catalog) {
    tabs.push(['units', '机组'], ['plans', '规划'], ['hualong', '华龙'], ['reactor', '堆型对标'], ['schedule', '进度计划对标'])
  }
  if (sections.methodology) tabs.push(['methodology', '三平三高三优'])
  if (sections.cost) tabs.push(['cost', '造价维护'])
  if (sections.grants) tabs.push(['grants', '造价授权'])
  tabs.push(['analytics', '访问统计'])
  tabs.push(['audit', '审计'])

  const allowedTab = tabs.some(([id]) => id === tab) ? tab : tabs[0]?.[0] || 'analytics'

  let body: React.ReactNode = null
  if (allowedTab === 'review' && sections.review) {
    body = <ReviewTab canManageContent={Boolean(sections.content)} setMsg={setMsg} onChanged={refreshOverview} />
  } else if (allowedTab === 'experience' && sections.content) {
    body = <PracticeTab setMsg={setMsg} onChanged={refreshOverview} />
  } else if (allowedTab === 'peers' && sections.content) {
    body = <NewsTab setMsg={setMsg} onChanged={refreshOverview} />
  } else if (allowedTab === 'topics' && sections.content) {
    body = <TopicsTab setMsg={setMsg} onChanged={refreshOverview} />
  } else if (allowedTab === 'ccpm' && sections.content) {
    body = <CriticalChainTab setMsg={setMsg} />
  } else if (allowedTab === 'major' && (sections.majorEvents ?? sections.review)) {
    body = <MajorEventsTab setMsg={setMsg} />
  } else if (allowedTab === 'reports' && sections.reports) {
    body = <ReportsTab setMsg={setMsg} />
  } else if (allowedTab === 'units' && sections.catalog) {
    body = <CatalogTab key="units" catalogKey="units" setMsg={setMsg} />
  } else if (allowedTab === 'plans' && sections.catalog) {
    body = <CatalogTab key="plans" catalogKey="plans" setMsg={setMsg} />
  } else if (allowedTab === 'hualong' && sections.catalog) {
    body = <CatalogTab key="hualong" catalogKey="hualong" setMsg={setMsg} />
  } else if (allowedTab === 'reactor' && sections.catalog) {
    body = <AdminReactorBenchmarkTab key="reactor-benchmark" setMsg={setMsg} />
  } else if (allowedTab === 'schedule' && sections.catalog) {
    body = <AdminScheduleBenchmarkTab key="schedule-benchmark" setMsg={setMsg} />
  } else if (allowedTab === 'methodology' && sections.methodology) {
    body = <AdminMethodologyTab key="methodology" setMsg={setMsg} />
  } else if (allowedTab === 'cost' && sections.cost) {
    body = <CatalogTab key="cost" catalogKey="cost" setMsg={setMsg} />
  } else if (allowedTab === 'grants' && sections.grants) {
    body = <GrantsTab setMsg={setMsg} />
  } else if (allowedTab === 'analytics') {
    body = <AnalyticsTab user={overview.user} setMsg={setMsg} />
  } else if (allowedTab === 'audit') {
    body = <AuditTab setMsg={setMsg} />
  }

  return (
    <section className="module workspace-module adm-root">
      <style>{ADMIN_STYLES}</style>
      <div className="module-head">
        <div>
          <h2>管理后台</h2>
          <p className="module-desc">
            登录、内容管理、造价权限分开。动态数据在此维护，不靠改页面代码。当前身份：{overview.user.displayName}
          </p>
        </div>
        <ExampleBanner text={overview.exampleBanner} />
      </div>

      <div className="adm-tabs-bar">
        <div className="adm-seg-tabs" role="tablist" aria-label="后台管理模块">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={allowedTab === id}
              className={allowedTab === id ? 'active' : ''}
              onClick={() => {
                setMsg('')
                setTab(id)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="adm-role-pill">目录维护 / 内容审核 / 造价授权 / 访问统计 严格按角色分治</span>
      </div>

      {msg && (
        <p className="hint admin-msg" role="status">
          {msg}
        </p>
      )}
      <div className="admin-body">{body}</div>
    </section>
  )
}

/* ---------------------------------- 审核 ---------------------------------- */

function reviewTypeOf(raw: Record<string, unknown>, fallback: 'practice' | 'news' | 'comment') {
  const t = String(raw.type ?? '')
  return t === 'practice' || t === 'news' || t === 'comment' ? t : fallback
}

type ReviewRow = {
  key: string
  type: 'practice' | 'news' | 'comment'
  id: string
  typeLabel: string
  title: string
  author: string
  categoryOrTarget: string
  meta: string
  status: string
  rejectReason: string
  updatedAt: string
  raw: Record<string, unknown>
}

function buildReviewRows(queue: ReviewResponse): ReviewRow[] {
  const rows: ReviewRow[] = []
  for (const raw of queue.practices) {
    const type = reviewTypeOf(raw, 'practice')
    rows.push({
      key: `${type}-${textOf(raw.id)}`,
      type,
      id: textOf(raw.id),
      typeLabel: raw.kind === 'experience' ? '经验反馈' : '良好实践',
      title: textOf(raw.title) || '（未命名）',
      author: textOf(raw.authorDisplay) || '—',
      categoryOrTarget: raw.kind === 'experience' ? '经验反馈' : '良好实践',
      meta: `作者：${textOf(raw.authorDisplay) || '—'}${raw.rejectReason ? ` · 原退回原因：${textOf(raw.rejectReason)}` : ''}`,
      status: textOf(raw.status),
      rejectReason: textOf(raw.rejectReason),
      updatedAt: textOf(raw.updatedAt || raw.createdAt),
      raw,
    })
  }
  for (const raw of queue.news) {
    const type = reviewTypeOf(raw, 'news')
    rows.push({
      key: `${type}-${textOf(raw.id)}`,
      type,
      id: textOf(raw.id),
      typeLabel: '同行动态',
      title: textOf(raw.title) || '（未命名）',
      author: textOf(raw.submitterDisplay) || '—',
      categoryOrTarget: textOf(raw.category) || '—',
      meta: `提交人：${textOf(raw.submitterDisplay) || '—'} · 分类：${textOf(raw.category) || '—'}`,
      status: textOf(raw.status),
      rejectReason: textOf(raw.rejectReason),
      updatedAt: textOf(raw.updatedAt || raw.createdAt),
      raw,
    })
  }
  for (const raw of queue.comments) {
    const type = reviewTypeOf(raw, 'comment')
    rows.push({
      key: `${type}-${textOf(raw.id)}`,
      type,
      id: textOf(raw.id),
      typeLabel: '评论',
      title: textOf(raw.body) || '（空评论）',
      author: textOf(raw.authorDisplay) || '—',
      categoryOrTarget: `${textOf(raw.targetType)}/${textOf(raw.targetId)}`,
      meta: `作者：${textOf(raw.authorDisplay) || '—'} · 目标：${textOf(raw.targetType)}/${textOf(raw.targetId)}`,
      status: textOf(raw.status),
      rejectReason: textOf(raw.rejectReason),
      updatedAt: textOf(raw.createdAt || raw.updatedAt),
      raw,
    })
  }
  return rows
}

function WorkflowStepper({ status }: { status: string }) {
  const isRejected = status === 'rejected'
  const isPending = status === 'pending'
  const isApproved = status === 'approved'
  const isPublished = status === 'published'
  const steps = [
    { label: '草稿', cls: 'done', mark: '✓' },
    {
      label: isRejected ? '已退回' : '待审核',
      cls: isRejected ? 'rejected' : isPending ? 'current' : isApproved || isPublished ? 'done' : '',
      mark: isRejected ? '!' : isPending ? '●' : isApproved || isPublished ? '✓' : '○',
    },
    {
      label: '已通过',
      cls: isApproved ? 'current' : isPublished ? 'done' : '',
      mark: isApproved ? '●' : isPublished ? '✓' : '○',
    },
    {
      label: '已发布',
      cls: isPublished ? 'done' : '',
      mark: isPublished ? '✓' : '○',
    },
  ]
  return (
    <div className="adm-stepper" aria-label="当前流转步骤条">
      {steps.map((s) => (
        <div key={s.label} className={`adm-step ${s.cls}`}>
          {s.label} {s.mark}
        </div>
      ))}
    </div>
  )
}

function ReviewTab({
  canManageContent,
  setMsg,
  onChanged,
}: {
  canManageContent: boolean
  setMsg: SetMsg
  onChanged: () => void
}) {
  const [queue, setQueue] = useState<ReviewResponse | null>(null)
  const [busyKey, setBusyKey] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [rejectTarget, setRejectTarget] = useState<ReviewRow | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [rejectErr, setRejectErr] = useState('')

  // 审校预览详情（当具备 content:manage 时支持微调保存）
  const [practiceDetail, setPracticeDetail] = useState<AdminPracticeDetail | null>(null)
  const [newsDetail, setNewsDetail] = useState<AdminNewsDetail | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editProblem, setEditProblem] = useState('')
  const [editApproach, setEditApproach] = useState('')
  const [editConditions, setEditConditions] = useState('')
  const [editEffect, setEditEffect] = useState('')
  const [editSummary, setEditSummary] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  const load = () => {
    client
      .reviewQueue()
      .then(setQueue)
      .catch((e: Error) => setMsg(e.message))
  }

  useEffect(() => {
    let cancelled = false
    client
      .reviewQueue()
      .then((r) => {
        if (!cancelled) setQueue(r)
      })
      .catch((e: Error) => {
        if (!cancelled) setMsg(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [setMsg])

  const rows = queue ? buildReviewRows(queue) : []
  const selectedRow = rows.find((r) => r.key === selectedKey) || rows[0] || null

  useEffect(() => {
    if (!selectedRow) {
      setPracticeDetail(null)
      setNewsDetail(null)
      return
    }
    let cancelled = false
    setPracticeDetail(null)
    setNewsDetail(null)
    if (canManageContent && selectedRow.type === 'practice') {
      client
        .adminPractice(selectedRow.id)
        .then((r) => {
          if (cancelled) return
          setPracticeDetail(r.item)
          setEditTitle(textOf(r.item.title))
          setEditProblem(textOf(r.item.problem))
          setEditApproach(textOf(r.item.approach))
          setEditConditions(textOf(r.item.conditions))
          setEditEffect(textOf(r.item.effect))
        })
        .catch(() => undefined)
    } else if (canManageContent && selectedRow.type === 'news') {
      client
        .adminNewsItem(selectedRow.id)
        .then((r) => {
          if (cancelled) return
          setNewsDetail(r.item)
          setEditTitle(textOf(r.item.title))
          setEditSummary(textOf(r.item.summary))
        })
        .catch(() => undefined)
    }
    return () => {
      cancelled = true
    }
  }, [selectedRow?.key, canManageContent])

  const run = (row: ReviewRow, action: TransitionAction, reason?: string) => {
    if (busyKey) return
    setBusyKey(row.key)
    setMsg('')
    client
      .transition(row.type, row.id, action, reason)
      .then(() => {
        setMsg(`已${actionLabel(action)}：${row.title}`)
        if (rejectTarget?.key === row.key) {
          setRejectTarget(null)
          setRejectReason('')
          setRejectErr('')
        }
        load()
        onChanged()
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setBusyKey(''))
  }

  const confirmReject = () => {
    if (!rejectTarget) return
    const reason = rejectReason.trim()
    if (!reason) {
      setRejectErr('请填写退回原因（必填）后确认退回。')
      return
    }
    setRejectErr('')
    run(rejectTarget, 'reject', reason)
  }

  const saveQuickEdit = () => {
    if (!selectedRow || savingEdit) return
    setSavingEdit(true)
    setMsg('')
    if (selectedRow.type === 'practice' && practiceDetail) {
      client
        .adminSavePractice(practiceDetail.id, {
          title: editTitle.trim() || practiceDetail.title,
          kind: practiceDetail.kind === 'experience' ? 'experience' : 'good_practice',
          stageTags: practiceDetail.stageTags || [],
          problem: editProblem,
          approach: editApproach,
          conditions: editConditions,
          effect: editEffect,
          sourceType: practiceDetail.sourceType || '',
        })
        .then(() => {
          setMsg(`已保存审校微调：${editTitle.trim() || practiceDetail.title}`)
          load()
        })
        .catch((e: Error) => setMsg(e.message))
        .finally(() => setSavingEdit(false))
    } else if (selectedRow.type === 'news' && newsDetail) {
      client
        .adminSaveNews(newsDetail.id, {
          category: newsDetail.category,
          title: editTitle.trim() || newsDetail.title,
          summary: editSummary,
          sourceLabel: newsDetail.sourceLabel,
          sourceUrl: newsDetail.sourceUrl,
        })
        .then(() => {
          setMsg(`已保存审校微调：${editTitle.trim() || newsDetail.title}`)
          load()
        })
        .catch((e: Error) => setMsg(e.message))
        .finally(() => setSavingEdit(false))
    } else {
      setSavingEdit(false)
    }
  }

  if (!queue) {
    return (
      <div className="adm-panel">
        <p className="hint">正在读取审核队列…</p>
      </div>
    )
  }

  const pendingCount = rows.filter((r) => r.status === 'pending').length
  const approvedCount = rows.filter((r) => r.status === 'approved').length

  return (
    <>
      <div className="adm-panel">
        <div className="adm-panel-head">
          <div className="adm-head-left">
            <h3>待审核与待发布</h3>
            <span className="adm-tag adm-tag-amber">待审核 {pendingCount}</span>
            <span className="adm-tag adm-tag-green">已通过待发布 {approvedCount}</span>
          </div>
          <button type="button" className="btn btn-outline" onClick={load}>
            刷新队列
          </button>
        </div>

        <p className="hint" style={{ marginTop: 0 }}>
          流转规则：待审核条目点击「通过」后变为已通过待发布；已通过条目点击「发布」后公开；「退回」必须填写原因并自动写入审计日志。评论须发布后才公开展示。
        </p>

        {rows.length === 0 ? (
          <p className="hint">当前没有待审核或待发布的条目。</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="data admin-table">
              <thead>
                <tr>
                  <th>实体类型</th>
                  <th>标题 / 内容摘要</th>
                  <th>提交人 / 说明</th>
                  <th>当前状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isSel = selectedRow?.key === row.key
                  return (
                    <tr
                      key={row.key}
                      className={isSel ? 'adm-tr-selected' : ''}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedKey(row.key)}
                    >
                      <td>
                        <span className="adm-tag adm-tag-blue">{row.typeLabel}</span>
                      </td>
                      <td className="admin-wrap-cell" style={{ fontWeight: 650, color: '#0b2545' }}>
                        {row.title}
                      </td>
                      <td className="admin-wrap-cell">{row.meta}</td>
                      <td>
                        <span className={statusTagClass(row.status)}>{statusLabel(row.status)}</span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="admin-actions" style={{ margin: 0, flexWrap: 'nowrap' }}>
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => setSelectedKey(row.key)}
                          >
                            审校预览
                          </button>
                          {row.status === 'pending' && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={Boolean(busyKey)}
                              onClick={() => run(row, 'approve')}
                            >
                              通过
                            </button>
                          )}
                          {row.status === 'approved' && (
                            <button
                              type="button"
                              className="btn adm-btn-green"
                              disabled={Boolean(busyKey)}
                              onClick={() => run(row, 'publish')}
                            >
                              发布
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn adm-btn-danger-outline"
                            disabled={Boolean(busyKey)}
                            onClick={() => {
                              setSelectedKey(row.key)
                              setRejectTarget(row)
                              setRejectReason('')
                              setRejectErr('')
                            }}
                          >
                            退回
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {rejectTarget && (
          <div className="adm-reject-bar" role="region" aria-label="退回原因录入栏">
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 12 }}>
              <strong style={{ color: '#b42318' }}>
                退回原因录入栏 · 当前目标：[{rejectTarget.typeLabel}] {rejectTarget.title}
              </strong>
              <span className="hint" style={{ margin: 0 }}>
                审计留痕：退回将自动记录审核人、时间戳与退回理由
              </span>
            </div>
            <div className="adm-reject-row">
              <input
                type="text"
                className="adm-reject-input"
                value={rejectReason}
                onChange={(e) => {
                  setRejectReason(e.target.value)
                  if (rejectErr) setRejectErr('')
                }}
                placeholder="请输入退回原因（必填，例如：请补充验收标准或明确适用边界）"
                aria-label="退回原因"
              />
              <button
                type="button"
                className="btn adm-btn-danger"
                disabled={Boolean(busyKey)}
                onClick={confirmReject}
              >
                确认退回
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setRejectTarget(null)
                  setRejectReason('')
                  setRejectErr('')
                }}
              >
                取消
              </button>
            </div>
            {rejectErr && (
              <div style={{ fontSize: 12, fontWeight: 700, color: '#b42318' }}>{rejectErr}</div>
            )}
          </div>
        )}
      </div>

      {selectedRow && (
        <div className="adm-review-drawer" aria-label="当前选中待审条目审校抽屉">
          <div className="adm-panel" style={{ marginBottom: 0 }}>
            <div className="adm-panel-head">
              <h3>当前选中待审条目 · 审校预览与微调</h3>
              <span className="adm-tag adm-tag-blue">{selectedRow.typeLabel}</span>
            </div>

            {selectedRow.type === 'practice' && practiceDetail ? (
              <>
                <label className="field">
                  条目标题
                  <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                </label>
                <div className="adm-grid-2">
                  <label className="field">
                    问题背景
                    <textarea rows={3} value={editProblem} onChange={(e) => setEditProblem(e.target.value)} />
                  </label>
                  <label className="field">
                    现场做法
                    <textarea rows={3} value={editApproach} onChange={(e) => setEditApproach(e.target.value)} />
                  </label>
                  <label className="field">
                    适用条件
                    <textarea rows={2} value={editConditions} onChange={(e) => setEditConditions(e.target.value)} />
                  </label>
                  <label className="field">
                    实施效果
                    <textarea rows={2} value={editEffect} onChange={(e) => setEditEffect(e.target.value)} />
                  </label>
                </div>
                <div className="adm-batch-bar">
                  <span className="hint" style={{ margin: 0, color: '#1f7a4d', fontWeight: 600 }}>
                    支持审核员在通过前微调错别字或格式并保存
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={savingEdit}
                    onClick={saveQuickEdit}
                  >
                    {savingEdit ? '保存中…' : '保存审校微调'}
                  </button>
                </div>
              </>
            ) : selectedRow.type === 'news' && newsDetail ? (
              <>
                <label className="field">
                  动态标题
                  <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                </label>
                <label className="field">
                  摘要内容
                  <textarea rows={4} value={editSummary} onChange={(e) => setEditSummary(e.target.value)} />
                </label>
                <p className="hint">
                  来源说明：{newsDetail.sourceLabel || '待接入'}
                  {newsDetail.sourceUrl ? ` · 链接：${newsDetail.sourceUrl}` : ' · 无外链'}
                </p>
                <div className="adm-batch-bar">
                  <span className="hint" style={{ margin: 0, color: '#1f7a4d', fontWeight: 600 }}>
                    支持审核员在通过前微调标题与摘要并保存
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={savingEdit}
                    onClick={saveQuickEdit}
                  >
                    {savingEdit ? '保存中…' : '保存审校微调'}
                  </button>
                </div>
              </>
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ fontWeight: 700, fontSize: 15, color: '#0b2545' }}>{selectedRow.title}</div>
                <p className="hint" style={{ margin: 0 }}>
                  {selectedRow.meta}
                </p>
                {selectedRow.type === 'comment' && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      background: '#f7f9fb',
                      border: '1px solid rgba(11,37,69,0.1)',
                      fontSize: 13,
                    }}
                  >
                    评论正文：{textOf(selectedRow.raw.body)}
                  </div>
                )}
              </div>
            )}
          </div>

          <aside className="adm-panel" style={{ marginBottom: 0 }}>
            <div className="adm-panel-head">
              <h3>提交元信息与流转步骤</h3>
            </div>
            <dl className="adm-meta-dl">
              <div className="adm-meta-row">
                <dt>条目编号</dt>
                <dd className="adm-mono">{selectedRow.id}</dd>
              </div>
              <div className="adm-meta-row">
                <dt>实体类型</dt>
                <dd>{selectedRow.typeLabel}</dd>
              </div>
              <div className="adm-meta-row">
                <dt>提交人 / 作者</dt>
                <dd>{selectedRow.author}</dd>
              </div>
              <div className="adm-meta-row">
                <dt>分类 / 关联</dt>
                <dd>{selectedRow.categoryOrTarget}</dd>
              </div>
              <div className="adm-meta-row">
                <dt>最近更新</dt>
                <dd className="adm-mono">{dateText(selectedRow.updatedAt)}</dd>
              </div>
            </dl>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#0b2545', marginBottom: 4 }}>当前流转步骤条</div>
            <WorkflowStepper status={selectedRow.status} />
            <div
              style={{
                background: '#f7f9fb',
                border: '1px solid rgba(11,37,69,0.1)',
                borderRadius: 8,
                padding: '10px 12px',
                fontSize: 12,
                color: '#3d4754',
              }}
            >
              <strong style={{ display: 'block', color: '#0b2545', marginBottom: 4 }}>退回与审校留痕</strong>
              {selectedRow.rejectReason
                ? `历史退回原因：${selectedRow.rejectReason}`
                : `${dateText(selectedRow.updatedAt)} · ${selectedRow.author} 提交至审核队列（暂无退回记录）`}
            </div>
          </aside>
        </div>
      )}
    </>
  )
}

/* ------------------------------ 状态操作按钮（内联退回栏，无 window.prompt） ------------------------------ */

function StatusActions({
  status,
  onAction,
  busy,
}: {
  status: string
  onAction: (action: TransitionAction, reason?: string) => void
  setMsg?: SetMsg
  busy?: boolean
}) {
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')

  const buttons: Array<{ action: TransitionAction; label: string; kind: 'primary' | 'green' | 'danger' | 'outline' }> = []
  if (status === 'draft' || status === 'rejected' || status === 'withdrawn') {
    buttons.push({ action: 'submit', label: '提交审核', kind: 'primary' })
  }
  if (status === 'pending') buttons.push({ action: 'approve', label: '通过', kind: 'primary' })
  if (status === 'approved') buttons.push({ action: 'publish', label: '发布', kind: 'green' })
  if (status === 'published') buttons.push({ action: 'withdraw', label: '撤回', kind: 'outline' })
  if (status === 'pending' || status === 'approved') buttons.push({ action: 'reject', label: '退回', kind: 'danger' })
  if (buttons.length === 0) return null

  const submitReject = () => {
    const trimmed = reason.trim()
    if (!trimmed) {
      setErr('退回原因必填，请输入后确认。')
      return
    }
    setErr('')
    setRejectOpen(false)
    setReason('')
    onAction('reject', trimmed)
  }

  return (
    <div>
      <div className="admin-actions">
        {buttons.map((b) => (
          <button
            key={b.action}
            type="button"
            className={
              b.kind === 'primary'
                ? 'btn btn-primary'
                : b.kind === 'green'
                  ? 'btn adm-btn-green'
                  : b.kind === 'danger'
                    ? 'btn adm-btn-danger-outline'
                    : 'btn btn-outline'
            }
            disabled={Boolean(busy)}
            onClick={() => {
              if (busy) return
              if (b.action === 'reject') {
                setRejectOpen(true)
                setErr('')
                return
              }
              onAction(b.action)
            }}
          >
            {b.label}
          </button>
        ))}
      </div>
      {rejectOpen && (
        <div className="adm-reject-bar">
          <strong style={{ color: '#b42318', fontSize: 12 }}>请填写退回原因（必填）</strong>
          <div className="adm-reject-row">
            <input
              type="text"
              className="adm-reject-input"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
                if (err) setErr('')
              }}
              placeholder="输入退回原因后点击确认退回"
            />
            <button type="button" className="btn adm-btn-danger" disabled={Boolean(busy)} onClick={submitReject}>
              确认退回
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setRejectOpen(false)
                setReason('')
                setErr('')
              }}
            >
              取消
            </button>
          </div>
          {err && <div style={{ color: '#b42318', fontSize: 12, fontWeight: 700 }}>{err}</div>}
        </div>
      )}
    </div>
  )
}

/* ------------------------------ 经验反馈维护 ------------------------------ */

function PracticeTab({ setMsg, onChanged }: { setMsg: SetMsg; onChanged: () => void }) {
  const [list, setList] = useState<AdminPracticeListItem[]>([])
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [detail, setDetail] = useState<AdminPracticeDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<'experience' | 'good_practice'>('good_practice')
  const [stageTags, setStageTags] = useState('')
  const [problem, setProblem] = useState('')
  const [approach, setApproach] = useState('')
  const [conditions, setConditions] = useState('')
  const [effect, setEffect] = useState('')
  const [sourceType, setSourceType] = useState('')
  const [busy, setBusy] = useState(false)
  const reqRef = useRef(0)

  const fillForm = (item: AdminPracticeDetail) => {
    setTitle(textOf(item.title))
    setKind(item.kind === 'experience' ? 'experience' : 'good_practice')
    setStageTags(Array.isArray(item.stageTags) ? item.stageTags.map((s) => textOf(s)).join(', ') : '')
    setProblem(textOf(item.problem))
    setApproach(textOf(item.approach))
    setConditions(textOf(item.conditions))
    setEffect(textOf(item.effect))
    setSourceType(textOf(item.sourceType))
  }

  const openItem = (id: string) => {
    setSelectedId(id)
    setDetailLoading(true)
    const seq = ++reqRef.current
    client
      .adminPractice(id)
      .then((r) => {
        if (reqRef.current !== seq) return
        setDetail(r.item)
        fillForm(r.item)
      })
      .catch((e: Error) => {
        if (reqRef.current !== seq) return
        setDetail(null)
        setMsg(e.message)
      })
      .finally(() => {
        if (reqRef.current === seq) setDetailLoading(false)
      })
  }

  const loadList = () => {
    client
      .adminPractices()
      .then((r) => setList(r.items))
      .catch((e: Error) => setMsg(e.message))
  }

  const reloadAll = (id: string) =>
    Promise.all([client.adminPractices(), client.adminPractice(id)]).then(([listRes, detailRes]) => {
      setList(listRes.items)
      setDetail(detailRes.item)
      fillForm(detailRes.item)
    })

  useEffect(() => {
    let cancelled = false
    client
      .adminPractices()
      .then((r) => {
        if (cancelled) return
        setList(r.items)
        if (r.items[0]) openItem(r.items[0].id)
      })
      .catch((e: Error) => {
        if (!cancelled) setMsg(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const save = () => {
    if (!selectedId) return
    setMsg('')
    client
      .adminSavePractice(selectedId, {
        title: title.trim(),
        kind,
        stageTags: parseCsvList(stageTags),
        problem,
        approach,
        conditions,
        effect,
        sourceType: sourceType.trim(),
      })
      .then(() => {
        setMsg('经验条目已保存')
        return reloadAll(selectedId)
      })
      .catch((e: Error) => setMsg(e.message))
  }

  const runTransition = (action: TransitionAction, reason?: string) => {
    if (!selectedId || busy) return
    const id = selectedId
    setBusy(true)
    setMsg('')
    client
      .transition('practice', id, action, reason)
      .then((res) => {
        const nextStatus = res && typeof res === 'object' ? textOf((res as { status?: unknown }).status) : ''
        setMsg(`已${actionLabel(action)}${nextStatus ? `（当前状态：${statusLabel(nextStatus)}）` : ''}`)
        setDetail((prev) =>
          prev && prev.id === id
            ? {
                ...prev,
                status: nextStatus || prev.status,
                rejectReason: action === 'reject' ? (reason ?? prev.rejectReason) : null,
              }
            : prev,
        )
        onChanged()
        return client
          .adminPractices()
          .then((listRes) => {
            setList(listRes.items)
            const found = listRes.items.find((item) => item.id === id)
            if (!found) return
            setDetail((prev) =>
              prev && prev.id === id
                ? {
                    ...prev,
                    status: textOf(found.status) || prev.status,
                    updatedAt: found.updatedAt,
                  }
                : prev,
            )
          })
          .catch((e: Error) => setMsg(e.message))
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setBusy(false))
  }

  const filtered = list.filter((it) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return `${it.title} ${it.authorDisplay || ''} ${it.status}`.toLowerCase().includes(q)
  })

  return (
    <div className="adm-master-detail">
      <div className="adm-sidebar">
        <div className="adm-panel-head" style={{ marginBottom: 4 }}>
          <h3>经验反馈 / 良好实践</h3>
          <button type="button" className="btn btn-outline" onClick={loadList}>
            刷新
          </button>
        </div>
        <input
          type="search"
          className="adm-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="检索标题、作者或状态…"
        />
        <div className="adm-scroll-list">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`adm-item-card ${item.id === selectedId ? 'active' : ''}`}
              onClick={() => openItem(item.id)}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13, color: '#0b2545' }}>{textOf(item.title) || '（未命名）'}</div>
                <div style={{ fontSize: 11, color: '#5a6570', marginTop: 2 }}>
                  {item.kind === 'experience' ? '经验反馈' : '良好实践'} · {dateText(item.updatedAt)}
                </div>
              </div>
              <span className={statusTagClass(item.status)}>{statusLabel(item.status)}</span>
            </button>
          ))}
          {filtered.length === 0 && <p className="hint">暂无匹配条目。</p>}
        </div>
      </div>

      <div className="adm-detail-box">
        {!selectedId && <p className="hint">请选择左侧条目。</p>}
        {selectedId && detailLoading && <p className="hint">正在读取详情…</p>}
        {selectedId && !detailLoading && !detail && <p className="hint">未读取到该条目。</p>}
        {selectedId && !detailLoading && detail && (
          <>
            <div className="adm-detail-head">
              <h3 style={{ margin: 0, color: '#0b2545' }}>{textOf(detail.title) || '未命名条目'}</h3>
              <span className={statusTagClass(textOf(detail.status))}>{statusLabel(textOf(detail.status))}</span>
            </div>
            <p className="hint" style={{ marginTop: 0 }}>
              作者：{textOf(detail.authorDisplay) || '—'} · 更新：{dateText(detail.updatedAt)} · 点赞{' '}
              {textOf(detail.likeCount ?? 0)} · 评论 {textOf(detail.commentCount ?? 0)}
              {detail.relatedTopicId ? ` · 相关专题：${detail.relatedTopicId}` : ''}
            </p>
            {detail.rejectReason && <p className="admin-warn">退回原因：{detail.rejectReason}</p>}
            <StatusActions status={textOf(detail.status)} onAction={runTransition} busy={busy} />
            <div className="adm-grid-2" style={{ marginTop: 10 }}>
              <label className="field">
                标题
                <input value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <label className="field">
                类型
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value === 'experience' ? 'experience' : 'good_practice')}
                >
                  <option value="experience">经验反馈</option>
                  <option value="good_practice">良好实践</option>
                </select>
              </label>
              <label className="field">
                阶段标签（逗号分隔）
                <input value={stageTags} onChange={(e) => setStageTags(e.target.value)} placeholder="例如：土建, 安装" />
              </label>
              <label className="field">
                来源类型
                <input value={sourceType} onChange={(e) => setSourceType(e.target.value)} />
              </label>
              <label className="field admin-field-full">
                问题
                <textarea rows={3} value={problem} onChange={(e) => setProblem(e.target.value)} />
              </label>
              <label className="field admin-field-full">
                做法
                <textarea rows={3} value={approach} onChange={(e) => setApproach(e.target.value)} />
              </label>
              <label className="field admin-field-full">
                适用条件
                <textarea rows={2} value={conditions} onChange={(e) => setConditions(e.target.value)} />
              </label>
              <label className="field admin-field-full">
                效果
                <textarea rows={2} value={effect} onChange={(e) => setEffect(e.target.value)} />
              </label>
            </div>
            <div className="adm-batch-bar">
              <span className="hint" style={{ margin: 0 }}>
                保存只更新内容字段，不改变状态。
              </span>
              <button type="button" className="btn btn-primary" onClick={save}>
                保存修改
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* ------------------------------- 同行动态维护 ------------------------------- */

function NewsTab({ setMsg, onChanged }: { setMsg: SetMsg; onChanged: () => void }) {
  const [list, setList] = useState<AdminNewsListItem[]>([])
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [detail, setDetail] = useState<AdminNewsDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [category, setCategory] = useState('里程碑')
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [sourceLabel, setSourceLabel] = useState('')
  const [sourceUrl, setSourceUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const reqRef = useRef(0)

  const fillForm = (item: AdminNewsDetail) => {
    setCategory(textOf(item.category) || '里程碑')
    setTitle(textOf(item.title))
    setSummary(textOf(item.summary))
    setSourceLabel(textOf(item.sourceLabel))
    setSourceUrl(textOf(item.sourceUrl))
  }

  const openItem = (id: string) => {
    setSelectedId(id)
    setDetailLoading(true)
    const seq = ++reqRef.current
    client
      .adminNewsItem(id)
      .then((r) => {
        if (reqRef.current !== seq) return
        setDetail(r.item)
        fillForm(r.item)
      })
      .catch((e: Error) => {
        if (reqRef.current !== seq) return
        setDetail(null)
        setMsg(e.message)
      })
      .finally(() => {
        if (reqRef.current === seq) setDetailLoading(false)
      })
  }

  const loadList = () => {
    client
      .adminNews()
      .then((r) => setList(r.items))
      .catch((e: Error) => setMsg(e.message))
  }

  const reloadAll = (id: string) =>
    Promise.all([client.adminNews(), client.adminNewsItem(id)]).then(([listRes, detailRes]) => {
      setList(listRes.items)
      setDetail(detailRes.item)
      fillForm(detailRes.item)
    })

  useEffect(() => {
    let cancelled = false
    client
      .adminNews()
      .then((r) => {
        if (cancelled) return
        setList(r.items)
        if (r.items[0]) openItem(r.items[0].id)
      })
      .catch((e: Error) => {
        if (!cancelled) setMsg(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const save = () => {
    if (!selectedId) return
    setMsg('')
    const url = sourceUrl.trim()
    client
      .adminSaveNews(selectedId, {
        category,
        title: title.trim(),
        summary,
        sourceLabel: sourceLabel.trim(),
        sourceUrl: url ? url : null,
      })
      .then(() => {
        setMsg('同行动态已保存')
        return reloadAll(selectedId)
      })
      .catch((e: Error) => setMsg(e.message))
  }

  const runTransition = (action: TransitionAction, reason?: string) => {
    if (!selectedId || busy) return
    const id = selectedId
    setBusy(true)
    setMsg('')
    client
      .transition('news', id, action, reason)
      .then((res) => {
        const nextStatus = res && typeof res === 'object' ? textOf((res as { status?: unknown }).status) : ''
        setMsg(`已${actionLabel(action)}${nextStatus ? `（当前状态：${statusLabel(nextStatus)}）` : ''}`)
        setDetail((prev) =>
          prev && prev.id === id
            ? {
                ...prev,
                status: nextStatus || prev.status,
                rejectReason: action === 'reject' ? (reason ?? prev.rejectReason) : null,
              }
            : prev,
        )
        onChanged()
        return client
          .adminNews()
          .then((listRes) => {
            setList(listRes.items)
            const found = listRes.items.find((item) => item.id === id)
            if (!found) return
            setDetail((prev) =>
              prev && prev.id === id
                ? {
                    ...prev,
                    status: textOf(found.status) || prev.status,
                    updatedAt: found.updatedAt,
                  }
                : prev,
            )
          })
          .catch((e: Error) => setMsg(e.message))
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setBusy(false))
  }

  const categoryOptions =
    category && !NEWS_CATEGORIES.includes(category) ? [category, ...NEWS_CATEGORIES] : NEWS_CATEGORIES

  const filtered = list.filter((it) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return `${it.title} ${it.category} ${it.status}`.toLowerCase().includes(q)
  })

  return (
    <div className="adm-master-detail">
      <div className="adm-sidebar">
        <div className="adm-panel-head" style={{ marginBottom: 4 }}>
          <h3>同行动态</h3>
          <button type="button" className="btn btn-outline" onClick={loadList}>
            刷新
          </button>
        </div>
        <input
          type="search"
          className="adm-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="检索标题、分类或状态…"
        />
        <div className="adm-scroll-list">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`adm-item-card ${item.id === selectedId ? 'active' : ''}`}
              onClick={() => openItem(item.id)}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13, color: '#0b2545' }}>{textOf(item.title) || '（未命名）'}</div>
                <div style={{ fontSize: 11, color: '#5a6570', marginTop: 2 }}>
                  {textOf(item.category) || '未分类'} · {dateText(item.updatedAt)}
                </div>
              </div>
              <span className={statusTagClass(item.status)}>{statusLabel(item.status)}</span>
            </button>
          ))}
          {filtered.length === 0 && <p className="hint">暂无匹配条目。</p>}
        </div>
      </div>

      <div className="adm-detail-box">
        {!selectedId && <p className="hint">请选择左侧条目。</p>}
        {selectedId && detailLoading && <p className="hint">正在读取详情…</p>}
        {selectedId && !detailLoading && !detail && <p className="hint">未读取到该条目。</p>}
        {selectedId && !detailLoading && detail && (
          <>
            <div className="adm-detail-head">
              <h3 style={{ margin: 0, color: '#0b2545' }}>{textOf(detail.title) || '未命名条目'}</h3>
              <span className={statusTagClass(textOf(detail.status))}>{statusLabel(textOf(detail.status))}</span>
            </div>
            <p className="hint" style={{ marginTop: 0 }}>
              提交人：{textOf(detail.submitterDisplay) || '—'} · 更新：{dateText(detail.updatedAt)} · 点赞{' '}
              {textOf(detail.likeCount ?? 0)} · 评论 {textOf(detail.commentCount ?? 0)}
            </p>
            {detail.rejectReason && <p className="admin-warn">退回原因：{detail.rejectReason}</p>}
            <StatusActions status={textOf(detail.status)} onAction={runTransition} busy={busy} />
            <div className="adm-grid-2" style={{ marginTop: 10 }}>
              <label className="field">
                分类
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {categoryOptions.map((c) => (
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
              <label className="field admin-field-full">
                摘要
                <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
              </label>
              <label className="field">
                来源说明
                <input value={sourceLabel} onChange={(e) => setSourceLabel(e.target.value)} />
              </label>
              <label className="field">
                来源链接（可留空）
                <input
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="留空表示无外链，前台标注待接入"
                />
              </label>
            </div>
            <div className="adm-batch-bar">
              <span className="hint" style={{ margin: 0 }}>
                保存只更新内容字段，不改变状态；来源链接留空保存为无外链。
              </span>
              <button type="button" className="btn btn-primary" onClick={save}>
                保存修改
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* --------------------- 零代码专题可视化填报工作台 (60:40 WYSIWYG) --------------------- */

function HeroIconThumb({ iconId }: { iconId: string }) {
  if (iconId === 'auto-weld') {
    return (
      <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <rect x="3" y="12" width="12" height="12" rx="2" stroke="#1f5fbf" strokeWidth="1.8" fill="#eef3f8" />
        <rect x="21" y="12" width="12" height="12" rx="2" stroke="#1f5fbf" strokeWidth="1.8" fill="#eef3f8" />
        <path d="M15 12l2.2 6h1.6L21 12" stroke="#0b2545" strokeWidth="1.6" fill="#fff6df" />
        <path d="M18 4v10" stroke="#1f7a4d" strokeWidth="2" strokeLinecap="round" />
        <circle cx="18" cy="18" r="2.2" fill="#b42318" />
      </svg>
    )
  }
  if (iconId === 'open-top') {
    return (
      <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <path d="M6 30h24M10 30V14h16v16" stroke="#0b2545" strokeWidth="1.8" />
        <path d="M18 4v8m-4 2h8l-4-4-4 4z" stroke="#1f5fbf" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="13" y="18" width="10" height="7" rx="1" fill="#eef3f8" stroke="#1f5fbf" strokeWidth="1.5" />
      </svg>
    )
  }
  if (iconId === 'modular') {
    return (
      <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <rect x="6" y="18" width="11" height="11" rx="1.5" stroke="#0b2545" strokeWidth="1.7" fill="#f7f9fb" />
        <rect x="19" y="18" width="11" height="11" rx="1.5" stroke="#0b2545" strokeWidth="1.7" fill="#f7f9fb" />
        <rect x="12.5" y="6" width="11" height="10" rx="1.5" stroke="#1f5fbf" strokeWidth="1.8" fill="#eef3f8" />
      </svg>
    )
  }
  if (iconId === 'civil') {
    return (
      <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <path d="M8 30V14c0-5.5 4.5-9 10-9s10 3.5 10 9v16" stroke="#0b2545" strokeWidth="1.8" fill="#f7f9fb" />
        <path d="M4 30h28" stroke="#0b2545" strokeWidth="2" strokeLinecap="round" />
        <path d="M13 30v-9h10v9" stroke="#1f5fbf" strokeWidth="1.6" />
      </svg>
    )
  }
  if (iconId === 'coastal') {
    return (
      <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true">
        <path d="M5 14h16v12H5" stroke="#0b2545" strokeWidth="1.8" fill="#eef3f8" />
        <path d="M21 17h10v6H21" stroke="#1f5fbf" strokeWidth="1.8" />
        <path d="M6 29c2.5-1.5 5-1.5 7.5 0s5 1.5 7.5 0 5-1.5 7.5 0" stroke="#1f7a4d" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <path d="M18 5l11 6.2v12.6L18 30 7 23.8V11.2L18 5z" stroke="#1f5fbf" strokeWidth="1.8" fill="#eef3f8" />
      <path d="M18 5v25M7 11.2L18 17.5l11-6.3" stroke="#0b2545" strokeWidth="1.5" />
    </svg>
  )
}

function HeroSchematicSvg({ iconId }: { iconId: string }) {
  if (iconId === 'open-top') {
    return (
      <svg viewBox="0 0 460 175" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="核岛开顶法重件吊装矢量示意图">
        <rect x="0" y="0" width="460" height="175" rx="6" fill="#f8fafc" />
        <line x1="20" y1="142" x2="440" y2="142" stroke="#0b2545" strokeWidth="2" />
        <rect x="130" y="64" width="200" height="78" fill="#eef3f8" stroke="#0b2545" strokeWidth="1.8" />
        <path d="M130 64 Q230 22 330 64" fill="none" stroke="#8eabc8" strokeWidth="1.5" strokeDasharray="5 4" />
        <line x1="65" y1="142" x2="105" y2="20" stroke="#1f5fbf" strokeWidth="3" />
        <line x1="105" y1="20" x2="230" y2="20" stroke="#1f5fbf" strokeWidth="2.4" />
        <line x1="230" y1="20" x2="230" y2="74" stroke="#b42318" strokeWidth="1.8" strokeDasharray="4 2" />
        <rect x="195" y="74" width="70" height="36" rx="4" fill="#2563a6" stroke="#0b2545" strokeWidth="1.4" />
        <text x="230" y="96" textAnchor="middle" fontSize="10" fontWeight="700" fill="#ffffff">
          反应堆压力容器
        </text>
        <text x="230" y="160" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0b2545">
          穹顶封闭前开顶吊装通道 · 3200t 履带吊直吊就位
        </text>
      </svg>
    )
  }
  if (iconId === 'modular') {
    return (
      <svg viewBox="0 0 460 175" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="模块化建造矢量示意图">
        <rect x="0" y="0" width="460" height="175" rx="6" fill="#f8fafc" />
        <rect x="28" y="54" width="120" height="76" rx="6" fill="#eef3f8" stroke="#1f5fbf" strokeWidth="1.6" />
        <text x="88" y="88" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b2545">
          厂外预制模块
        </text>
        <text x="88" y="106" textAnchor="middle" fontSize="9.5" fill="#5a6570">
          结构 + 管线集成
        </text>
        <path d="M156 92 L208 92" stroke="#1f7a4d" strokeWidth="2.2" />
        <polygon points="206,87 216,92 206,97" fill="#1f7a4d" />
        <rect x="224" y="42" width="208" height="96" rx="6" fill="#ffffff" stroke="#0b2545" strokeWidth="1.6" />
        <rect x="242" y="88" width="80" height="38" rx="4" fill="#dce5ef" stroke="#0b2545" />
        <rect x="334" y="88" width="80" height="38" rx="4" fill="#dce5ef" stroke="#0b2545" />
        <rect x="286" y="48" width="84" height="34" rx="4" fill="#2563a6" />
        <text x="328" y="69" textAnchor="middle" fontSize="10" fontWeight="700" fill="#ffffff">
          CA 结构模块就位
        </text>
        <text x="230" y="160" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0b2545">
          并行工厂预制 + 现场整体拼装 · 减少高空交叉作业
        </text>
      </svg>
    )
  }
  if (iconId === 'civil') {
    return (
      <svg viewBox="0 0 460 175" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="核岛土建施工矢量示意图">
        <rect x="0" y="0" width="460" height="175" rx="6" fill="#f8fafc" />
        <rect x="52" y="114" width="356" height="24" rx="3" fill="#0b2545" />
        <text x="230" y="130" textAnchor="middle" fontSize="10" fontWeight="700" fill="#ffffff">
          核岛筏基大体积混凝土（FCD 里程碑）
        </text>
        <path d="M130 114 V62 C130 34 330 34 330 62 V114" fill="#eef3f8" stroke="#1f5fbf" strokeWidth="2" />
        <rect x="190" y="76" width="80" height="38" fill="#dce5ef" stroke="#0b2545" strokeWidth="1.4" />
        <text x="230" y="99" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0b2545">
          内部混凝土结构
        </text>
        <text x="230" y="158" textAnchor="middle" fontSize="10" fontWeight="700" fill="#3d4754">
          钢衬里模块化筒体 + 双层安全壳连续滑模施工
        </text>
      </svg>
    )
  }
  if (iconId === 'coastal') {
    return (
      <svg viewBox="0 0 460 175" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="海工取排水矢量示意图">
        <rect x="0" y="0" width="460" height="175" rx="6" fill="#f8fafc" />
        <rect x="20" y="92" width="420" height="52" fill="#e6f2fa" />
        <path d="M20 92 Q80 84 140 92 T260 92 T380 92 T440 92" fill="none" stroke="#1f5fbf" strokeWidth="2" />
        <rect x="44" y="48" width="120" height="68" rx="4" fill="#dce5ef" stroke="#0b2545" strokeWidth="1.6" />
        <text x="104" y="84" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0b2545">
          循环水泵房沉箱
        </text>
        <rect x="164" y="102" width="210" height="24" rx="4" fill="#2563a6" />
        <text x="269" y="118" textAnchor="middle" fontSize="10" fontWeight="700" fill="#ffffff">
          盾构 / 顶管海底取排水隧洞
        </text>
        <text x="230" y="162" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1f7a4d">
          陆海协同防波堤与深水取水头部预制安装
        </text>
      </svg>
    )
  }
  if (iconId === 'digital') {
    return (
      <svg viewBox="0 0 460 175" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="三维数字化移交矢量示意图">
        <rect x="0" y="0" width="460" height="175" rx="6" fill="#f8fafc" />
        <polygon points="230,22 316,58 316,120 230,152 144,120 144,58" fill="#eef3f8" stroke="#1f5fbf" strokeWidth="2" />
        <line x1="230" y1="22" x2="230" y2="152" stroke="#0b2545" strokeWidth="1.4" strokeDasharray="4 3" />
        <line x1="144" y1="58" x2="230" y2="90" stroke="#0b2545" strokeWidth="1.5" />
        <line x1="316" y1="58" x2="230" y2="90" stroke="#0b2545" strokeWidth="1.5" />
        <circle cx="230" cy="90" r="6" fill="#1f7a4d" />
        <text x="80" y="72" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0b2545">
          设计 BIM 模型
        </text>
        <text x="382" y="72" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1f5fbf">
          竣工实体移交包
        </text>
        <text x="230" y="166" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1f7a4d">
          对象编码（KKS）+ 施工质量文档 + 调试数据一键贯通
        </text>
      </svg>
    )
  }
  // 默认：auto-weld 主管道窄间隙自动焊剖面图
  return (
    <svg viewBox="0 0 460 175" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="主管道窄间隙自动焊矢量剖面示意图">
      <rect x="0" y="0" width="460" height="175" rx="6" fill="#f8fafc" />
      <rect x="28" y="64" width="166" height="66" rx="3" fill="#dce5ef" stroke="#0b2545" strokeWidth="1.6" />
      <path d="M28 84h166M28 110h166" stroke="#8eabc8" strokeWidth="1" strokeDasharray="4 3" />
      <rect x="266" y="64" width="166" height="66" rx="3" fill="#dce5ef" stroke="#0b2545" strokeWidth="1.6" />
      <path d="M266 84h166M266 110h166" stroke="#8eabc8" strokeWidth="1" strokeDasharray="4 3" />
      <path d="M194 64 L214 64 L218 122 L242 122 L246 64 L266 64 L266 130 L194 130 Z" fill="#eef3f8" stroke="#0b2545" strokeWidth="1.4" />
      <path d="M218 116 h24 v12 h-24 z" fill="#2563a6" opacity="0.28" />
      <path d="M217 104 h26 v11 h-26 z" fill="#2563a6" opacity="0.45" />
      <path d="M216 92 h28 v11 h-28 z" fill="#1f7a4d" opacity="0.55" />
      <path d="M215 80 h30 v11 h-30 z" fill="#1f7a4d" opacity="0.75" />
      <rect x="130" y="34" width="200" height="12" rx="3" fill="#0b2545" />
      <text x="230" y="27" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0b2545">
        环焊缝精密导轨（激光自动对中）
      </text>
      <rect x="220" y="46" width="20" height="22" rx="2" fill="#2563a6" />
      <polygon points="225,68 235,68 230,80" fill="#b42318" />
      <circle cx="230" cy="81" r="4" fill="#f59e0b" opacity="0.85" />
      <rect x="278" y="52" width="32" height="12" rx="2" fill="#1f7a4d" />
      <path d="M294 64 L236 105 L254 118 Z" fill="#1f7a4d" opacity="0.2" stroke="#1f7a4d" strokeWidth="1" strokeDasharray="3 2" />
      <text x="372" y="54" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1f7a4d">
        PAUT 相控阵探伤扇束
      </text>
      <text x="110" y="152" textAnchor="middle" fontSize="10" fill="#3d4754">
        主管道母材（壁厚 82mm）
      </text>
      <text x="230" y="152" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1f5fbf">
        窄间隙坡口 (8°)
      </text>
      <text x="350" y="152" textAnchor="middle" fontSize="10" fill="#3d4754">
        热丝 TIG + 氩气保护
      </text>
    </svg>
  )
}

function MetricGaugePreview({ m }: { m: TopicMetricItem }) {
  const delta = computeMetricDelta(m)
  if (m.chartType === 'compare') {
    const before = Math.max(0.1, Number(m.beforeValue ?? 14))
    const after = Math.max(0, Number(m.afterValue ?? 6))
    const maxV = Math.max(before, after, 1)
    const hBefore = Math.max(8, Math.round((before / maxV) * 34))
    const hAfter = Math.max(6, Math.round((after / maxV) * 34))
    return (
      <div className="adm-pv-gauge">
        <svg width="96" height="58" viewBox="0 0 96 58" aria-hidden="true">
          <line x1="10" y1="48" x2="86" y2="48" stroke="#c5ced6" strokeWidth="1" />
          <rect x="20" y={48 - hBefore} width="18" height={hBefore} rx="3" fill="#8eabc8" />
          <rect x="54" y={48 - hAfter} width="18" height={hAfter} rx="3" fill="#1f7a4d" />
          <text x="29" y={Math.max(9, 45 - hBefore)} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#5a6570">
            {before}
            {m.unit}
          </text>
          <text x="63" y={Math.max(9, 45 - hAfter)} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#1f7a4d">
            {after}
            {m.unit}
          </text>
        </svg>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#0b2545' }}>{m.label || '量化对比'}</div>
        <div style={{ fontSize: 10.5, color: '#5a6570' }}>
          {before}
          {m.unit} → {after}
          {m.unit} ({delta})
        </div>
      </div>
    )
  }
  if (m.chartType === 'arc') {
    const v = Math.min(100, Math.max(0, Number(m.value ?? 98)))
    const arcLen = 100.5
    const offset = arcLen * (1 - v / 100)
    return (
      <div className="adm-pv-gauge">
        <svg width="96" height="58" viewBox="0 0 96 58" aria-hidden="true">
          <path d="M 16 46 A 32 32 0 0 1 80 46" fill="none" stroke="#e4eaf0" strokeWidth="8" strokeLinecap="round" />
          <path
            d="M 16 46 A 32 32 0 0 1 80 46"
            fill="none"
            stroke="#1f7a4d"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={arcLen}
            strokeDashoffset={offset}
          />
          <text x="48" y="42" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#0b2545">
            {v}
            {m.unit}
          </text>
        </svg>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#0b2545' }}>{m.label || '合格率指标'}</div>
        <div style={{ fontSize: 10.5, color: '#1f7a4d', fontWeight: 650 }}>{delta}</div>
      </div>
    )
  }
  const v = Math.min(100, Math.max(0, Number(m.value ?? 60)))
  const circ = 2 * Math.PI * 21
  const offset = circ * (1 - v / 100)
  return (
    <div className="adm-pv-gauge">
      <svg width="96" height="58" viewBox="0 0 96 58" aria-hidden="true">
        <circle cx="48" cy="29" r="21" fill="none" stroke="#e4eaf0" strokeWidth="7" />
        <circle
          cx="48"
          cy="29"
          r="21"
          fill="none"
          stroke="#1f5fbf"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          transform="rotate(-90 48 29)"
        />
        <text x="48" y="33" textAnchor="middle" fontSize="11" fontWeight="800" fill="#1f5fbf">
          {delta}
        </text>
      </svg>
      <div style={{ fontSize: 11, fontWeight: 700, color: '#0b2545' }}>{m.label || '降本/提效'}</div>
      <div style={{ fontSize: 10.5, color: '#5a6570' }}>
        实测 {v}
        {m.unit}
      </div>
    </div>
  )
}

function StepsFlowSvg({ steps }: { steps: TopicStepItem[] }) {
  const shown = steps.slice(0, 5)
  if (shown.length === 0) {
    return (
      <div style={{ fontSize: 11.5, color: '#5a6570', textAlign: 'center', padding: '12px 0' }}>
        在左侧「卡 4」添加实施步骤后，此处自动生成矢量流程图
      </div>
    )
  }
  const n = shown.length
  const W = 460
  const gap = 14
  const boxW = Math.floor((W - 8 - gap * (n - 1)) / n)
  return (
    <svg viewBox={`0 0 ${W} 78`} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="实施工序矢量流程图">
      {shown.map((st, idx) => {
        const x = 4 + idx * (boxW + gap)
        const isLast = idx === n - 1
        const isCore = idx === n - 2 && n >= 3
        const fill = isLast ? '#e3f3eb' : isCore ? '#eef3f8' : '#ffffff'
        const stroke = isLast ? '#1f7a4d' : isCore ? '#1f5fbf' : '#c5ced6'
        const badgeBg = isLast ? '#1f7a4d' : isCore ? '#1f5fbf' : '#0b2545'
        const label = truncate(st.title || `步骤 ${idx + 1}`, n >= 5 ? 7 : 9)
        return (
          <g key={`${idx}-${st.title}`}>
            {idx < n - 1 && (
              <>
                <line x1={x + boxW} y1={34} x2={x + boxW + gap - 4} y2={34} stroke="#1f5fbf" strokeWidth="1.5" />
                <polygon
                  points={`${x + boxW + gap - 5},30 ${x + boxW + gap + 1},34 ${x + boxW + gap - 5},38`}
                  fill="#1f5fbf"
                />
              </>
            )}
            <rect x={x} y={8} width={boxW} height={60} rx="6" fill={fill} stroke={stroke} strokeWidth="1.2" />
            <rect x={x + 6} y={14} width="20" height="13" rx="4" fill={badgeBg} />
            <text x={x + 16} y={23.5} textAnchor="middle" fontSize="8" fontWeight="700" fill="#ffffff">
              {String(idx + 1).padStart(2, '0')}
            </text>
            <text x={x + boxW / 2} y={45} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#0b2545">
              {label}
            </text>
            <text x={x + boxW / 2} y={60} textAnchor="middle" fontSize="8" fill="#5a6570">
              {truncate(st.tag || '实施节点', 8)}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function TopicsTab({ setMsg, onChanged }: { setMsg: SetMsg; onChanged: () => void }) {
  const [items, setItems] = useState<AdminTopicItem[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [isNew, setIsNew] = useState(false)
  const [status, setStatus] = useState('draft')
  const [newOpen, setNewOpen] = useState(false)
  const [newId, setNewId] = useState('')

  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [stageId, setStageId] = useState('install')
  const [metrics, setMetrics] = useState<TopicMetricItem[]>([])
  const [heroIcon, setHeroIcon] = useState('auto-weld')
  const [heroImageData, setHeroImageData] = useState<string | null>(null)
  const [steps, setSteps] = useState<TopicStepItem[]>([])
  const [applicability, setApplicability] = useState('')
  const [boundary, setBoundary] = useState('')
  const [topicBody, setTopicBody] = useState('')
  const [relatedIds, setRelatedIds] = useState('')
  const [attachments, setAttachments] = useState<TopicAttachmentItem[]>([])

  const [previewMode, setPreviewMode] = useState<'detail' | 'card'>('detail')
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)

  const fillForm = (t: AdminTopicItem) => {
    setTitle(textOf(t.title))
    setSummary(textOf(t.summary))
    setStageId(normalizeTopicStage(textOf(t.stageId), textOf(t.title), textOf(t.id)))
    setMetrics(Array.isArray(t.metrics) ? t.metrics : [])
    setHeroIcon(textOf(t.heroIcon) || 'open-top')
    setHeroImageData(t.heroImageData ?? null)
    setSteps(Array.isArray(t.steps) ? t.steps : [])
    setApplicability(textOf(t.applicability))
    setBoundary(textOf(t.boundary))
    setTopicBody(textOf(t.body))
    setRelatedIds(Array.isArray(t.relatedPracticeIds) ? t.relatedPracticeIds.map((x) => textOf(x)).join(', ') : '')
    setAttachments(Array.isArray(t.attachments) ? t.attachments : [])
  }

  const selectExisting = (t: AdminTopicItem) => {
    setSelectedId(t.id)
    setIsNew(false)
    setStatus(textOf(t.status) || 'draft')
    fillForm(t)
  }

  useEffect(() => {
    let cancelled = false
    client
      .adminTopics()
      .then((r) => {
        if (cancelled) return
        setItems(r.items)
        if (r.items[0]) {
          selectExisting(r.items[0])
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setMsg(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [setMsg])

  const refreshList = () => {
    client
      .adminTopics()
      .then((r) => setItems(r.items))
      .catch((e: Error) => setMsg(e.message))
  }

  const startNew = () => {
    setNewOpen(true)
    setNewId(`topic-${Date.now()}`)
  }

  const createNew = () => {
    const id = newId.trim() || `topic-${Date.now()}`
    setNewOpen(false)
    setNewId('')
    const existing = items.find((t) => t.id === id)
    if (existing) {
      selectExisting(existing)
      setMsg(`专题 ${id} 已存在，已打开该专题`)
      return
    }
    setSelectedId(id)
    setIsNew(true)
    setStatus('draft')
    setTitle('')
    setSummary('')
    setStageId('install')
    setMetrics([
      { label: '单口施工工期', chartType: 'compare', beforeValue: 14, afterValue: 6, unit: '天', deltaText: '-57%' },
      { label: '一次合格率', chartType: 'arc', value: 99.2, unit: '%', deltaText: '优等达标' },
      { label: '人工负荷降幅', chartType: 'ring', value: 55, unit: '%', deltaText: '-55%' },
    ])
    setHeroIcon('auto-weld')
    setHeroImageData(null)
    setSteps([
      { title: '前置条件核查与准备', tag: '工序准备' },
      { title: '核心工艺安装与实施', tag: '核心施工' },
      { title: '质量无损检测与闭环', tag: '质量闭环' },
    ])
    setApplicability('')
    setBoundary('')
    setTopicBody('')
    setRelatedIds('')
    setAttachments([])
    setMsg(`已新建专题 ${id}（点击「保存草稿」后写入后台）`)
  }

  const handleImageFile = (file: File | null) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setMsg('仅支持上传 PNG / JPG / WebP 图片文件')
      return
    }
    if (file.size > 1024 * 1024) {
      setMsg('图片超过 1MB 上限，请压缩后上传或改用内置核电矢量图库')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setHeroImageData(reader.result)
        setMsg(`已载入本地示意图：${file.name}（保存后持久化）`)
      }
    }
    reader.readAsDataURL(file)
  }

  const applyImportedTemplate = (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) {
      setMsg('请先选择文件、粘贴模板内容或点击「载入示例模板」')
      return
    }
    try {
      if (trimmed.startsWith('{')) {
        const obj = JSON.parse(trimmed) as Record<string, unknown>
        if (typeof obj.title === 'string') setTitle(obj.title)
        if (typeof obj.summary === 'string') setSummary(obj.summary)
        if (typeof obj.stageId === 'string')
          setStageId(normalizeTopicStage(obj.stageId, typeof obj.title === 'string' ? obj.title : title))
        if (typeof obj.heroIcon === 'string') setHeroIcon(obj.heroIcon)
        if (typeof obj.applicability === 'string') setApplicability(obj.applicability)
        if (typeof obj.boundary === 'string') setBoundary(obj.boundary)
        if (typeof obj.body === 'string') setTopicBody(obj.body)
        if (Array.isArray(obj.metrics)) setMetrics(obj.metrics as TopicMetricItem[])
        if (Array.isArray(obj.steps)) setSteps(obj.steps as TopicStepItem[])
        if (Array.isArray(obj.attachments)) setAttachments(obj.attachments as TopicAttachmentItem[])
        setImportOpen(false)
        setMsg('已从 JSON 模板自动解析并回填表单，右侧预览已实时同步')
        return
      }
      // 简易 key,value CSV 解析
      const lines = trimmed.split(/\r?\n/).filter((l) => l.trim())
      for (const line of lines) {
        const idx = line.indexOf(',')
        if (idx < 0) continue
        const k = line.slice(0, idx).trim().toLowerCase()
        const v = line.slice(idx + 1).trim().replace(/^"|"$/g, '')
        if (k === 'title') setTitle(v)
        else if (k === 'summary') setSummary(v)
        else if (k === 'stageid') setStageId(normalizeTopicStage(v, title))
        else if (k === 'heroicon') setHeroIcon(v)
        else if (k === 'applicability') setApplicability(v.replace(/\\n/g, '\n'))
        else if (k === 'boundary') setBoundary(v.replace(/\\n/g, '\n'))
        else if (k === 'body') setTopicBody(v.replace(/\\n/g, '\n'))
      }
      setImportOpen(false)
      setMsg('已从 CSV 模板解析并回填字段')
    } catch (e) {
      setMsg(`模板解析失败：${errText(e)}`)
    }
  }

  const save = () => {
    const id = selectedId.trim()
    if (!id) {
      setMsg('请先选择或新建专题')
      return
    }
    if (!title.trim()) {
      setMsg('请填写专题标题')
      return
    }
    setSaving(true)
    setMsg('')
    client
      .adminSaveTopic(id, {
        title: title.trim(),
        summary,
        applicability,
        boundary,
        body: topicBody,
        relatedPracticeIds: parseCsvList(relatedIds),
        stageId,
        metrics,
        steps,
        heroIcon,
        heroImageData,
        attachments,
      })
      .then((res) => {
        const savedId = res.id || id
        const savedStatus = res.status || 'draft'
        setMsg(
          savedStatus === 'draft'
            ? `专题已保存为草稿（${savedId}），可继续提交审核`
            : `专题已保存（${savedId}，当前状态：${statusLabel(savedStatus)}）`,
        )
        setIsNew(false)
        setSelectedId(savedId)
        return client.adminTopics().then((r) => {
          setItems(r.items)
          const found = r.items.find((t) => t.id === savedId)
          if (found) {
            setStatus(textOf(found.status) || savedStatus)
            fillForm(found)
          } else {
            setStatus(savedStatus)
          }
        })
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setSaving(false))
  }

  const runTransition = (action: TransitionAction, reason?: string) => {
    if (!selectedId || busy) return
    if (isNew) {
      setMsg('请先保存专题草稿，再进行状态流转')
      return
    }
    const id = selectedId
    setBusy(true)
    setMsg('')
    client
      .topicTransition(id, action, reason)
      .then((res) => {
        const nextStatus = textOf(res?.status) || status
        setStatus(nextStatus)
        setMsg(`已${actionLabel(action)}（当前状态：${statusLabel(nextStatus)}）`)
        onChanged()
        return client.adminTopics().then((r) => {
          setItems(r.items)
          const found = r.items.find((t) => t.id === id)
          if (found) setStatus(textOf(found.status) || nextStatus)
        })
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setBusy(false))
  }

  const stageObj = TOPIC_STAGES.find((s) => s.id === stageId) || TOPIC_STAGES[2]
  const iconObj = HERO_ICONS.find((ic) => ic.id === heroIcon) || HERO_ICONS[0]
  const goodLines = parseLines(applicability)
  const limitLines = parseLines(boundary)

  return (
    <div>
      {/* 顶部工具栏：专题切换 + 新建 + 导入模板 + 保存与工作流 */}
      <div className="adm-builder-bar">
        <div className="adm-head-left">
          <select
            aria-label="选择专题"
            value={isNew ? '__new__' : selectedId}
            onChange={(e) => {
              const found = items.find((t) => t.id === e.target.value)
              if (found) selectExisting(found)
            }}
            style={{
              border: '1px solid rgba(11,37,69,0.2)',
              borderRadius: 8,
              padding: '6px 10px',
              background: '#fff',
              fontSize: 13,
              fontWeight: 650,
              color: '#0b2545',
              maxWidth: 320,
            }}
          >
            {isNew && <option value="__new__">[新建] {selectedId}</option>}
            {items.map((t) => (
              <option key={t.id} value={t.id}>
                [{statusLabel(t.status)}] {t.title || t.id}
              </option>
            ))}
          </select>
          <span className={statusTagClass(isNew ? 'draft' : status)}>{isNew ? '未保存草稿' : statusLabel(status)}</span>
          <button type="button" className="btn btn-outline" onClick={startNew}>
            + 新建专题
          </button>
          <button type="button" className="btn btn-outline" onClick={refreshList}>
            刷新
          </button>
        </div>

        <div className="adm-head-left">
          <button
            type="button"
            className="btn btn-outline"
            style={{ borderColor: '#1f5fbf', color: '#1f5fbf' }}
            onClick={() => setImportOpen((v) => !v)}
          >
            导入 JSON/CSV 模板
          </button>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>
            {saving ? '保存中…' : '保存草稿'}
          </button>
        </div>
      </div>

      {newOpen && (
        <div className="adm-panel" style={{ padding: '12px 16px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'end' }}>
            <label className="field" style={{ flex: '1 1 240px', marginBottom: 0 }}>
              新专题唯一 ID
              <input value={newId} onChange={(e) => setNewId(e.target.value)} placeholder="例如 topic-auto-weld-01" />
            </label>
            <button type="button" className="btn btn-primary" onClick={createNew}>
              确认创建
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setNewOpen(false)
                setNewId('')
              }}
            >
              取消
            </button>
          </div>
        </div>
      )}

      {importOpen && (
        <div className="adm-csv-drawer" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <strong style={{ color: '#0b2545' }}>导入专题结构化模板（支持 .json / .csv 本地解析回填表单）</strong>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <label className="btn btn-outline" style={{ margin: 0 }}>
                选择本地 JSON/CSV 文件
                <input
                  type="file"
                  accept=".json,.csv,.txt"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    const reader = new FileReader()
                    reader.onload = () => setImportText(String(reader.result || ''))
                    reader.readAsText(f, 'utf-8')
                  }}
                />
              </label>
              <button type="button" className="btn btn-outline" onClick={() => setImportText(SAMPLE_TOPIC_JSON)}>
                载入示例 JSON 模板
              </button>
            </div>
          </div>
          <textarea
            rows={7}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="粘贴 JSON 模板（含 title/summary/stageId/metrics/steps/applicability/boundary）或 CSV 键值行…"
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-primary" onClick={() => applyImportedTemplate(importText)}>
              解析并填充表单
            </button>
            <button type="button" className="btn btn-outline" onClick={() => setImportOpen(false)}>
              关闭
            </button>
          </div>
        </div>
      )}

      {!isNew && selectedId && (
        <div className="adm-panel" style={{ padding: '10px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <span className="hint" style={{ margin: 0 }}>
              专题 ID：<span className="adm-mono">{selectedId}</span> · 状态流转（发布后才在前台「先进建造技术专题」公开）
            </span>
            <StatusActions status={status} onAction={runTransition} busy={busy} />
          </div>
        </div>
      )}

      {/* 60:40 左填右看工作台 */}
      <div className="adm-workbench">
        <div className="adm-builder-col">
          {/* 卡 1：基本信息与建造阶段 */}
          <div className="adm-panel" style={{ marginBottom: 0 }}>
            <div className="adm-panel-head">
              <div className="adm-head-left">
                <span className="adm-card-badge">卡 1</span>
                <h3>基本信息与建造阶段（自动入图谱）</h3>
              </div>
              <span className="hint" style={{ margin: 0 }}>
                右侧实时同步
              </span>
            </div>
            <label className="field">
              专题标题
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="请输入先进建造技术专题名称" />
            </label>
            <label className="field">
              一句话摘要
              <textarea
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="简述工艺核心原理与对工期/质量的提升作用"
              />
            </label>
            <div className="field" style={{ marginBottom: 0 }}>
              <span>所属建造阶段（点击切换归位轨道）</span>
              <div className="adm-stage-pills">
                {TOPIC_STAGES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    className={`adm-stage-pill ${stageId === st.id ? 'active' : ''}`}
                    onClick={() => setStageId(st.id)}
                  >
                    {stageId === st.id ? `✓ ${st.label}` : st.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 卡 2：量化效益参数 */}
          <div className="adm-panel" style={{ marginBottom: 0 }}>
            <div className="adm-panel-head">
              <div className="adm-head-left">
                <span className="adm-card-badge">卡 2</span>
                <h3>量化效益参数（填数字自动生成对比柱图与仪表盘）</h3>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  setMetrics((prev) => [
                    ...prev,
                    { label: '新增效益指标', chartType: 'compare', beforeValue: 20, afterValue: 12, unit: '天', deltaText: '-40%' },
                  ])
                }
              >
                + 新增指标
              </button>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              {metrics.map((m, idx) => (
                <div key={idx} className="adm-kpi-edit-row">
                  <div className="adm-kpi-top-row">
                    <input
                      value={m.label}
                      onChange={(e) =>
                        setMetrics((prev) => prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)))
                      }
                      placeholder="指标名称"
                      style={{
                        border: '1px solid rgba(11,37,69,0.16)',
                        borderRadius: 6,
                        padding: '5px 8px',
                        fontWeight: 700,
                        fontSize: 12.5,
                      }}
                    />
                    <select
                      value={m.chartType}
                      onChange={(e) => {
                        const ct = e.target.value as TopicMetricItem['chartType']
                        setMetrics((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? {
                                  ...row,
                                  chartType: ct,
                                  beforeValue: ct === 'compare' ? (row.beforeValue ?? 14) : row.beforeValue,
                                  afterValue: ct === 'compare' ? (row.afterValue ?? 6) : row.afterValue,
                                  value: ct !== 'compare' ? (row.value ?? 98) : row.value,
                                }
                              : row,
                          ),
                        )
                      }}
                      style={{ border: '1px solid rgba(31,95,191,0.3)', borderRadius: 6, padding: '4px 8px', fontSize: 12, color: '#1f5fbf', fontWeight: 650 }}
                    >
                      <option value="compare">对比柱图</option>
                      <option value="arc">半圆弧仪表</option>
                      <option value="ring">环形进度</option>
                    </select>
                    <span className="adm-tag adm-tag-green">{computeMetricDelta(m)}</span>
                    <button
                      type="button"
                      className="btn adm-btn-danger-outline"
                      style={{ padding: '4px 8px' }}
                      onClick={() => setMetrics((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      删除
                    </button>
                  </div>
                  <div className="adm-kpi-vals">
                    {m.chartType === 'compare' ? (
                      <>
                        <span>传统</span>
                        <input
                          type="number"
                          className="adm-num-in"
                          value={m.beforeValue ?? 0}
                          onChange={(e) => {
                            const b = Number(e.target.value)
                            setMetrics((prev) =>
                              prev.map((row, i) => {
                                if (i !== idx) return row
                                const next = { ...row, beforeValue: b }
                                return { ...next, deltaText: computeMetricDelta(next) }
                              }),
                            )
                          }}
                        />
                        <span>→ 新技术</span>
                        <input
                          type="number"
                          className="adm-num-in"
                          value={m.afterValue ?? 0}
                          onChange={(e) => {
                            const a = Number(e.target.value)
                            setMetrics((prev) =>
                              prev.map((row, i) => {
                                if (i !== idx) return row
                                const next = { ...row, afterValue: a }
                                return { ...next, deltaText: computeMetricDelta(next) }
                              }),
                            )
                          }}
                        />
                      </>
                    ) : (
                      <>
                        <span>数值</span>
                        <input
                          type="number"
                          step="0.1"
                          className="adm-num-in"
                          value={m.value ?? 0}
                          onChange={(e) => {
                            const v = Number(e.target.value)
                            setMetrics((prev) => prev.map((row, i) => (i === idx ? { ...row, value: v } : row)))
                          }}
                        />
                      </>
                    )}
                    <span>单位</span>
                    <input
                      className="adm-num-in"
                      style={{ width: 54 }}
                      value={m.unit}
                      onChange={(e) =>
                        setMetrics((prev) => prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value } : row)))
                      }
                    />
                    <span>徽标文案</span>
                    <input
                      className="adm-num-in"
                      style={{ width: 92, fontWeight: 500 }}
                      value={m.deltaText ?? ''}
                      onChange={(e) =>
                        setMetrics((prev) => prev.map((row, i) => (i === idx ? { ...row, deltaText: e.target.value } : row)))
                      }
                      placeholder="自动计算"
                    />
                  </div>
                </div>
              ))}
              {metrics.length === 0 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <span className="hint" style={{ margin: 0 }}>
                    暂未配置量化指标，可点击「+ 新增指标」或一键填充示例参数。
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() =>
                      setMetrics([
                        { label: '单口焊接工期', chartType: 'compare', beforeValue: 14, afterValue: 6, unit: '天', deltaText: '-57%' },
                        { label: '焊缝一次合格率', chartType: 'arc', value: 99.4, unit: '%', deltaText: '优等达标' },
                        { label: '人工暴露降幅', chartType: 'ring', value: 62, unit: '%', deltaText: '-62%' },
                      ])
                    }
                  >
                    填充示例量化参数
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 卡 3：主工艺示意图 */}
          <div className="adm-panel" style={{ marginBottom: 0 }}>
            <div className="adm-panel-head">
              <div className="adm-head-left">
                <span className="adm-card-badge">卡 3</span>
                <h3>主工艺示意图（传 PPT 截图 OR 选内置矢量图库）</h3>
              </div>
              <span className="hint" style={{ margin: 0 }}>
                局域网本地持久化（≤ 1MB）
              </span>
            </div>
            <div
              className="adm-dropzone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                handleImageFile(e.dataTransfer.files?.[0] ?? null)
              }}
            >
              <div>
                <div style={{ fontWeight: 700, color: '#0b2545', fontSize: 13 }}>
                  拖拽或选择 PPT 导出的 PNG / JPG 工艺示意图
                </div>
                <div style={{ fontSize: 11.5, color: '#5a6570' }}>
                  {heroImageData ? '已上传自定义本地图片（将优先展示）' : '未上传图片时自动渲染下方所选内置矢量剖面图'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <label className="btn btn-outline" style={{ margin: 0 }}>
                  选择图片文件
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    style={{ display: 'none' }}
                    onChange={(e) => handleImageFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                {heroImageData && (
                  <button
                    type="button"
                    className="btn adm-btn-danger-outline"
                    onClick={() => setHeroImageData(null)}
                  >
                    清除图片
                  </button>
                )}
              </div>
            </div>

            <div style={{ fontSize: 12, fontWeight: 650, color: '#3d4754', marginTop: 12 }}>
              或一键点选 6 套预置核电工程矢量图标（纯内联 SVG 剖面图）：
            </div>
            <div className="adm-icon-grid">
              {HERO_ICONS.map((ic) => (
                <button
                  key={ic.id}
                  type="button"
                  className={`adm-icon-card ${heroIcon === ic.id && !heroImageData ? 'active' : ''}`}
                  onClick={() => {
                    setHeroIcon(ic.id)
                    if (heroImageData) setHeroImageData(null)
                  }}
                >
                  <HeroIconThumb iconId={ic.id} />
                  <span>{ic.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 卡 4：实施工序步骤 */}
          <div className="adm-panel" style={{ marginBottom: 0 }}>
            <div className="adm-panel-head">
              <div className="adm-head-left">
                <span className="adm-card-badge">卡 4</span>
                <h3>实施工序步骤（自动生成矢量流程图）</h3>
              </div>
              <span className="hint" style={{ margin: 0 }}>
                实时同步右侧节点
              </span>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {steps.map((st, idx) => (
                <div key={idx} className="adm-step-row">
                  <span className="adm-step-num">{String(idx + 1).padStart(2, '0')}</span>
                  <input
                    value={st.title}
                    onChange={(e) =>
                      setSteps((prev) => prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row)))
                    }
                    placeholder="工序步骤名称"
                    style={{ border: '1px solid rgba(11,37,69,0.14)', borderRadius: 6, padding: '6px 8px', fontSize: 12.5, fontWeight: 600 }}
                  />
                  <input
                    value={st.tag}
                    onChange={(e) =>
                      setSteps((prev) => prev.map((row, i) => (i === idx ? { ...row, tag: e.target.value } : row)))
                    }
                    placeholder="阶段标签"
                    style={{ border: '1px solid rgba(11,37,69,0.14)', borderRadius: 6, padding: '6px 8px', fontSize: 12 }}
                  />
                  <button
                    type="button"
                    className="btn adm-btn-danger-outline"
                    style={{ padding: '4px 8px' }}
                    onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    删
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="adm-btn-dashed"
              style={{ marginTop: 10 }}
              onClick={() => setSteps((prev) => [...prev, { title: `步骤 ${prev.length + 1}`, tag: '现场实施' }])}
            >
              + 添加步骤
            </button>
          </div>

          {/* 卡 5：适用工况 / 边界约束 / 正文 / 附件 */}
          <div className="adm-panel" style={{ marginBottom: 0 }}>
            <div className="adm-panel-head">
              <div className="adm-head-left">
                <span className="adm-card-badge">卡 5</span>
                <h3>适用工况 / 边界约束、技术正文 & Office 附件清单</h3>
              </div>
            </div>
            <div className="adm-grid-2" style={{ marginBottom: 12 }}>
              <div className="adm-cond-box">
                <label className="field" style={{ marginBottom: 0 }}>
                  <span style={{ color: '#1f7a4d', fontWeight: 700 }}>适用工况（绿标推荐，每行一条）</span>
                  <textarea
                    rows={3}
                    value={applicability}
                    onChange={(e) => setApplicability(e.target.value)}
                    placeholder="每行填写一条适用场景…"
                  />
                </label>
              </div>
              <div className="adm-cond-box amber">
                <label className="field" style={{ marginBottom: 0 }}>
                  <span style={{ color: '#7a5410', fontWeight: 700 }}>适用边界与约束（琥珀提示，每行一条）</span>
                  <textarea
                    rows={3}
                    value={boundary}
                    onChange={(e) => setBoundary(e.target.value)}
                    placeholder="每行填写一条前置边界条件…"
                  />
                </label>
              </div>
            </div>
            <label className="field">
              技术说明（正文）
              <textarea rows={4} value={topicBody} onChange={(e) => setTopicBody(e.target.value)} />
            </label>
            <label className="field">
              相关已发布经验 ID（逗号分隔，可留空）
              <input
                value={relatedIds}
                onChange={(e) => setRelatedIds(e.target.value)}
                placeholder="例如 exp-feedback-1, prac-open-top"
              />
            </label>

            <div style={{ borderTop: '1px solid rgba(11,37,69,0.1)', paddingTop: 12, marginTop: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                <strong style={{ fontSize: 13, color: '#0b2545' }}>Office 原始资料附件清单（元数据托管）</strong>
                <div style={{ display: 'flex', gap: 6 }}>
                  <label className="btn btn-outline" style={{ margin: 0 }}>
                    + 选取文件登记
                    <input
                      type="file"
                      accept=".pptx,.ppt,.docx,.doc,.pdf,.xlsx,.xls"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (!f) return
                        const ext = (f.name.split('.').pop() || 'FILE').toUpperCase()
                        const sizeMb = f.size >= 1024 * 1024 ? `${(f.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1024))} KB`
                        setAttachments((prev) => [...prev, { name: f.name, ext, sizeText: sizeMb }])
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() =>
                      setAttachments((prev) => [
                        ...prev,
                        { name: '新工艺汇报资料（示例）.pptx', ext: 'PPTX', sizeText: '2.4 MB' },
                      ])
                    }
                  >
                    + 手动添加行
                  </button>
                </div>
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                {attachments.map((att, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '72px minmax(0,1fr) 90px auto',
                      gap: 8,
                      alignItems: 'center',
                      background: '#f7f9fb',
                      border: '1px solid rgba(11,37,69,0.1)',
                      borderRadius: 8,
                      padding: '7px 10px',
                    }}
                  >
                    <input
                      value={att.ext}
                      onChange={(e) =>
                        setAttachments((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, ext: e.target.value.toUpperCase() } : row)),
                        )
                      }
                      style={{ border: '1px solid rgba(11,37,69,0.16)', borderRadius: 6, padding: '4px 6px', fontSize: 11.5, fontWeight: 700, textAlign: 'center' }}
                    />
                    <input
                      value={att.name}
                      onChange={(e) =>
                        setAttachments((prev) => prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)))
                      }
                      style={{ border: '1px solid rgba(11,37,69,0.16)', borderRadius: 6, padding: '4px 8px', fontSize: 12.5 }}
                    />
                    <input
                      value={att.sizeText}
                      onChange={(e) =>
                        setAttachments((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, sizeText: e.target.value } : row)),
                        )
                      }
                      style={{ border: '1px solid rgba(11,37,69,0.16)', borderRadius: 6, padding: '4px 6px', fontSize: 12 }}
                    />
                    <button
                      type="button"
                      className="btn adm-btn-danger-outline"
                      style={{ padding: '4px 8px' }}
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      删
                    </button>
                  </div>
                ))}
                {attachments.length === 0 && <p className="hint" style={{ margin: 0 }}>暂无附件记录。</p>}
              </div>
            </div>
          </div>
        </div>

        {/* 右栏 40%：吸顶实时 WYSIWYG 预览 */}
        <aside className="adm-preview-col" aria-label="前台图形化实时预览">
          <div className="adm-preview-card">
            <div className="adm-preview-bar">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700, color: '#0b2545' }}>
                <span className="adm-live-dot" />
                实时所见即所得预览
              </span>
              <div className="adm-range-tabs" role="tablist">
                <button
                  type="button"
                  className={previewMode === 'detail' ? 'active' : ''}
                  onClick={() => setPreviewMode('detail')}
                >
                  详情页效果
                </button>
                <button
                  type="button"
                  className={previewMode === 'card' ? 'active' : ''}
                  onClick={() => setPreviewMode('card')}
                >
                  列表页卡片
                </button>
              </div>
            </div>

            {previewMode === 'detail' ? (
              <div className="adm-pv-body">
                <div>
                  <span className="adm-tag adm-tag-blue">{stageObj.label}</span>
                  <h4 style={{ margin: '6px 0 4px', fontSize: 17, color: '#0b2545', lineHeight: 1.3 }}>
                    {title || '（请填写专题标题）'}
                  </h4>
                  <p style={{ margin: 0, fontSize: 12.5, color: '#3d4754', lineHeight: 1.5 }}>
                    {summary || '请填写一句话摘要，说明工艺原理与核心工期/质量效益…'}
                  </p>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: '#5a6570', marginBottom: 5 }}>
                    <span>主工艺示意图（{heroImageData ? '本地图片' : '矢量剖面自动生成'}）</span>
                    <span style={{ color: '#1f5fbf' }}>{heroImageData ? '自定义图' : iconObj.label}</span>
                  </div>
                  <div className="adm-pv-svg-frame">
                    {heroImageData ? (
                      <img
                        src={heroImageData}
                        alt={title || '专题工艺示意图'}
                        style={{ width: '100%', maxHeight: 190, objectFit: 'contain', display: 'block', borderRadius: 4 }}
                      />
                    ) : (
                      <HeroSchematicSvg iconId={heroIcon} />
                    )}
                  </div>
                </div>

                {metrics.length > 0 && (
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#5a6570', marginBottom: 5 }}>
                      量化效益仪表组（参数联动）
                    </div>
                    <div className="adm-pv-gauges">
                      {metrics.slice(0, 3).map((m, idx) => (
                        <MetricGaugePreview key={idx} m={m} />
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#5a6570', marginBottom: 5 }}>
                    实施工序矢量流程图（自动生成）
                  </div>
                  <div className="adm-pv-svg-frame">
                    <StepsFlowSvg steps={steps} />
                  </div>
                </div>

                <div className="adm-pv-conds">
                  <div className="adm-pv-cond">
                    <div style={{ fontWeight: 700, color: '#1f7a4d', marginBottom: 4 }}>✓ 适用工况</div>
                    {goodLines.length > 0 ? (
                      <ul style={{ margin: 0, paddingLeft: 14, color: '#3d4754', display: 'grid', gap: 3 }}>
                        {goodLines.slice(0, 4).map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                      </ul>
                    ) : (
                      <span className="hint">待补充适用范围</span>
                    )}
                  </div>
                  <div className="adm-pv-cond amber">
                    <div style={{ fontWeight: 700, color: '#7a5410', marginBottom: 4 }}>! 边界与约束</div>
                    {limitLines.length > 0 ? (
                      <ul style={{ margin: 0, paddingLeft: 14, color: '#3d4754', display: 'grid', gap: 3 }}>
                        {limitLines.slice(0, 4).map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                      </ul>
                    ) : (
                      <span className="hint">待补充边界条件</span>
                    )}
                  </div>
                </div>

                {attachments.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 8, borderTop: '1px solid rgba(11,37,69,0.1)' }}>
                    {attachments.map((att, idx) => (
                      <span
                        key={idx}
                        style={{
                          padding: '3px 8px',
                          borderRadius: 6,
                          background: '#f7f9fb',
                          border: '1px solid rgba(11,37,69,0.1)',
                          fontSize: 11,
                          fontWeight: 650,
                          color: '#0b2545',
                        }}
                      >
                        {att.ext} · {att.name} ({att.sizeText})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="adm-pv-body">
                <div style={{ fontSize: 11, fontWeight: 700, color: '#5a6570' }}>
                  前台「先进建造技术专题 (/topics)」列表卡片效果
                </div>
                <div
                  style={{
                    border: '1px solid rgba(11,37,69,0.12)',
                    borderTop: '3px solid #2563a6',
                    borderRadius: 12,
                    padding: 16,
                    background: '#fff',
                    display: 'grid',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <div>
                      <span className="adm-tag adm-tag-blue">{stageObj.label}</span>
                      <h4 style={{ margin: '6px 0 0', fontSize: 16, color: '#0b2545' }}>
                        {title || '（请填写专题标题）'}
                      </h4>
                    </div>
                    <div
                      style={{
                        width: 42,
                        height: 42,
                        borderRadius: 8,
                        background: '#eef3f8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <HeroIconThumb iconId={heroIcon} />
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: 12.5, color: '#3d4754', lineHeight: 1.5 }}>
                    {summary || '专题摘要将展示在此处…'}
                  </p>
                  {metrics.length > 0 && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                        gap: 8,
                        padding: '8px 0',
                        borderTop: '1px solid rgba(11,37,69,0.1)',
                        borderBottom: '1px solid rgba(11,37,69,0.1)',
                      }}
                    >
                      {metrics.slice(0, 3).map((m, idx) => (
                        <div key={idx}>
                          <strong style={{ display: 'block', fontSize: 15, color: '#0b2545' }}>
                            {m.chartType === 'compare' ? computeMetricDelta(m) : `${m.value ?? 0}${m.unit}`}
                          </strong>
                          <span style={{ fontSize: 11, color: '#5a6570' }}>{m.label}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#5a6570' }}>
                    <span>实施工序 {steps.length} 步 · 附件 {attachments.length} 份</span>
                    <span style={{ color: '#1f5fbf', fontWeight: 700 }}>查看专题详情 →</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}

/* ------------------------------ 关键链介绍维护 ------------------------------ */

function CriticalChainTab({ setMsg }: { setMsg: SetMsg }) {
  const [data, setData] = useState<CriticalChainResponse | null>(null)
  const [subTab, setSubTab] = useState('theory')
  const [diagramNote, setDiagramNote] = useState('')
  const [termsText, setTermsText] = useState('')
  const [stepsText, setStepsText] = useState('')
  const [expectedText, setExpectedText] = useState('')
  const [pilotText, setPilotText] = useState('')
  const [verifiedText, setVerifiedText] = useState('')
  const [effectNote, setEffectNote] = useState('')
  const [casesText, setCasesText] = useState('')

  useEffect(() => {
    let cancelled = false
    client
      .adminCriticalChain()
      .then((r) => {
        if (cancelled) return
        setData(r)
        setSubTab(r.tabs?.[0]?.id || 'theory')
        const theory = (r.theory || {}) as { diagramNote?: unknown; terms?: unknown }
        setDiagramNote(textOf(theory.diagramNote))
        setTermsText(formatTerms(theory.terms))
        const method = (r.method || {}) as { steps?: unknown }
        setStepsText(formatLines(method.steps))
        const effect = (r.effect || {}) as {
          expected?: unknown
          pilot?: unknown
          verified?: unknown
          note?: unknown
        }
        setExpectedText(formatLines(effect.expected))
        setPilotText(formatLines(effect.pilot))
        setVerifiedText(formatLines(effect.verified))
        setEffectNote(textOf(effect.note))
        setCasesText(JSON.stringify(r.cases || [], null, 2) ?? '[]')
      })
      .catch((e: Error) => {
        if (!cancelled) setMsg(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [setMsg])

  const save = () => {
    if (!data) return
    let cases: unknown
    try {
      cases = JSON.parse(casesText)
    } catch (e) {
      setMsg(`应用案例 JSON 解析失败：${errText(e)}`)
      return
    }
    if (!Array.isArray(cases)) {
      setMsg('应用案例必须是 JSON 数组，请检查后重试')
      return
    }
    const normalizedCases: Array<Record<string, unknown>> = []
    for (const raw of cases) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        setMsg('案例格式不符：每项需包含字符串 title/scope/background/source')
        return
      }
      const item = raw as Record<string, unknown>
      if (typeof item.title !== 'string') {
        setMsg('案例格式不符：每项需包含字符串 title/scope/background/source')
        return
      }
      const normalized: Record<string, unknown> = { ...item }
      for (const field of ['scope', 'background', 'source'] as const) {
        const value = item[field]
        if (value === undefined || value === null) {
          normalized[field] = ''
        } else if (typeof value !== 'string') {
          setMsg('案例格式不符：每项需包含字符串 title/scope/background/source')
          return
        }
      }
      normalizedCases.push(normalized)
    }
    setMsg('')
    const payload = {
      ...data,
      theory: { ...data.theory, diagramNote, terms: parseTerms(termsText) },
      method: { ...data.method, steps: parseLines(stepsText) },
      effect: {
        ...data.effect,
        expected: parseLines(expectedText),
        pilot: parseLines(pilotText),
        verified: parseLines(verifiedText),
        note: effectNote,
      },
      cases: normalizedCases,
    }
    client
      .adminSaveCriticalChain(payload)
      .then(() => setMsg('关键链介绍已保存'))
      .catch((e: Error) => setMsg(e.message))
  }

  if (!data) {
    return (
      <div className="adm-panel">
        <p className="hint">正在读取关键链介绍…</p>
      </div>
    )
  }

  const subTabs =
    data.tabs && data.tabs.length > 0
      ? data.tabs
      : [
          { id: 'theory', label: '理论科普' },
          { id: 'method', label: '应用方法' },
          { id: 'effect', label: '应用效果' },
          { id: 'cases', label: '应用案例' },
        ]

  return (
    <div className="adm-panel">
      <div className="adm-panel-head">
        <h3>关键链介绍维护</h3>
        <span className="adm-tag adm-tag-amber">示例数据，非生产数据</span>
      </div>
      <p className="hint" style={{ marginTop: 0 }}>
        保存后整对象覆盖已发布的关键链介绍；tabs 原样保留。系统入口地址不在本页维护（未配置时前台继续标「待接入」）。
      </p>
      <div className="adm-seg-tabs" style={{ marginBottom: 14 }}>
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={subTab === t.id ? 'active' : ''}
            onClick={() => setSubTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'theory' && (
        <div className="admin-form">
          <label className="field">
            理论说明（diagramNote）
            <textarea rows={4} value={diagramNote} onChange={(e) => setDiagramNote(e.target.value)} />
          </label>
          <label className="field">
            术语（每行一条：术语｜定义）
            <textarea
              rows={8}
              value={termsText}
              onChange={(e) => setTermsText(e.target.value)}
              placeholder="关键链｜考虑资源争用后的项目制约链条"
            />
          </label>
        </div>
      )}
      {subTab === 'method' && (
        <div className="admin-form">
          <label className="field">
            应用方法步骤（每行一步）
            <textarea rows={8} value={stepsText} onChange={(e) => setStepsText(e.target.value)} />
          </label>
        </div>
      )}
      {subTab === 'effect' && (
        <div className="adm-grid-2">
          <label className="field">
            预期（每行一条）
            <textarea rows={4} value={expectedText} onChange={(e) => setExpectedText(e.target.value)} />
          </label>
          <label className="field">
            试点（每行一条）
            <textarea rows={4} value={pilotText} onChange={(e) => setPilotText(e.target.value)} />
          </label>
          <label className="field">
            已验证（每行一条）
            <textarea rows={4} value={verifiedText} onChange={(e) => setVerifiedText(e.target.value)} />
          </label>
          <label className="field">
            口径说明（note）
            <textarea rows={4} value={effectNote} onChange={(e) => setEffectNote(e.target.value)} />
          </label>
        </div>
      )}
      {subTab === 'cases' && (
        <div className="admin-form">
          <label className="field">
            应用案例（JSON 数组）
            <textarea
              className="admin-json"
              rows={12}
              value={casesText}
              onChange={(e) => setCasesText(e.target.value)}
              spellCheck={false}
            />
          </label>
          <p className="hint">每项包含 title、scope、background、source（字符串）。</p>
        </div>
      )}

      <div className="adm-batch-bar">
        <span className="hint" style={{ margin: 0 }}>
          点击保存将提交全部分页内容。
        </span>
        <button type="button" className="btn btn-primary" onClick={save}>
          保存关键链介绍
        </button>
      </div>
    </div>
  )
}

/* --------------------- 目录维护（含 CSV 批量导入 + 批次历史） --------------------- */

/* --------------------- 发展规划高级表格工作台 (PlansWorkbench) --------------------- */

type PlanScopeKey = 'global' | 'china' | 'cgn'
type PlanRowKind = 'forecast' | 'approval'
type PlanSortKey =
  | 'year'
  | 'approvedCount'
  | 'approvedGw'
  | 'startCount'
  | 'startGw'
  | 'commissionCount'
  | 'commissionGw'

interface PlanFieldError {
  scope: PlanScopeKey
  kind: PlanRowKind
  rid: string
  field: string
  message: string
}

interface PlanRowView {
  rid: string
  kind: PlanRowKind
  year: number | null
  approvedCount: number | null
  approvedGw: number | null
  startCount: number | null
  startGw: number | null
  commissionCount: number | null
  commissionGw: number | null
  text: string
}

const PLAN_SCOPE_KEYS: PlanScopeKey[] = ['global', 'china', 'cgn']
const PLAN_SCOPE_SHORT: Record<PlanScopeKey, string> = { global: '全球', china: '中国', cgn: '中广核' }
const PLAN_TABLE_TITLES: Record<PlanScopeKey, string> = {
  global: '全球核电规划预测台账',
  china: '中国核电规划预测与历史核准台账',
  cgn: '中广核核电规划预测与历史核准台账',
}
const PLAN_TABLE_SCOPES: Record<PlanScopeKey, string> = {
  global: '全球口径 · 仅含规划预测，不含新核准与核准待开工储备',
  china: '中国口径 · 含规划预测与历史核准记录',
  cgn: '中广核口径 · 含规划预测与历史核准记录',
}
const PLAN_VALUE_MAX = 1_000_000
const PLAN_MIN_YEAR = 1900
const PLAN_MAX_YEAR = 2150
const PLAN_TEXT_MAX = 200

let planRidSeq = 0
function nextPlanRid(prefix: 'f' | 'a') {
  planRidSeq += 1
  return `${prefix}-${Date.now().toString(36)}-${planRidSeq}`
}

function planNum(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return value
  const s = String(value).trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : NaN
}

function planRowsOf(scope: PlanScopeKey, group: Record<string, unknown> | undefined): PlanRowView[] {
  if (!group) return []
  const rows: PlanRowView[] = []
  const years = Array.isArray(group.years) ? (group.years as Array<Record<string, unknown>>) : []
  years.forEach((y, idx) => {
    rows.push({
      rid: textOf(y._rid) || `forecast-${idx}`,
      kind: 'forecast',
      year: planNum(y.year),
      approvedCount: scope === 'global' ? null : planNum(y.approvedCount),
      approvedGw: scope === 'global' ? null : planNum(y.approvedGw),
      startCount: planNum(y.startCount),
      startGw: planNum(y.startGw),
      commissionCount: planNum(y.commissionCount),
      commissionGw: planNum(y.commissionGw),
      text: textOf(y.missingReason),
    })
  })
  if (scope !== 'global') {
    const history = Array.isArray(group.approvalHistory)
      ? (group.approvalHistory as Array<Record<string, unknown>>)
      : []
    history.forEach((h, idx) => {
      rows.push({
        rid: textOf(h._rid) || `approval-${idx}`,
        kind: 'approval',
        year: planNum(h.year),
        approvedCount: planNum(h.approvedCount),
        approvedGw: planNum(h.approvedGw),
        startCount: null,
        startGw: null,
        commissionCount: null,
        commissionGw: null,
        text: textOf(h.note),
      })
    })
  }
  return rows
}

/** 后台保存草稿 / 发布前的前端校验（与后端 validatePlansCatalogItems 口径一致） */
function collectPlanErrors(items: Array<Record<string, unknown>>, cutoffYear: number): PlanFieldError[] {
  const errors: PlanFieldError[] = []
  const addNumError = (
    scope: PlanScopeKey,
    kind: PlanRowKind,
    rid: string,
    field: string,
    rowTag: string,
    label: string,
    value: unknown,
    integer: boolean,
  ) => {
    if (value === null || value === undefined) return
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push({ scope, kind, rid, field, message: `${rowTag}：${label}需为数字` })
      return
    }
    if (value < 0) {
      errors.push({ scope, kind, rid, field, message: `${rowTag}：${label}不能为负数` })
      return
    }
    if (value > PLAN_VALUE_MAX) {
      errors.push({ scope, kind, rid, field, message: `${rowTag}：${label}超过上限 ${PLAN_VALUE_MAX}` })
      return
    }
    if (integer && !Number.isInteger(value)) {
      errors.push({ scope, kind, rid, field, message: `${rowTag}：${label}需为非负整数（台）` })
    }
  }

  for (const scope of PLAN_SCOPE_KEYS) {
    const isGlobal = scope === 'global'
    const group = items.find((g) => textOf(g.id) === scope)
    if (!group) {
      errors.push({
        scope,
        kind: 'forecast',
        rid: '',
        field: 'group',
        message: `${PLAN_SCOPE_SHORT[scope]}分组缺失，无法保存`,
      })
      continue
    }
    if (textOf(group.label).length > 60) {
      errors.push({
        scope,
        kind: 'forecast',
        rid: '',
        field: 'label',
        message: `${PLAN_SCOPE_SHORT[scope]}分组名称超过 60 字符`,
      })
    }
    const years = Array.isArray(group.years) ? (group.years as Array<Record<string, unknown>>) : []
    const seenYears = new Set<number>()
    years.forEach((row) => {
      const rid = textOf(row._rid)
      const tag = `${PLAN_SCOPE_SHORT[scope]}·预测行`
      const y = row.year
      if (typeof y !== 'number' || !Number.isFinite(y) || !Number.isInteger(y)) {
        errors.push({ scope, kind: 'forecast', rid, field: 'year', message: `${tag}：年份需为整数（1900–2150）` })
      } else if (y < PLAN_MIN_YEAR || y > PLAN_MAX_YEAR) {
        errors.push({
          scope,
          kind: 'forecast',
          rid,
          field: 'year',
          message: `${tag}（${y}）：年份超出范围 1900–2150`,
        })
      } else if (seenYears.has(y)) {
        errors.push({ scope, kind: 'forecast', rid, field: 'year', message: `${tag}：预测年份 ${y} 重复` })
      } else {
        seenYears.add(y)
      }
      const rowTag = `${tag}${typeof y === 'number' && Number.isFinite(y) ? `（${y} 年）` : ''}`
      if (isGlobal) {
        if (
          (row.approvedCount !== undefined && row.approvedCount !== null) ||
          (row.approvedGw !== undefined && row.approvedGw !== null)
        ) {
          errors.push({
            scope,
            kind: 'forecast',
            rid,
            field: 'approvedCount',
            message: `${rowTag}：全球口径禁止填写核准字段`,
          })
        }
      } else {
        addNumError(scope, 'forecast', rid, 'approvedCount', rowTag, '新核准台数', row.approvedCount, true)
        addNumError(scope, 'forecast', rid, 'approvedGw', rowTag, '新核准装机容量', row.approvedGw, false)
      }
      addNumError(scope, 'forecast', rid, 'startCount', rowTag, '新开工台数', row.startCount, true)
      addNumError(scope, 'forecast', rid, 'startGw', rowTag, '新开工装机容量', row.startGw, false)
      addNumError(scope, 'forecast', rid, 'commissionCount', rowTag, '商运投产台数', row.commissionCount, true)
      addNumError(scope, 'forecast', rid, 'commissionGw', rowTag, '商运投产装机容量', row.commissionGw, false)
      if (row.missingReason !== undefined && row.missingReason !== null) {
        if (typeof row.missingReason !== 'string') {
          errors.push({ scope, kind: 'forecast', rid, field: 'text', message: `${rowTag}：备注需为文本` })
        } else if (row.missingReason.length > PLAN_TEXT_MAX) {
          errors.push({
            scope,
            kind: 'forecast',
            rid,
            field: 'text',
            message: `${rowTag}：备注超过 ${PLAN_TEXT_MAX} 字符（当前 ${row.missingReason.length} 字符）`,
          })
        }
      }
    })

    if (isGlobal) {
      if (Array.isArray(group.approvalHistory) && (group.approvalHistory as unknown[]).length > 0) {
        errors.push({
          scope,
          kind: 'approval',
          rid: '',
          field: 'approvalHistory',
          message: '全球口径禁止携带历史核准记录（approvalHistory）',
        })
      }
      continue
    }
    const history = Array.isArray(group.approvalHistory)
      ? (group.approvalHistory as Array<Record<string, unknown>>)
      : []
    const seenApprovalYears = new Set<number>()
    history.forEach((rec) => {
      const rid = textOf(rec._rid)
      const tag = `${PLAN_SCOPE_SHORT[scope]}·核准行`
      const y = rec.year
      if (typeof y !== 'number' || !Number.isFinite(y) || !Number.isInteger(y)) {
        errors.push({ scope, kind: 'approval', rid, field: 'year', message: `${tag}：年份需为整数（1900–2150）` })
      } else if (y < PLAN_MIN_YEAR || y > PLAN_MAX_YEAR) {
        errors.push({ scope, kind: 'approval', rid, field: 'year', message: `${tag}（${y}）：年份超出范围 1900–2150` })
      } else if (y > cutoffYear) {
        errors.push({
          scope,
          kind: 'approval',
          rid,
          field: 'year',
          message: `${tag}：历史核准年份 ${y} 不得晚于实绩截止年 ${cutoffYear}`,
        })
      } else if (seenApprovalYears.has(y)) {
        errors.push({ scope, kind: 'approval', rid, field: 'year', message: `${tag}：历史核准年份 ${y} 重复` })
      } else {
        seenApprovalYears.add(y)
      }
      const rowTag = `${tag}${typeof y === 'number' && Number.isFinite(y) ? `（${y} 年）` : ''}`
      addNumError(scope, 'approval', rid, 'approvedCount', rowTag, '核准台数', rec.approvedCount, true)
      addNumError(scope, 'approval', rid, 'approvedGw', rowTag, '核准装机容量', rec.approvedGw, false)
      if (rec.note !== undefined && rec.note !== null) {
        if (typeof rec.note !== 'string') {
          errors.push({ scope, kind: 'approval', rid, field: 'text', message: `${rowTag}：核准备注需为文本` })
        } else if (rec.note.length > PLAN_TEXT_MAX) {
          errors.push({
            scope,
            kind: 'approval',
            rid,
            field: 'text',
            message: `${rowTag}：核准备注超过 ${PLAN_TEXT_MAX} 字符（当前 ${rec.note.length} 字符）`,
          })
        }
      }
    })
  }
  return errors
}

/** 保存 / 发布前剥离前端行标识 _rid；全球口径同时移除 approvalHistory */
function stripPlanMeta(items: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  return items.map((group) => {
    const copy: Record<string, unknown> = { ...group }
    if (Array.isArray(copy.years)) {
      copy.years = (copy.years as Array<Record<string, unknown>>).map((row) => {
        const next = { ...row }
        delete next._rid
        return next
      })
    }
    if (textOf(copy.id) === 'global') {
      delete copy.approvalHistory
    } else if (Array.isArray(copy.approvalHistory)) {
      copy.approvalHistory = (copy.approvalHistory as Array<Record<string, unknown>>).map((row) => {
        const next = { ...row }
        delete next._rid
        return next
      })
    }
    return copy
  })
}

function PlanNumInput({
  value,
  onChange,
  ariaLabel,
  integer = false,
  error = false,
  title,
  className = 'num',
}: {
  value: number | null
  onChange: (value: number | null) => void
  ariaLabel: string
  integer?: boolean
  error?: boolean
  title?: string
  className?: string
}) {
  const [text, setText] = useState(
    value === null || value === undefined ? '' : Number.isFinite(value) ? String(value) : '',
  )
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (focused) return
    if (typeof value === 'number' && !Number.isFinite(value)) return
    setText(value === null || value === undefined ? '' : String(value))
  }, [value, focused])
  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      className={`adm-plan-input ${className} ${error ? 'is-error' : ''}`}
      value={text}
      aria-label={ariaLabel}
      aria-invalid={error || undefined}
      title={title}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        const raw = e.target.value
        setText(raw)
        const trimmed = raw.trim()
        if (trimmed === '') {
          onChange(null)
          return
        }
        const n = Number(trimmed)
        onChange(Number.isFinite(n) ? n : NaN)
      }}
    />
  )
}

function PlansWorkbench({
  catalog,
  published,
  schema,
  scope,
  onScopeChange,
  onChange,
  errors,
  isExample,
}: {
  catalog: Array<Record<string, unknown>>
  published: Array<Record<string, unknown>>
  schema?: AdminCatalogResponse['plansSchema']
  scope: PlanScopeKey
  onScopeChange: (scope: PlanScopeKey) => void
  onChange: (items: Array<Record<string, unknown>>) => void
  errors: PlanFieldError[]
  isExample: boolean
}) {
  const [query, setQuery] = useState('')
  const [kindFilter, setKindFilter] = useState<'all' | PlanRowKind>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'actual' | 'forecast' | 'draft'>('all')
  const [yearFrom, setYearFrom] = useState('')
  const [yearTo, setYearTo] = useState('')
  const [sortKey, setSortKey] = useState<PlanSortKey>('year')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    setQuery('')
    setKindFilter('all')
    setStatusFilter('all')
    setYearFrom('')
    setYearTo('')
    setSortKey('year')
    setSortDir('asc')
    setNotice('')
  }, [scope])

  const cutoffYear = schema?.cutoffYear ?? new Date().getFullYear()
  const isGlobal = scope === 'global'
  const group = catalog.find((g) => textOf(g.id) === scope)
  const allRows = planRowsOf(scope, group)
  const pubRows = planRowsOf(
    scope,
    published.find((g) => textOf(g.id) === scope),
  )
  const pubForecast = new Map<number, PlanRowView>()
  const pubApproval = new Map<number, PlanRowView>()
  for (const r of pubRows) {
    if (typeof r.year !== 'number' || !Number.isFinite(r.year)) continue
    if (r.kind === 'forecast') pubForecast.set(r.year, r)
    else pubApproval.set(r.year, r)
  }
  const nz = (v: number | null) => (v === null || v === undefined ? 0 : v)
  const rowChanged = (r: PlanRowView): boolean => {
    if (typeof r.year !== 'number' || !Number.isFinite(r.year)) return true
    const pub = r.kind === 'forecast' ? pubForecast.get(r.year) : pubApproval.get(r.year)
    if (!pub) return true
    if (r.kind === 'forecast') {
      if (nz(r.startCount) !== nz(pub.startCount)) return true
      if (nz(r.startGw) !== nz(pub.startGw)) return true
      if (nz(r.commissionCount) !== nz(pub.commissionCount)) return true
      if (nz(r.commissionGw) !== nz(pub.commissionGw)) return true
      if (!isGlobal) {
        if (nz(r.approvedCount) !== nz(pub.approvedCount)) return true
        if (nz(r.approvedGw) !== nz(pub.approvedGw)) return true
      }
      return r.text !== pub.text
    }
    return (
      nz(r.approvedCount) !== nz(pub.approvedCount) ||
      nz(r.approvedGw) !== nz(pub.approvedGw) ||
      r.text !== pub.text
    )
  }
  const statusOf = (r: PlanRowView): 'draft' | 'actual' | 'forecast' => {
    if (rowChanged(r)) return 'draft'
    return r.kind === 'approval' ? 'actual' : 'forecast'
  }

  const fromRaw = yearFrom.trim() === '' ? null : Number(yearFrom)
  const toRaw = yearTo.trim() === '' ? null : Number(yearTo)
  const validFrom = fromRaw !== null && Number.isFinite(fromRaw) ? fromRaw : null
  const validTo = toRaw !== null && Number.isFinite(toRaw) ? toRaw : null
  const q = query.trim().toLowerCase()
  const filteredRows = allRows.filter((r) => {
    if (isGlobal && r.kind === 'approval') return false
    if (kindFilter !== 'all' && r.kind !== kindFilter) return false
    const status = statusOf(r)
    if (statusFilter !== 'all' && status !== statusFilter) return false
    if (validFrom !== null && (r.year === null || !Number.isFinite(r.year) || r.year < validFrom)) return false
    if (validTo !== null && (r.year === null || !Number.isFinite(r.year) || r.year > validTo)) return false
    if (q) {
      const kindText = r.kind === 'forecast' ? '规划预测 forecast' : '历史核准 approval'
      const statusText = status === 'draft' ? '草稿待发' : status === 'actual' ? '历史实绩' : '规划预测'
      const hay = `${r.year ?? ''} ${kindText} ${r.text} ${statusText}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  const sortValue = (r: PlanRowView, key: PlanSortKey): number | null => {
    const v = r[key]
    return typeof v === 'number' && Number.isFinite(v) ? v : null
  }
  const sortedRows = [...filteredRows].sort((a, b) => {
    const av = sortValue(a, sortKey)
    const bv = sortValue(b, sortKey)
    if (av === null && bv === null) {
      // 继续按年份 / 类型稳定排序
    } else if (av === null) {
      return 1
    } else if (bv === null) {
      return -1
    } else if (av !== bv) {
      return sortDir === 'asc' ? av - bv : bv - av
    }
    const ay = a.year !== null && Number.isFinite(a.year) ? a.year : Number.MAX_SAFE_INTEGER
    const by = b.year !== null && Number.isFinite(b.year) ? b.year : Number.MAX_SAFE_INTEGER
    if (ay !== by) return ay - by
    if (a.kind !== b.kind) return a.kind === 'forecast' ? -1 : 1
    return a.rid.localeCompare(b.rid)
  })

  const toggleSort = (key: PlanSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir('asc')
    }
  }
  const sortArrow = (key: PlanSortKey) => (sortKey === key ? (sortDir === 'asc' ? '↑' : '↓') : '↕')
  const ariaSort = (key: PlanSortKey): 'ascending' | 'descending' | 'none' =>
    sortKey === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'

  const addSafe = (v: number | null) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const sums = filteredRows.reduce(
    (acc, r) => {
      if (r.kind === 'forecast') acc.forecast += 1
      else acc.approval += 1
      if (statusOf(r) === 'draft') acc.draft += 1
      if (r.kind === 'approval' || r.kind === 'forecast') {
        acc.approvedCount += addSafe(r.approvedCount)
        acc.approvedGw += addSafe(r.approvedGw)
      }
      if (r.kind === 'forecast') {
        acc.startCount += addSafe(r.startCount)
        acc.startGw += addSafe(r.startGw)
        acc.commissionCount += addSafe(r.commissionCount)
        acc.commissionGw += addSafe(r.commissionGw)
      }
      return acc
    },
    {
      forecast: 0,
      approval: 0,
      draft: 0,
      approvedCount: 0,
      approvedGw: 0,
      startCount: 0,
      startGw: 0,
      commissionCount: 0,
      commissionGw: 0,
    },
  )
  const fmtCount = (n: number) => String(Math.round(n))
  const fmtGw = (n: number) => String(Math.round(n * 100) / 100)

  const currentKeys = new Set(allRows.map((r) => `${r.kind}:${r.year}`))
  const hasRemoved = pubRows.some((r) => !currentKeys.has(`${r.kind}:${r.year}`))
  const draftRowCount = allRows.filter((r) => rowChanged(r)).length
  const scopeHasDraft = draftRowCount > 0 || hasRemoved
  const forecastTotal = allRows.filter((r) => r.kind === 'forecast').length
  const approvalTotal = allRows.filter((r) => r.kind === 'approval').length

  const scopeErrors = errors.filter((e) => e.scope === scope)
  const otherErrorCount = errors.length - scopeErrors.length
  const errorOf = (kind: PlanRowKind, rid: string, field: string): string | undefined =>
    scopeErrors.find((e) => e.kind === kind && e.rid === rid && e.field === field)?.message

  const updateGroup = (updater: (group: Record<string, unknown>) => Record<string, unknown>) => {
    onChange(catalog.map((g) => (textOf(g.id) === scope ? updater(g) : g)))
  }
  const updateForecast = (rid: string, patch: Record<string, unknown>) => {
    updateGroup((g) => {
      const years = Array.isArray(g.years) ? (g.years as Array<Record<string, unknown>>) : []
      return {
        ...g,
        years: years.map((row) => (textOf(row._rid) === rid ? { ...row, ...patch } : row)),
      }
    })
  }
  const updateApproval = (rid: string, patch: Record<string, unknown>) => {
    if (isGlobal) return
    updateGroup((g) => {
      const history = Array.isArray(g.approvalHistory)
        ? (g.approvalHistory as Array<Record<string, unknown>>)
        : []
      return {
        ...g,
        approvalHistory: history.map((row) => (textOf(row._rid) === rid ? { ...row, ...patch } : row)),
      }
    })
  }
  const resetFilters = () => {
    setQuery('')
    setKindFilter('all')
    setStatusFilter('all')
    setYearFrom('')
    setYearTo('')
  }
  const addForecastRow = () => {
    const used = new Set(
      allRows
        .filter(
          (r) => r.kind === 'forecast' && typeof r.year === 'number' && Number.isInteger(r.year),
        )
        .map((r) => r.year as number),
    )
    let year = used.size ? Math.max(...Array.from(used)) + 1 : cutoffYear + 1
    if (year > PLAN_MAX_YEAR) {
      year = cutoffYear + 1
      while (used.has(year) && year <= PLAN_MAX_YEAR) year++
    }
    if (year > PLAN_MAX_YEAR) {
      setNotice('可用年份已用尽（1900–2150），无法新增预测行。')
      return
    }
    const row: Record<string, unknown> = {
      _rid: nextPlanRid('f'),
      year,
      ...(isGlobal ? {} : { approvedCount: 0, approvedGw: 0 }),
      startCount: 0,
      startGw: 0,
      commissionCount: 0,
      commissionGw: 0,
      missingReason: '',
    }
    updateGroup((g) => ({
      ...g,
      years: [...(Array.isArray(g.years) ? (g.years as Array<Record<string, unknown>>) : []), row],
    }))
    resetFilters()
    setNotice(`已新增 ${year} 年预测行（草稿未保存），请填写数值后点击「保存草稿」或「发布新批次」。`)
  }
  const addApprovalRow = () => {
    if (isGlobal) return
    const used = new Set(
      allRows
        .filter(
          (r) => r.kind === 'approval' && typeof r.year === 'number' && Number.isInteger(r.year),
        )
        .map((r) => r.year as number),
    )
    let year = -1
    for (let i = 4; i >= 0; i--) {
      const y = cutoffYear - i
      if (y >= PLAN_MIN_YEAR && !used.has(y)) {
        year = y
        break
      }
    }
    if (year < 0) {
      for (let y = cutoffYear - 5; y >= PLAN_MIN_YEAR; y--) {
        if (!used.has(y)) {
          year = y
          break
        }
      }
    }
    if (year < 0) {
      setNotice(`1900–${cutoffYear} 年已有核准记录，无法再新增核准行。`)
      return
    }
    const row: Record<string, unknown> = {
      _rid: nextPlanRid('a'),
      year,
      approvedCount: 0,
      approvedGw: 0,
      note: isExample ? '示例占位，非真实历史核准' : '',
    }
    updateGroup((g) => ({
      ...g,
      approvalHistory: [
        ...(Array.isArray(g.approvalHistory)
          ? (g.approvalHistory as Array<Record<string, unknown>>)
          : []),
        row,
      ],
    }))
    resetFilters()
    setNotice(`已新增 ${year} 年历史核准行（草稿未保存），年份不得晚于实绩截止年 ${cutoffYear}。`)
  }
  const deleteRow = (row: PlanRowView) => {
    if (row.kind === 'forecast') {
      updateGroup((g) => ({
        ...g,
        years: (Array.isArray(g.years) ? (g.years as Array<Record<string, unknown>>) : []).filter(
          (r) => textOf(r._rid) !== row.rid,
        ),
      }))
    } else {
      if (isGlobal) return
      updateGroup((g) => ({
        ...g,
        approvalHistory: (Array.isArray(g.approvalHistory)
          ? (g.approvalHistory as Array<Record<string, unknown>>)
          : []
        ).filter((r) => textOf(r._rid) !== row.rid),
      }))
    }
    setNotice(`已删除 ${row.year ?? '—'} 年${row.kind === 'forecast' ? '预测' : '历史核准'}行（草稿未保存）。`)
  }
  const clearFilters = () => {
    resetFilters()
    setSortKey('year')
    setSortDir('asc')
  }

  const scopeCount = (s: PlanScopeKey) =>
    planRowsOf(s, catalog.find((g) => textOf(g.id) === s)).length
  const colDesc = (name: string) => schema?.byScope[scope].find((c) => c.name === name)?.description

  const numCell = (row: PlanRowView, field: PlanSortKey, label: string, integer: boolean) => {
    const err = errorOf(row.kind, row.rid, field)
    return (
      <td className="adm-plan-num-cell">
        <PlanNumInput
          value={row[field]}
          integer={integer}
          error={Boolean(err)}
          title={err}
          ariaLabel={`${row.year ?? ''} 年${label}`}
          onChange={(v) => {
            if (row.kind === 'approval') updateApproval(row.rid, { [field]: v })
            else updateForecast(row.rid, { [field]: v })
          }}
        />
      </td>
    )
  }

  return (
    <div style={{ marginTop: 12 }}>
      <div className="adm-plan-tabs" role="tablist" aria-label="规划口径分组">
        {PLAN_SCOPE_KEYS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={scope === s}
            className={`adm-plan-tab ${scope === s ? 'active' : ''}`}
            onClick={() => onScopeChange(s)}
          >
            {PLAN_TABLE_TITLES[s]}
            <small>{scopeCount(s)} 行</small>
          </button>
        ))}
      </div>

      <div className="adm-plan-head">
        <div style={{ minWidth: 0 }}>
          <h3 className="adm-plan-title">{PLAN_TABLE_TITLES[scope]}</h3>
          <p className="adm-plan-sub">
            {PLAN_TABLE_SCOPES[scope]} · 实绩截止 {cutoffYear} 年 · 覆盖 {cutoffYear - 4}–{cutoffYear + 5}{' '}
            年（近 5 年 + 未来 5 年） · 共 {allRows.length} 行（规划预测 {forecastTotal} 行
            {isGlobal ? '' : ` / 历史核准 ${approvalTotal} 行`}）
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className={scopeHasDraft ? 'adm-tag adm-tag-amber' : 'adm-tag adm-tag-green'}>
            {scopeHasDraft ? `草稿待发 · ${draftRowCount} 行有改动${hasRemoved ? '（含删除）' : ''}` : '已发布同步'}
          </span>
          <span className="adm-tag adm-tag-gray">实绩截止 {cutoffYear}</span>
        </div>
      </div>

      <div className="adm-plan-toolbar">
        <label className="field">
          关键词（年份 / 备注 / 类型）
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isGlobal
                ? '如 2028、示例、草稿待发'
                : '如 2028、示例、approval、草稿待发'
            }
          />
        </label>
        <label className="field">
          数据类型
          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as 'all' | PlanRowKind)}
          >
            <option value="all">全部类型</option>
            <option value="forecast">规划预测</option>
            {!isGlobal && <option value="approval">历史核准</option>}
          </select>
        </label>
        <label className="field">
          数据状态
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'actual' | 'forecast' | 'draft')
            }
          >
            <option value="all">全部状态</option>
            <option value="actual">历史实绩</option>
            <option value="forecast">规划预测</option>
            <option value="draft">草稿待发</option>
          </select>
        </label>
        <label className="field">
          起始年份
          <input
            type="number"
            inputMode="numeric"
            value={yearFrom}
            onChange={(e) => setYearFrom(e.target.value)}
            placeholder={`如 ${cutoffYear - 4}`}
            min={PLAN_MIN_YEAR}
            max={PLAN_MAX_YEAR}
          />
        </label>
        <label className="field">
          截止年份
          <input
            type="number"
            inputMode="numeric"
            value={yearTo}
            onChange={(e) => setYearTo(e.target.value)}
            placeholder={`如 ${cutoffYear + 5}`}
            min={PLAN_MIN_YEAR}
            max={PLAN_MAX_YEAR}
          />
        </label>
        <div className="adm-plan-toolbar-actions">
          <button type="button" className="btn btn-outline" onClick={clearFilters}>
            清空筛选
          </button>
        </div>
      </div>

      <div className="adm-plan-addbar">
        <button type="button" className="btn btn-outline" onClick={addForecastRow}>
          ＋ 新增预测行
        </button>
        {!isGlobal && (
          <button type="button" className="btn btn-outline" onClick={addApprovalRow}>
            ＋ 新增核准行
          </button>
        )}
        <span className="hint" style={{ margin: 0 }}>
          直接修改单元格后点击上方「保存草稿」（不改前台）或「发布新批次」（生效并记入批次历史）
        </span>
      </div>

      {notice && (
        <p className="hint" role="status" style={{ margin: '0 0 8px', color: '#1f5fbf' }}>
          {notice}
        </p>
      )}

      <div className="adm-plan-stats" aria-label="规划台账统计汇总">
        <div className="adm-plan-stat">
          <span>筛选结果</span>
          <strong>
            {filteredRows.length} / {allRows.length} 行
          </strong>
        </div>
        <div className="adm-plan-stat">
          <span>规划预测</span>
          <strong>{sums.forecast} 行</strong>
        </div>
        {!isGlobal && (
          <div className="adm-plan-stat">
            <span>历史核准</span>
            <strong>{sums.approval} 行</strong>
          </div>
        )}
        <div className="adm-plan-stat">
          <span>草稿待发</span>
          <strong>{sums.draft} 行</strong>
        </div>
        {!isGlobal && (
          <div className="adm-plan-stat">
            <span>新核准合计（筛选结果）</span>
            <strong>
              {fmtCount(sums.approvedCount)} 台 / {fmtGw(sums.approvedGw)} GW
            </strong>
          </div>
        )}
        <div className="adm-plan-stat">
          <span>新开工合计（筛选结果）</span>
          <strong>
            {fmtCount(sums.startCount)} 台 / {fmtGw(sums.startGw)} GW
          </strong>
        </div>
        <div className="adm-plan-stat">
          <span>商运投产合计（筛选结果）</span>
          <strong>
            {fmtCount(sums.commissionCount)} 台 / {fmtGw(sums.commissionGw)} GW
          </strong>
        </div>
      </div>

      {scopeErrors.length > 0 && (
        <div className="adm-plan-errors" role="alert">
          <strong>当前分组有 {scopeErrors.length} 项校验问题，需修正后才能保存草稿或发布：</strong>
          <ul>
            {scopeErrors.slice(0, 6).map((e, i) => (
              <li key={`${e.kind}-${e.rid}-${e.field}-${i}`}>{e.message}</li>
            ))}
            {scopeErrors.length > 6 && <li>…另有 {scopeErrors.length - 6} 项，请查看标红单元格</li>}
          </ul>
          {otherErrorCount > 0 && (
            <div>其他分组还有 {otherErrorCount} 项校验问题，切换分组页签可查看。</div>
          )}
        </div>
      )}
      {scopeErrors.length === 0 && otherErrorCount > 0 && (
        <p className="hint" role="status" style={{ margin: '0 0 8px', color: '#b42318' }}>
          其他分组还有 {otherErrorCount} 项校验问题，保存 / 发布前请切换分组页签修正。
        </p>
      )}

      <div className="adm-plan-table-wrap">
        <table
          className={`adm-plan-table ${isGlobal ? '' : 'is-wide'}`}
          aria-label={PLAN_TABLE_TITLES[scope]}
        >
          <thead>
            <tr>
              <th aria-sort={ariaSort('year')}>
                <button
                  type="button"
                  className={`adm-plan-sort ${sortKey === 'year' ? 'is-active' : ''}`}
                  onClick={() => toggleSort('year')}
                  title={colDesc('year')}
                >
                  年份 <span className="adm-plan-sort-arrow">{sortArrow('year')}</span>
                </button>
              </th>
              <th>数据类型</th>
              <th>数据状态</th>
              {!isGlobal && (
                <>
                  <th aria-sort={ariaSort('approvedCount')}>
                    <button
                      type="button"
                      className={`adm-plan-sort ${sortKey === 'approvedCount' ? 'is-active' : ''}`}
                      onClick={() => toggleSort('approvedCount')}
                      title={colDesc('approvedCount')}
                    >
                      新核准台数（台） <span className="adm-plan-sort-arrow">{sortArrow('approvedCount')}</span>
                    </button>
                  </th>
                  <th aria-sort={ariaSort('approvedGw')}>
                    <button
                      type="button"
                      className={`adm-plan-sort ${sortKey === 'approvedGw' ? 'is-active' : ''}`}
                      onClick={() => toggleSort('approvedGw')}
                      title={colDesc('approvedGw')}
                    >
                      新核准装机（GW） <span className="adm-plan-sort-arrow">{sortArrow('approvedGw')}</span>
                    </button>
                  </th>
                </>
              )}
              <th aria-sort={ariaSort('startCount')}>
                <button
                  type="button"
                  className={`adm-plan-sort ${sortKey === 'startCount' ? 'is-active' : ''}`}
                  onClick={() => toggleSort('startCount')}
                  title={colDesc('startCount')}
                >
                  新开工台数（台） <span className="adm-plan-sort-arrow">{sortArrow('startCount')}</span>
                </button>
              </th>
              <th aria-sort={ariaSort('startGw')}>
                <button
                  type="button"
                  className={`adm-plan-sort ${sortKey === 'startGw' ? 'is-active' : ''}`}
                  onClick={() => toggleSort('startGw')}
                  title={colDesc('startGw')}
                >
                  新开工装机（GW） <span className="adm-plan-sort-arrow">{sortArrow('startGw')}</span>
                </button>
              </th>
              <th aria-sort={ariaSort('commissionCount')}>
                <button
                  type="button"
                  className={`adm-plan-sort ${sortKey === 'commissionCount' ? 'is-active' : ''}`}
                  onClick={() => toggleSort('commissionCount')}
                  title={colDesc('commissionCount')}
                >
                  商运投产台数（台） <span className="adm-plan-sort-arrow">{sortArrow('commissionCount')}</span>
                </button>
              </th>
              <th aria-sort={ariaSort('commissionGw')}>
                <button
                  type="button"
                  className={`adm-plan-sort ${sortKey === 'commissionGw' ? 'is-active' : ''}`}
                  onClick={() => toggleSort('commissionGw')}
                  title={colDesc('commissionGw')}
                >
                  商运投产装机（GW） <span className="adm-plan-sort-arrow">{sortArrow('commissionGw')}</span>
                </button>
              </th>
              <th title={colDesc('missingReason')}>备注 / 缺失说明</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 && (
              <tr>
                <td colSpan={isGlobal ? 9 : 11} className="adm-plan-empty">
                  {allRows.length === 0
                    ? '该分组暂无数据行，可点击「＋ 新增预测行」开始维护（仅写入草稿，发布后生效）。'
                    : '当前筛选条件下无匹配行，可点击「清空筛选」查看全部。'}
                </td>
              </tr>
            )}
            {sortedRows.map((row) => {
              const status = statusOf(row)
              const isApproval = row.kind === 'approval'
              const rowDraft = status === 'draft'
              const yearErr = errorOf(row.kind, row.rid, 'year')
              const textErr = errorOf(row.kind, row.rid, 'text')
              const updateText = (value: string) => {
                if (isApproval) updateApproval(row.rid, { note: value })
                else updateForecast(row.rid, { missingReason: value })
              }
              return (
                <tr key={`${row.kind}-${row.rid}`} className={rowDraft ? 'is-draft' : ''}>
                  <td>
                    <PlanNumInput
                      value={row.year}
                      integer
                      className="year"
                      ariaLabel={`${isApproval ? '历史核准' : '预测'}年份`}
                      error={Boolean(yearErr)}
                      title={yearErr}
                      onChange={(v) => {
                        if (isApproval) updateApproval(row.rid, { year: v })
                        else updateForecast(row.rid, { year: v })
                      }}
                    />
                  </td>
                  <td>
                    <span className={`adm-tag ${isApproval ? 'adm-tag-blue' : 'adm-tag-green'}`}>
                      {isApproval ? '历史核准' : '规划预测'}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`adm-tag ${rowDraft ? 'adm-tag-amber' : status === 'actual' ? 'adm-tag-blue' : 'adm-tag-gray'}`}
                    >
                      {rowDraft ? '草稿待发' : status === 'actual' ? '历史实绩' : '规划预测'}
                    </span>
                  </td>
                  {!isGlobal && (
                    <>
                      {numCell(row, 'approvedCount', '新核准台数', true)}
                      {numCell(row, 'approvedGw', '新核准装机容量', false)}
                    </>
                  )}
                  {isApproval ? (
                    <>
                      <td className="adm-plan-na">—</td>
                      <td className="adm-plan-na">—</td>
                      <td className="adm-plan-na">—</td>
                      <td className="adm-plan-na">—</td>
                    </>
                  ) : (
                    <>
                      {numCell(row, 'startCount', '新开工台数', true)}
                      {numCell(row, 'startGw', '新开工装机容量', false)}
                      {numCell(row, 'commissionCount', '商运投产台数', true)}
                      {numCell(row, 'commissionGw', '商运投产装机容量', false)}
                    </>
                  )}
                  <td className="adm-plan-text-cell">
                    <input
                      className={`adm-plan-input text ${textErr ? 'is-error' : ''}`}
                      value={row.text}
                      onChange={(e) => updateText(e.target.value)}
                      aria-label={`${row.year ?? ''} 年${isApproval ? '核准备注' : '缺失说明'}`}
                      aria-invalid={Boolean(textErr) || undefined}
                      title={textErr}
                      placeholder={isApproval ? '核准备注（≤200 字）' : '缺数 / 口径备注（≤200 字）'}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn adm-btn-danger-outline"
                      onClick={() => deleteRow(row)}
                      aria-label={`删除 ${row.year ?? ''} 年${isApproval ? '历史核准' : '预测'}行`}
                    >
                      删除
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="adm-plan-legend">
        <span>排序：点击「年份」或数值列表头可切换升序 ↑ / 降序 ↓，空值始终排在末尾。</span>
        <span>数据状态：与已发布批次相比有改动或新增的行标记为「草稿待发」，其余按行类型显示「规划预测 / 历史实绩」。</span>
        {isGlobal && <span>全球口径不渲染任何核准 / 待开工储备列与核准行。</span>}
      </div>
    </div>
  )
}

function PlanSchemaPanel({
  schema,
}: {
  schema: NonNullable<AdminCatalogResponse['plansSchema']>
}) {
  const globalCols = schema.byScope.global
  const intlCols = schema.byScope.china
  const renderTable = (cols: typeof schema.byScope.global) => (
    <div className="adm-plan-schema-wrap">
      <table className="adm-plan-schema-table">
        <thead>
          <tr>
            <th>列名（表头）</th>
            <th>中文含义</th>
            <th>适用范围</th>
            <th>必填 / 选填</th>
            <th>单位</th>
            <th>填写说明</th>
          </tr>
        </thead>
        <tbody>
          {cols.map((c) => (
            <tr key={c.name}>
              <td>
                <code>{c.name}</code>
              </td>
              <td>{c.label}</td>
              <td>{c.scopeLabel}</td>
              <td>{c.required}</td>
              <td>{c.unit}</td>
              <td>{c.description}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  return (
    <div className="adm-panel" id="plan-schema">
      <div className="adm-panel-head">
        <div className="adm-head-left">
          <h3>规划数据列名说明（与后端表头 / Excel 模板同源）</h3>
          <span className="adm-tag adm-tag-blue">实绩截止 {schema.cutoffYear} 年</span>
          <span className="adm-tag adm-tag-gray">
            单文件上限 {Math.round(schema.maxFileBytes / 1024)} KB · 最多 {schema.maxRows} 行
          </span>
        </div>
      </div>
      <p className="adm-plan-schema-note">
        <strong>类型取值：</strong>
        <code>kind = forecast</code> 表示规划预测；<code>kind = approval</code>{' '}
        表示历史核准（仅中国 / 中广核，年份不得晚于实绩截止年 {schema.cutoffYear}
        ）。全球口径固定 7 列，严禁出现核准 / 待开工储备列；中国与中广核固定 9 列。Excel 模板默认导出 .xlsx（双
        Sheet：「数据」+「列名说明」），也可按需下载 CSV；导入仅读取第一个数据 Sheet。
      </p>
      <div className="adm-plan-schema-grid">
        <div className="adm-plan-schema-block">
          <h4>全球口径 · {globalCols.length} 列（不含核准与待开工储备）</h4>
          <p className="adm-plan-schema-note">
            实际表头：<code>{schema.headers.global.join(', ')}</code>
          </p>
          {renderTable(globalCols)}
        </div>
        <div className="adm-plan-schema-block">
          <h4>中国 / 中广核口径 · {intlCols.length} 列（含历史核准与规划预测）</h4>
          <p className="adm-plan-schema-note">
            中国表头：<code>{schema.headers.china.join(', ')}</code>；中广核表头：
            <code>{schema.headers.cgn.join(', ')}</code>
          </p>
          {renderTable(intlCols)}
        </div>
      </div>
    </div>
  )
}

function CatalogTab({ catalogKey, setMsg }: { catalogKey: CatalogKey; setMsg: SetMsg }) {
  const [data, setData] = useState<AdminCatalogResponse | null>(null)
  const [items, setItems] = useState<Array<Record<string, unknown>>>([])
  const [selectedId, setSelectedId] = useState('')
  const [planYear, setPlanYear] = useState('')
  const [metaBatch, setMetaBatch] = useState('')
  const [metaDataAsOf, setMetaDataAsOf] = useState('')
  const [metaSource, setMetaSource] = useState('')
  const [metaIsExample, setMetaIsExample] = useState(true)
  const [publishNote, setPublishNote] = useState('')
  const [batches, setBatches] = useState<CatalogBatchItem[]>([])
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)

  // CSV 导入抽屉（units / hualong / plans 支持；plans 按 global / china / cgn 分组独立导入）
  const [csvOpen, setCsvOpen] = useState(false)
  const [csvText, setCsvText] = useState('')
  const [csvResult, setCsvResult] = useState<CsvImportResponse | null>(null)
  const [csvScope, setCsvScope] = useState<'global' | 'china' | 'cgn'>('global')
  const [csvTemplateBusy, setCsvTemplateBusy] = useState(false)
  const [confirmBatchId, setConfirmBatchId] = useState('')
  // 发展规划高级表格：当前分组 + 已选择的本地 Excel 文件（base64）
  const [planScope, setPlanScope] = useState<PlanScopeKey>('global')
  const [uploadFile, setUploadFile] = useState<{ name: string; base64: string; type: string } | null>(
    null,
  )

  const applyCatalog = (r: AdminCatalogResponse, keep?: { id?: string; year?: string }) => {
    const source = r.draft ?? r.published
    const workingItems = source.items.map((it) => {
      if (catalogKey !== 'plans') return { ...it }
      const copy: Record<string, unknown> = { ...it }
      const years = Array.isArray(it.years) ? (it.years as Array<Record<string, unknown>>) : []
      copy.years = years.map((y) => ({ ...y, _rid: nextPlanRid('f') }))
      if (textOf(it.id) === 'global') {
        delete copy.approvalHistory
      } else {
        const history = Array.isArray(it.approvalHistory)
          ? (it.approvalHistory as Array<Record<string, unknown>>)
          : []
        copy.approvalHistory = history.map((rec) => ({ ...rec, _rid: nextPlanRid('a') }))
      }
      return copy
    })
    const firstId = workingItems[0] ? textOf(workingItems[0].id) : ''
    const keepId = keep?.id ?? ''
    const nextId = keepId && workingItems.some((it) => textOf(it.id) === keepId) ? keepId : firstId
    if (
      catalogKey === 'plans' &&
      (keepId === 'global' || keepId === 'china' || keepId === 'cgn')
    ) {
      setPlanScope(keepId)
      setCsvScope(keepId)
    }
    const selected = workingItems.find((it) => textOf(it.id) === nextId) || workingItems[0]
    const years = (selected?.years as Array<{ year?: unknown }> | undefined) || []
    const yearList = years.map((y) => textOf(y?.year))
    const keepYear = keep?.year ?? ''
    const nextYear = keepYear && yearList.includes(keepYear) ? keepYear : yearList[0] || ''
    const draftMeta = r.draft ? r.draft.meta : null
    const pubMeta = r.published.meta
    setData(r)
    setItems(workingItems)
    setSelectedId(nextId)
    setPlanYear(nextYear)
    if (draftMeta) {
      setMetaBatch(draftMeta.batch ?? '')
      setMetaDataAsOf(draftMeta.dataAsOf ?? '')
      setMetaSource(draftMeta.source ?? '')
      setMetaIsExample(Boolean(draftMeta.isExample))
    } else {
      const baseBatch = pubMeta.batch ? pubMeta.batch.replace(/(?:-DRAFT)+$/, '') : ''
      setMetaBatch(baseBatch ? `${baseBatch}-DRAFT` : '')
      setMetaDataAsOf(pubMeta.dataAsOf ?? '')
      setMetaSource(pubMeta.source ?? '')
      setMetaIsExample(pubMeta.isExample ?? true)
    }
  }

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([client.adminCatalog(catalogKey), client.adminCatalogBatches(catalogKey)])
      .then(([cat, batchRes]) => {
        if (cancelled) return
        applyCatalog(cat)
        setBatches(batchRes.items)
      })
      .catch((e: Error) => {
        if (!cancelled) setMsg(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const reload = (keep: { id?: string; year?: string }) =>
    Promise.all([client.adminCatalog(catalogKey), client.adminCatalogBatches(catalogKey)]).then(([cat, batchRes]) => {
      applyCatalog(cat, keep)
      setBatches(batchRes.items)
    })

  const keepState = () => ({
    id: catalogKey === 'plans' ? planScope : selectedId,
    year: planYear,
  })

  const load = () => {
    if (loading || working) return
    setMsg('')
    setLoading(true)
    reload(keepState())
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setLoading(false))
  }

  const metaPayload = () => {
    const meta: { batch?: string; dataAsOf?: string; source?: string; isExample?: boolean } = {
      isExample: metaIsExample,
    }
    if (metaBatch.trim()) meta.batch = metaBatch.trim()
    if (metaDataAsOf.trim()) meta.dataAsOf = metaDataAsOf.trim()
    if (metaSource.trim()) meta.source = metaSource.trim()
    return meta
  }

  const planSchema = catalogKey === 'plans' ? data?.plansSchema : undefined
  const planCutoffYear = planSchema?.cutoffYear ?? new Date().getFullYear()
  const planErrors =
    catalogKey === 'plans' && data ? collectPlanErrors(items, planCutoffYear) : []

  const saveDraft = () => {
    if (working) return
    if (catalogKey === 'plans') {
      const errs = collectPlanErrors(items, planCutoffYear)
      if (errs.length) {
        setMsg(
          `规划数据校验未通过（共 ${errs.length} 项）：${errs[0].message}${errs.length > 1 ? ' 等' : ''}。请先在高级表格中修正标红单元格。`,
        )
        return
      }
    }
    const payloadItems = catalogKey === 'plans' ? stripPlanMeta(items) : items
    setWorking(true)
    setMsg('')
    client
      .adminSaveCatalogDraft(catalogKey, payloadItems, metaPayload())
      .then((r) => {
        setMsg(`草稿已保存（批次 ${r.meta.batch ?? '—'}）。保存草稿不替换前台，发布后才替换前台。`)
        return reload(keepState())
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setWorking(false))
  }

  const publish = () => {
    if (working) return
    if (catalogKey === 'plans') {
      const errs = collectPlanErrors(items, planCutoffYear)
      if (errs.length) {
        setMsg(
          `规划数据校验未通过（共 ${errs.length} 项）：${errs[0].message}${errs.length > 1 ? ' 等' : ''}。请先在高级表格中修正标红单元格后再发布。`,
        )
        return
      }
    }
    const payloadItems = catalogKey === 'plans' ? stripPlanMeta(items) : items
    setWorking(true)
    setMsg('')
    const note = publishNote.trim() || undefined
    client
      .adminSaveCatalogDraft(catalogKey, payloadItems, metaPayload())
      .then(() => client.adminPublishCatalog(catalogKey, note))
      .then((r) => {
        setMsg(`已发布新批次（${r.meta.batch ?? '—'}），前台已替换为本次发布内容。`)
        setPublishNote('')
        return reload(keepState())
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setWorking(false))
  }

  const importCsv = () => {
    if (working || (catalogKey !== 'units' && catalogKey !== 'hualong' && catalogKey !== 'plans')) return
    const isPlans = catalogKey === 'plans'
    if (isPlans && uploadFile) {
      setWorking(true)
      setMsg('')
      setCsvResult(null)
      const scopeLabel = PLAN_SCOPE_SHORT[csvScope]
      const meta = metaPayload()
      const fileName = uploadFile.name
      client
        .adminImportPlansFile(csvScope, uploadFile, meta)
        .then((res) => {
          setCsvResult(res)
          const fmt = (res.format || '').toUpperCase() || 'Excel'
          setMsg(
            `规划 ${fmt}（${scopeLabel}）校验通过并已写入草稿：共解析 ${res.importedRows} 行（预测 ${res.forecastCount ?? 0} 行${csvScope === 'global' ? '' : `、历史核准 ${res.approvalCount ?? 0} 行`}）${res.fileName || fileName ? `，文件 ${res.fileName || fileName}` : ''}；仅替换 ${scopeLabel} 分组。已切到对应高级表格预览，可直接继续编辑，确认无误后点击「发布新批次」生效。`,
          )
          setUploadFile(null)
          setCsvText('')
          setPlanScope(csvScope)
          return reload({ id: csvScope, year: planYear })
        })
        .catch((e: Error) => setMsg(e.message))
        .finally(() => setWorking(false))
      return
    }
    if (!csvText.trim()) {
      setMsg(
        isPlans
          ? '请先选择本地 .xlsx / .xls / .csv 文件、粘贴 CSV 文本或载入 CSV 模板'
          : '请先选择 CSV 文件、粘贴 CSV 文本或载入示例 CSV 模板',
      )
      return
    }
    setWorking(true)
    setMsg('')
    setCsvResult(null)
    const payload = isPlans ? { ...metaPayload(), scope: csvScope } : metaPayload()
    client
      .adminImportCsv(catalogKey, csvText, payload)
      .then((res) => {
        setCsvResult(res)
        if (isPlans) {
          const scopeLabel = PLAN_SCOPE_SHORT[csvScope]
          setMsg(
            `规划 CSV（${scopeLabel}）校验通过并已写入草稿：共解析 ${res.importedRows} 行（预测 ${res.forecastCount ?? 0} 行${csvScope === 'global' ? '' : `、历史核准 ${res.approvalCount ?? 0} 行`}）；仅替换 ${scopeLabel} 分组。草稿不影响前台，已切到对应高级表格预览，确认无误后点击「发布新批次」生效。`,
          )
          setCsvText('')
          setPlanScope(csvScope)
          return reload({ id: csvScope, year: planYear })
        }
        setMsg(
          `CSV 校验通过并已写入草稿：共解析 ${res.importedRows} 行（更新 ${res.updatedCount} 条、新增 ${res.addedCount} 条，当前目录共 ${res.totalCount} 条）。确认无误后点击「发布新批次」生效。`,
        )
        return reload(keepState())
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setWorking(false))
  }

  const loadPlansTemplate = () => {
    if (csvTemplateBusy) return
    setCsvTemplateBusy(true)
    setMsg('')
    client
      .adminPlansTemplateText(csvScope)
      .then((text) => {
        setCsvText(text)
        setUploadFile(null)
        setCsvResult(null)
        const scopeLabel = PLAN_SCOPE_SHORT[csvScope]
        setMsg(
          `已载入「${scopeLabel}」当前 CSV 模板文本，可编辑后点击「校验并写入草稿」；Excel（.xlsx）模板请点击「下载 Excel 模板（.xlsx）」。`,
        )
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setCsvTemplateBusy(false))
  }

  const activate = (batch: CatalogBatchItem) => {
    if (working) return
    setWorking(true)
    setMsg('')
    setConfirmBatchId('')
    client
      .adminActivateBatch(catalogKey, batch.id)
      .then((r) => {
        setMsg(`已切回批次 ${r.meta.batch ?? batch.batch}，前台已替换为该批次内容。`)
        return reload(keepState())
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setWorking(false))
  }

  const addNewItem = () => {
    if (catalogKey === 'plans') {
      setMsg('发展规划固定为 global / china / cgn 三组，请在左侧切换分组并按年份编辑')
      return
    }
    const id = `${catalogKey}-new-${Date.now().toString().slice(-4)}`
    let next: Record<string, unknown>
    if (catalogKey === 'units') {
      next = {
        id,
        name: `新示例机组 ${id.slice(-4)}`,
        country: '示例国·东海',
        status: 'under_construction',
        reactor: 'PWR',
        model: 'HPR1000',
        modelShort: 'HPR1000',
        capacityMw: 1200,
        startDate: '2025-01-01',
        fcdDate: '2025-01-01',
        firstGridDate: null,
        commercialDate: null,
        durationMonths: 24,
        durationKind: 'elapsed',
        lat: 28.0,
        lon: 121.0,
      }
    } else if (catalogKey === 'hualong') {
      next = {
        id,
        group: 'hpr20',
        name: `示例华龙新项目 ${id.slice(-4)}`,
        stage: '土建',
        completionPct: 25,
        attention: 'normal',
        attentionText: '正常',
        planDate: '2029-12-31',
        actualOrForecastDate: '2029-12-31',
        fcdMonth: 16,
        targetPct: 30,
        delayReason: '',
        recent: '核岛基础施工推进中',
        next: '核岛穹顶预制',
        risk: '',
      }
    } else {
      next = {
        id,
        unitName: `示例造价点 ${id.slice(-4)}`,
        group: '华龙示意 2.0',
        stage: '安装',
        approvedBudget: 200,
        investment: 205,
        overrunPct: 2,
        overcostPct: 2.5,
        investmentKind: 'forecast',
        series: 'forecast',
      }
    }
    setItems((prev) => [next, ...prev])
    setSelectedId(id)
    setMsg(`已新增草稿条目 ${id}，修改字段后请点击「保存草稿」或「发布新批次」`)
  }

  const onSelect = (id: string) => {
    setSelectedId(id)
    if (catalogKey === 'plans') {
      const group = items.find((item) => textOf(item.id) === id)
      const years = (group?.years as Array<{ year?: unknown }> | undefined) || []
      setPlanYear(years[0] ? textOf(years[0].year) : '')
    }
  }

  const publishedMeta: CatalogMeta | null = data ? data.published.meta : null
  const hasDraft = Boolean(data?.draft)
  const supportsCsv = catalogKey === 'units' || catalogKey === 'hualong' || catalogKey === 'plans'
  const csvLineCount = csvText.trim() ? Math.max(0, csvText.trim().split(/\r?\n/).filter((l) => l.trim()).length - 1) : 0
  const planScopeLabels: Record<'global' | 'china' | 'cgn', string> = {
    global: '全球（不含核准与待开工储备）',
    china: '中国（含历史核准与未来预测）',
    cgn: '中广核（含历史核准与未来预测）',
  }

  return (
    <>
      <div className="adm-panel">
        <div className="adm-panel-head">
          <div className="adm-head-left">
            <h3>{CATALOG_TITLES[catalogKey]} · 发布批次维护</h3>
            <span className={hasDraft ? 'adm-tag adm-tag-amber' : 'adm-tag adm-tag-green'}>
              {hasDraft ? '存在未发布草稿' : '前台已同步'}
            </span>
          </div>
          <button type="button" className="btn btn-outline" onClick={load} disabled={loading || working}>
            刷新状态
          </button>
        </div>

        {loading && !data && <p className="hint">正在读取目录…</p>}

        {data && publishedMeta && (
          <div className="adm-meta-strip">
            <span>
              <strong>已发布批次：</strong>
              <span className="adm-mono">{publishedMeta.batch ?? '—'}</span>
            </span>
            <span>
              <strong>数据日：</strong>
              <span className="adm-mono">{publishedMeta.dataAsOf ?? '—'}</span>
            </span>
            <span>
              <strong>来源：</strong>
              {publishedMeta.source ?? '—'}
            </span>
            <span>
              <strong>是否示例：</strong>
              {publishedMeta.isExample ? '是（示例数据）' : '否（正式数据）'}
            </span>
            <span>
              <strong>更新时间：</strong>
              <span className="adm-mono">{dateText(publishedMeta.updatedAt)}</span>
            </span>
            <span>
              <strong>更新人：</strong>
              <span className="adm-mono">{publishedMeta.updatedBy ?? '—'}</span>
            </span>
          </div>
        )}

        {data && (
          <>
            <div className="adm-meta-grid-4">
              <label className="field">
                草稿批次（batch）
                <input
                  value={metaBatch}
                  onChange={(e) => setMetaBatch(e.target.value)}
                  placeholder="留空由服务端默认补齐"
                />
              </label>
              <label className="field">
                数据日（dataAsOf）
                <input
                  value={metaDataAsOf}
                  onChange={(e) => setMetaDataAsOf(e.target.value)}
                  placeholder="例如 2026-12-18"
                />
              </label>
              <label className="field">
                来源（source）
                <input
                  value={metaSource}
                  onChange={(e) => setMetaSource(e.target.value)}
                  placeholder="例如 后台维护（示例）"
                />
              </label>
              <label className="field admin-check">
                是否示例（isExample）
                <span className="admin-check-row">
                  <input
                    type="checkbox"
                    checked={metaIsExample}
                    onChange={(e) => setMetaIsExample(e.target.checked)}
                  />
                  <span>{metaIsExample ? '是：示例数据' : '否：正式数据'}</span>
                </span>
              </label>
            </div>

            <div className="adm-batch-bar">
              <div className="adm-batch-left">
                <button type="button" className="btn btn-outline" onClick={saveDraft} disabled={working || loading}>
                  保存草稿
                </button>
                <button type="button" className="btn btn-primary" onClick={publish} disabled={working || loading}>
                  发布新批次
                </button>
                {supportsCsv && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ borderColor: '#1f5fbf', color: '#1f5fbf' }}
                    aria-expanded={csvOpen}
                    onClick={() => setCsvOpen((v) => !v)}
                  >
                    {csvOpen
                      ? catalogKey === 'plans'
                        ? '收起 Excel / CSV 导入抽屉 ↑'
                        : '收起 CSV 校验抽屉 ↑'
                      : catalogKey === 'plans'
                        ? 'Excel / CSV 导入与模板 ↑'
                        : '导入新版 CSV 校验 ↑'}
                  </button>
                )}
                <a href="#batch-history" style={{ color: '#1f5fbf', fontSize: 12.5, fontWeight: 650, marginLeft: 4 }}>
                  查看批次历史 ↓
                </a>
              </div>
              <input
                type="text"
                className="adm-note-input"
                value={publishNote}
                onChange={(e) => setPublishNote(e.target.value)}
                placeholder="发布备注（可选，写入批次历史）"
              />
            </div>

            {supportsCsv && csvOpen && (
              <div
                className="adm-csv-drawer"
                role="region"
                aria-label={catalogKey === 'plans' ? 'Excel / CSV 批量导入校验抽屉' : 'CSV 批量导入校验抽屉'}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ color: '#0b2545', fontSize: 13 }}>
                    {catalogKey === 'units'
                      ? '全球机组目录 · CSV 批量导入校验（按 id 增量更新/新增并写入草稿）'
                      : catalogKey === 'hualong'
                        ? '华龙项目群 · CSV 批量导入校验（按 id 增量更新/新增并写入草稿）'
                        : `发展规划 · ${planScopeLabels[csvScope]} Excel / CSV 模板与校验（只替换对应分组${csvScope === 'global' ? '预测' : '预测 / 历史核准'}并写入草稿）`}
                  </strong>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {catalogKey === 'plans' && (
                      <select
                        aria-label="规划口径分组"
                        value={csvScope}
                        onChange={(e) => {
                          const next = e.target.value as 'global' | 'china' | 'cgn'
                          setCsvScope(next)
                          setPlanScope(next)
                          setCsvResult(null)
                          setUploadFile(null)
                          setCsvText('')
                        }}
                        style={{ minWidth: 190 }}
                      >
                        <option value="global">global · 全球（无核准列）</option>
                        <option value="china">china · 中国（含核准）</option>
                        <option value="cgn">cgn · 中广核（含核准）</option>
                      </select>
                    )}
                    <label className="btn btn-outline" style={{ margin: 0 }}>
                      {catalogKey === 'plans' ? '选择本地 Excel / CSV 文件' : '选择本地 .csv 文件'}
                      <input
                        type="file"
                        accept={
                          catalogKey === 'plans'
                            ? '.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv'
                            : '.csv,text/csv'
                        }
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          const input = e.currentTarget
                          if (!f) return
                          if (catalogKey === 'plans') {
                            const lower = f.name.toLowerCase()
                            const extMatch = /\.([a-z0-9]+)$/.exec(lower)
                            const ext = extMatch ? extMatch[1] : ''
                            if (ext !== 'xlsx' && ext !== 'xls' && ext !== 'csv') {
                              setMsg('仅支持 .xlsx、.xls 与 .csv 文件，请重新选择')
                              input.value = ''
                              return
                            }
                            const maxBytes = data?.plansSchema?.maxFileBytes ?? 1_000_000
                            if (f.size > maxBytes) {
                              setMsg(
                                `文件大小超过上限 ${Math.round(maxBytes / 1024)} KB（当前 ${Math.max(1, Math.round(f.size / 1024))} KB），请拆分后重试`,
                              )
                              input.value = ''
                              return
                            }
                            if (ext === 'csv') {
                              const reader = new FileReader()
                              reader.onload = () => {
                                setCsvText(String(reader.result || ''))
                                setUploadFile(null)
                                setCsvResult(null)
                                setMsg(`已读取本地 CSV 文件 ${f.name}，可编辑文本后点击「校验并写入草稿」。`)
                              }
                              reader.onerror = () => setMsg('读取本地 CSV 文件失败，请重试')
                              reader.readAsText(f, 'utf-8')
                            } else {
                              const reader = new FileReader()
                              reader.onload = () => {
                                const result = String(reader.result || '')
                                const comma = result.indexOf(',')
                                const base64 = comma >= 0 ? result.slice(comma + 1) : ''
                                if (!base64) {
                                  setMsg('读取本地 Excel 文件失败，请重试')
                                  return
                                }
                                setUploadFile({ name: f.name, base64, type: f.type || '' })
                                setCsvResult(null)
                                setMsg(
                                  `已选择本地 Excel 文件 ${f.name}，点击「解析 Excel 并写入草稿」后校验并写入草稿（仅读取第一个数据 Sheet）。`,
                                )
                              }
                              reader.onerror = () => setMsg('读取本地 Excel 文件失败，请重试')
                              reader.readAsDataURL(f)
                            }
                            input.value = ''
                            return
                          }
                          const reader = new FileReader()
                          reader.onload = () => setCsvText(String(reader.result || ''))
                          reader.readAsText(f, 'utf-8')
                          input.value = ''
                        }}
                      />
                    </label>
                    {catalogKey === 'plans' ? (
                      <>
                        <a
                          className="btn btn-primary"
                          href={`/api/admin/catalog/plans/template?scope=${csvScope}`}
                          download={`plans-${csvScope}.xlsx`}
                          style={{ textDecoration: 'none' }}
                        >
                          下载 Excel 模板（.xlsx）
                        </a>
                        <a
                          className="btn btn-outline"
                          href={`/api/admin/catalog/plans/template?scope=${csvScope}&format=csv`}
                          download={`plans-${csvScope}.csv`}
                          style={{ textDecoration: 'none' }}
                        >
                          下载 CSV 模板
                        </a>
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={csvTemplateBusy}
                          onClick={loadPlansTemplate}
                        >
                          {csvTemplateBusy ? '载入中…' : '载入 CSV 模板文本'}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setCsvText(catalogKey === 'units' ? SAMPLE_UNITS_CSV : SAMPLE_HUALONG_CSV)}
                      >
                        载入示例 CSV 模板
                      </button>
                    )}
                  </div>
                </div>
                {catalogKey === 'plans' && uploadFile && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <span className="adm-plan-file-chip">
                      已选择 Excel 文件：{uploadFile.name}
                      <button
                        type="button"
                        onClick={() => setUploadFile(null)}
                        aria-label="移除已选择的 Excel 文件"
                      >
                        ×
                      </button>
                    </span>
                    <span className="hint" style={{ margin: 0 }}>
                      导入时优先使用此文件（仅读取第一个数据 Sheet）；移除后可改为粘贴 CSV 文本。
                    </span>
                  </div>
                )}
                <textarea
                  rows={catalogKey === 'plans' ? 9 : 6}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={
                    catalogKey === 'plans'
                      ? '粘贴含表头的 CSV 文本，或选择本地 .xlsx / .xls / .csv 文件 / 下载 Excel 模板编辑后回传。global 表头不含 approvedCount/approvedGw；china/cgn 另含 kind=approval 历史核准行；Excel 仅读取第一个数据 Sheet；导入仅写入草稿，不替换前台。'
                      : '粘贴含表头的 CSV 文本，或点击上方选择本地 .csv 文件 / 载入示例 CSV 模板…'
                  }
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {catalogKey === 'plans' && uploadFile ? (
                      <span className="adm-tag adm-tag-blue">待解析 Excel：{uploadFile.name}</span>
                    ) : (
                      <span className="adm-tag adm-tag-blue">待校验数据行：{csvLineCount} 条</span>
                    )}
                    {csvResult && (
                      <span className="adm-tag adm-tag-green">
                        ✓ 已写入草稿：导入 {csvResult.importedRows} 行 · 更新 {csvResult.updatedCount} · 新增{' '}
                        {csvResult.addedCount} · 总计 {csvResult.totalCount} 条
                        {csvResult.scope
                          ? ` · ${csvResult.scope}（${csvResult.format ? `${csvResult.format.toUpperCase()} ` : ''}预测 ${csvResult.forecastCount ?? 0} 行${csvResult.scope === 'global' ? '' : ` / 核准 ${csvResult.approvalCount ?? 0} 行`}）`
                          : ''}
                      </span>
                    )}
                  </div>
                  <button type="button" className="btn btn-primary" disabled={working} onClick={importCsv}>
                    {working
                      ? '校验写入中…'
                      : catalogKey === 'plans' && uploadFile
                        ? '解析 Excel 并写入草稿'
                        : '校验并写入草稿'}
                  </button>
                </div>
              </div>
            )}

            {catalogKey === 'plans' ? (
              <PlansWorkbench
                catalog={items}
                published={data.published.items}
                schema={data.plansSchema}
                scope={planScope}
                onScopeChange={(next) => {
                  setPlanScope(next)
                  setCsvScope(next)
                }}
                onChange={setItems}
                errors={planErrors}
                isExample={metaIsExample}
              />
            ) : (
              <CatalogEditor
                tab={catalogKey}
                catalog={items}
                selectedId={selectedId}
                planYear={planYear}
                onSelect={onSelect}
                onPlanYear={setPlanYear}
                onChange={setItems}
                onAddNew={addNewItem}
              />
            )}
          </>
        )}
      </div>

      {catalogKey === 'plans' && data?.plansSchema && <PlanSchemaPanel schema={data.plansSchema} />}

      {/* 批次历史表 */}
      <div className="adm-panel" id="batch-history">
        <div className="adm-panel-head">
          <h3>批次历史（最近 50 条，按时间倒序）</h3>
          <span className="hint" style={{ margin: 0 }}>
            支持一键回滚切回任一历史发布批次
          </span>
        </div>
        {batches.length === 0 ? (
          <p className="hint">暂无批次历史。</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="data admin-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>batch</th>
                  <th>动作</th>
                  <th>操作人</th>
                  <th>备注</th>
                  <th>数据日</th>
                  <th>类型</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="adm-mono">{dateText(b.at)}</td>
                    <td className="adm-mono" style={{ fontWeight: 650, color: '#0b2545' }}>
                      {b.batch}
                    </td>
                    <td>{actionLabel(b.action)}</td>
                    <td className="adm-mono">{b.by ?? '—'}</td>
                    <td className="admin-wrap-cell">{b.note ?? '—'}</td>
                    <td className="adm-mono">{b.dataAsOf ?? '—'}</td>
                    <td>
                      <span className={b.isExample ? 'adm-tag adm-tag-amber' : 'adm-tag adm-tag-green'}>
                        {b.isExample ? '示例' : '正式'}
                      </span>
                    </td>
                    <td>
                      {confirmBatchId === b.id ? (
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn adm-btn-danger"
                            disabled={working}
                            onClick={() => activate(b)}
                          >
                            确认切回
                          </button>
                          <button type="button" className="btn btn-outline" onClick={() => setConfirmBatchId('')}>
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={working}
                          onClick={() => setConfirmBatchId(b.id)}
                        >
                          切回此批次
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}

/* --------------------- 访问统计与实名审计看板 (AnalyticsTab) --------------------- */

const DEPT_COLORS = ['#0b2545', '#1f5fbf', '#1f7a4d', '#3d8fa8', '#8eabc8', '#c27d16']

function AnalyticsTab({ user, setMsg }: { user: SessionUser; setMsg: SetMsg }) {
  const [days, setDays] = useState<1 | 7 | 30 | 90>(7)
  const [data, setData] = useState<AdminAnalyticsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [sortBy, setSortBy] = useState<'pv' | 'dwell'>('pv')
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const [heatReadout, setHeatReadout] = useState('早会前（08:30–10:00）与周度盘点通常为局域网访问高峰')

  // Layer-2 实名访问明细（默认折叠，展开才触发带 includeDetails=1 的审计查询）
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [detailRoute, setDetailRoute] = useState('')
  const [detailSensitiveOnly, setDetailSensitiveOnly] = useState(false)
  const [detailQuery, setDetailQuery] = useState('')

  const fetchSummary = (targetDays: 1 | 7 | 30 | 90) => {
    setLoading(true)
    client
      .adminAnalytics({ days: targetDays, includeDetails: false })
      .then((res) => {
        setData(res)
        setDetailsOpen(false)
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchSummary(days)
  }, [days])

  const fetchDetails = (opts?: { route?: string; sensitiveOnly?: boolean; q?: string }) => {
    if (!data?.canViewDetails) return
    setDetailsLoading(true)
    setDetailsOpen(true)
    client
      .adminAnalytics({
        days,
        includeDetails: true,
        route: opts?.route ?? detailRoute,
        sensitiveOnly: opts?.sensitiveOnly ?? detailSensitiveOnly,
        q: opts?.q ?? detailQuery,
      })
      .then((res) => {
        setData(res)
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setDetailsLoading(false))
  }

  const exportBrief = () => {
    if (!data) return
    const lines = [
      '\uFEFF核电建设管理智库 · 访问统计脱敏简报',
      `统计周期,近 ${data.days} 天`,
      `独立访客 UV,${data.kpis.uv}`,
      `总浏览量 PV,${data.kpis.pv}`,
      `人均有效活跃停留,${formatDurationSec(data.kpis.avgActiveSeconds)}`,
      `最热业务模块,${data.kpis.topRouteLabel} (${data.kpis.topRouteSharePct}%)`,
      '',
      '页面路径,模块名称,浏览次数 PV,独立访客 UV,平均有效停留(秒)',
      ...data.pages.map((p) => `${p.route},${p.label},${p.pv},${p.uv},${p.avgActiveSeconds}`),
    ]
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `nuclear-portal-analytics-${data.days}d.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    setMsg(`已导出近 ${data.days} 天脱敏聚合统计简报（CSV）`)
  }

  if (loading && !data) {
    return (
      <div className="adm-panel">
        <p className="hint">正在读取访问统计数据…</p>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="adm-panel">
        <p className="hint">未能获取统计数据。</p>
      </div>
    )
  }

  // 1) Sparkline points for KPI 1 (UV) & mini bars for KPI 2 (PV)
  const series = data.series.length > 0 ? data.series : [{ date: '今日', pv: 0, uv: 0 }]
  const maxUvSeries = Math.max(1, ...series.map((s) => s.uv))
  const maxPvSeries = Math.max(1, ...series.map((s) => s.pv))
  const sparkPts = series
    .map((s, i) => {
      const x = series.length === 1 ? 56 : 4 + (i / (series.length - 1)) * 104
      const y = 34 - (s.uv / maxUvSeries) * 26
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  const sparkArea = `4,38 ${sparkPts} 108,38`
  const dwellRatio = Math.min(1, data.kpis.avgActiveSeconds / 360)
  const dwellArcLen = 88
  const dwellArcOffset = dwellArcLen * (1 - dwellRatio)

  // 2) Dual-Axis Combo Chart SVG geometry
  const cW = 760
  const cH = 264
  const padL = 48
  const padR = 46
  const padT = 22
  const padB = 34
  const plotW = cW - padL - padR
  const plotH = cH - padT - padB
  const maxPvAxis = Math.max(4, Math.ceil(maxPvSeries * 1.18))
  const maxUvAxis = Math.max(4, Math.ceil(maxUvSeries * 1.18))
  const slotW = plotW / Math.max(1, series.length)
  const barW = Math.min(40, Math.max(10, slotW * 0.46))

  // 3) Heatmap geometry
  const heatDays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
  const heatHours = ['08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20']
  const maxHeat = Math.max(1, ...data.heatmap.flat())
  const heatColor = (v: number) => {
    const r = v / maxHeat
    if (v <= 0) return '#f4f7fa'
    if (r >= 0.75) return '#0b2545'
    if (r >= 0.5) return '#2563a6'
    if (r >= 0.25) return '#8cb4e2'
    return '#d6e4f3'
  }

  // 4) Per-Page Dual Bar chart
  const sortedPages = [...data.pages]
    .sort((a, b) => (sortBy === 'dwell' ? b.avgActiveSeconds - a.avgActiveSeconds : b.pv - a.pv))
    .slice(0, 8)
  const maxPagePv = Math.max(1, ...sortedPages.map((p) => p.pv))
  const maxPageDwell = Math.max(60, ...sortedPages.map((p) => p.avgActiveSeconds))
  const pageSvgH = Math.max(120, 26 + sortedPages.length * 36)

  // 5) Dept Donut SVG
  const depts = data.departments
  const donutR = 68
  const donutCirc = 2 * Math.PI * donutR
  let donutAcc = 0

  return (
    <div>
      {/* 顶栏：统计周期 + 导出简报 */}
      <div className="adm-builder-bar">
        <div className="adm-head-left">
          <strong style={{ fontSize: 12.5, color: '#0b2545' }}>统计周期</strong>
          <div className="adm-range-tabs" role="group" aria-label="时间范围切换">
            {(
              [
                [1, '近 24 小时'],
                [7, '近 7 天'],
                [30, '近 30 天'],
                [90, '近 90 天'],
              ] as const
            ).map(([d, label]) => (
              <button key={d} type="button" className={days === d ? 'active' : ''} onClick={() => setDays(d)}>
                {label}
              </button>
            ))}
          </div>
          <span className="hint" style={{ margin: 0 }}>
            口径：仅统计前台可见活跃态（挂机超 5 分钟截断）
          </span>
        </div>
        <div className="adm-head-left">
          <button type="button" className="btn btn-outline" onClick={() => fetchSummary(days)}>
            刷新
          </button>
          <button type="button" className="btn btn-primary" onClick={exportBrief}>
            导出统计简报 ↓
          </button>
        </div>
      </div>

      {/* Row 1: 4 张图形化核心运营 KPI 卡 */}
      <div className="adm-kpi-grid">
        <article className="adm-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#5a6570' }}>独立访客 UV（域认证去重）</span>
            <span className="adm-tag adm-tag-green">近 {data.days} 天</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10 }}>
            <span className="adm-kpi-val">{data.kpis.uv.toLocaleString()} 人</span>
            <svg width="112" height="40" viewBox="0 0 112 40" aria-hidden="true">
              <polygon points={sparkArea} fill="rgba(31,95,191,0.16)" />
              <polyline points={sparkPts} fill="none" stroke="#1f5fbf" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <span className="hint" style={{ margin: 0 }}>
            内网域账号去重独立访问人数
          </span>
        </article>

        <article className="adm-kpi-card navy">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#5a6570' }}>页面总浏览 PV</span>
            <span className="adm-tag adm-tag-blue">有效加载</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10 }}>
            <span className="adm-kpi-val">{data.kpis.pv.toLocaleString()} 次</span>
            <svg width="104" height="40" viewBox="0 0 104 40" aria-hidden="true">
              {series.slice(-7).map((s, idx) => {
                const h = Math.max(4, Math.round((s.pv / maxPvSeries) * 32))
                return (
                  <rect
                    key={s.date}
                    x={4 + idx * 14}
                    y={38 - h}
                    width="9"
                    height={h}
                    rx="2"
                    fill={idx >= 5 ? '#0b2545' : idx >= 3 ? '#2563a6' : '#8eabc8'}
                  />
                )
              })}
            </svg>
          </div>
          <span className="hint" style={{ margin: 0 }}>
            全站业务模块累计有效浏览次数
          </span>
        </article>

        <article className="adm-kpi-card green">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#5a6570' }}>人均有效活跃停留</span>
            <span className="adm-tag adm-tag-green">活跃口径</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10 }}>
            <span className="adm-kpi-val">{formatDurationSec(data.kpis.avgActiveSeconds)}</span>
            <svg width="76" height="44" viewBox="0 0 76 44" aria-hidden="true">
              <path d="M10,38 A28,28 0 0,1 66,38" fill="none" stroke="#e4eaf0" strokeWidth="7" strokeLinecap="round" />
              <path
                d="M10,38 A28,28 0 0,1 66,38"
                fill="none"
                stroke="#1f7a4d"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={dwellArcLen}
                strokeDashoffset={dwellArcOffset}
              />
            </svg>
          </div>
          <span className="hint" style={{ margin: 0 }}>
            后台标签页自动暂停计时，单次封顶 5 分钟
          </span>
        </article>

        <article className="adm-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#5a6570' }}>最热业务模块</span>
            <span className="adm-tag adm-tag-blue">占比 {data.kpis.topRouteSharePct}%</span>
          </div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#071828', lineHeight: 1.25 }}>
              {data.kpis.topRouteLabel}
            </div>
            <div className="hint" style={{ marginTop: 3 }}>
              人均停留 {formatDurationSec(data.kpis.topRouteAvgSeconds)}
            </div>
          </div>
          <svg width="100%" height="10" viewBox="0 0 240 10" preserveAspectRatio="none" aria-hidden="true">
            <rect x="0" y="1" width="240" height="8" rx="4" fill="#e4eaf0" />
            <rect
              x="0"
              y="1"
              width={Math.max(8, Math.round(240 * (Math.min(100, data.kpis.topRouteSharePct) / 100)))}
              height="8"
              rx="4"
              fill="#1f5fbf"
            />
          </svg>
        </article>
      </div>

      {/* Row 2 (65/35): UV/PV 双轴组合趋势图 + 7x24 访问热力图 */}
      <div className="adm-row-65-35">
        <div className="adm-panel" style={{ marginBottom: 0 }}>
          <div className="adm-panel-head">
            <div>
              <h3>访客数（UV）与点击次数（PV）双轴组合趋势</h3>
              <p className="hint" style={{ margin: '2px 0 0' }}>
                {hoverIdx !== null && series[hoverIdx]
                  ? `${series[hoverIdx].date} · PV ${series[hoverIdx].pv} 次 · UV ${series[hoverIdx].uv} 人`
                  : '柱状表示每日 PV 点击次数（左轴），深蓝折线表示去重 UV 访客数（右轴），悬停柱列查看精确值'}
              </p>
            </div>
            <div style={{ display: 'inline-flex', gap: 12, fontSize: 12, color: '#3d4754' }}>
              <span>
                <i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: '#8cb4e2', marginRight: 5 }} />
                PV（左轴）
              </span>
              <span>
                <i style={{ display: 'inline-block', width: 14, height: 3, background: '#0b2545', verticalAlign: 'middle', marginRight: 5 }} />
                UV（右轴）
              </span>
            </div>
          </div>
          <svg viewBox={`0 0 ${cW} ${cH}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="UV与PV双轴组合趋势图">
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = padT + plotH - ratio * plotH
              return (
                <g key={ratio}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={cW - padR}
                    y2={y}
                    stroke={ratio === 0 ? '#c5ced6' : '#e8eef5'}
                    strokeDasharray={ratio === 0 ? undefined : '4 3'}
                  />
                  <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10.5" fill="#5a6570">
                    {Math.round(maxPvAxis * ratio)}
                  </text>
                  <text x={cW - padR + 8} y={y + 4} textAnchor="start" fontSize="10.5" fontWeight="600" fill="#0b2545">
                    {Math.round(maxUvAxis * ratio)}
                  </text>
                </g>
              )
            })}
            {series.map((s, idx) => {
              const cx = padL + slotW * idx + slotW / 2
              const bh = (s.pv / maxPvAxis) * plotH
              const by = padT + plotH - bh
              const isHover = hoverIdx === idx
              return (
                <g
                  key={s.date}
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoverIdx(idx)}
                  onMouseLeave={() => setHoverIdx(null)}
                >
                  <rect
                    x={padL + slotW * idx + 2}
                    y={padT}
                    width={Math.max(4, slotW - 4)}
                    height={plotH}
                    rx="4"
                    fill={isHover ? 'rgba(31,95,191,0.06)' : 'transparent'}
                  />
                  <rect
                    x={cx - barW / 2}
                    y={by}
                    width={barW}
                    height={Math.max(2, bh)}
                    rx="4"
                    fill={isHover ? '#1f5fbf' : '#8cb4e2'}
                  />
                  <text x={cx} y={cH - 12} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#3d4754">
                    {s.date.slice(5) || s.date}
                  </text>
                </g>
              )
            })}
            <polyline
              points={series
                .map((s, idx) => {
                  const cx = padL + slotW * idx + slotW / 2
                  const cy = padT + plotH - (s.uv / maxUvAxis) * plotH
                  return `${cx},${cy}`
                })
                .join(' ')}
              fill="none"
              stroke="#0b2545"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {series.map((s, idx) => {
              const cx = padL + slotW * idx + slotW / 2
              const cy = padT + plotH - (s.uv / maxUvAxis) * plotH
              return (
                <circle
                  key={`dot-${s.date}`}
                  cx={cx}
                  cy={cy}
                  r={hoverIdx === idx ? 5.5 : 4}
                  fill="#ffffff"
                  stroke="#0b2545"
                  strokeWidth="2.2"
                />
              )
            })}
          </svg>
        </div>

        <div className="adm-panel" style={{ marginBottom: 0 }}>
          <div className="adm-panel-head">
            <div>
              <h3>7×24 域认证访问时段热力图</h3>
              <p className="hint" style={{ margin: '2px 0 0' }}>
                {heatReadout}
              </p>
            </div>
          </div>
          <svg viewBox="0 0 420 236" style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="周一至周日各时段访问热力图">
            {heatHours.map((hr, cIdx) => (
              <text key={hr} x={40 + cIdx * 29 + 13} y={14} textAnchor="middle" fontSize="10" fill="#5a6570">
                {hr}
              </text>
            ))}
            {heatDays.map((day, rIdx) => {
              const y = 22 + rIdx * 29
              return (
                <g key={day}>
                  <text x={32} y={y + 16} textAnchor="end" fontSize="10.5" fontWeight="600" fill="#3d4754">
                    {day}
                  </text>
                  {heatHours.map((hr, cIdx) => {
                    const val = data.heatmap[rIdx]?.[cIdx] ?? 0
                    const x = 40 + cIdx * 29
                    return (
                      <rect
                        key={`${rIdx}-${cIdx}`}
                        x={x}
                        y={y}
                        width="25"
                        height="25"
                        rx="4"
                        fill={heatColor(val)}
                        stroke="rgba(11,37,69,0.06)"
                        style={{ cursor: 'pointer' }}
                        onMouseEnter={() => setHeatReadout(`${day} ${hr}:00–${hr}:59 · 域认证活跃 ${val} 次`)}
                        onMouseLeave={() => setHeatReadout('早会前（08:30–10:00）与周度盘点通常为局域网访问高峰')}
                      />
                    )
                  })}
                </g>
              )
            })}
          </svg>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#5a6570', marginTop: 6 }}>
            <span>时段：08:00–20:00</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              低
              {['#f4f7fa', '#d6e4f3', '#8cb4e2', '#2563a6', '#0b2545'].map((c) => (
                <span key={c} style={{ width: 12, height: 9, borderRadius: 2, background: c, display: 'inline-block', border: '1px solid rgba(11,37,69,0.08)' }} />
              ))}
              高
            </span>
          </div>
        </div>
      </div>

      {/* Row 3 (60/40): 分页面 PV & 停留对比 + 部门 UV 占比环图 */}
      <div className="adm-row-60-40">
        <div className="adm-panel" style={{ marginBottom: 0 }}>
          <div className="adm-panel-head">
            <div>
              <h3>各页面点击次数与平均有效停留对比</h3>
              <p className="hint" style={{ margin: '2px 0 0' }}>
                工程蓝条 = 点击次数（PV） · 能源绿/琥珀条 = 平均有效活跃停留时长
              </p>
            </div>
            <div className="adm-range-tabs">
              <button type="button" className={sortBy === 'pv' ? 'active' : ''} onClick={() => setSortBy('pv')}>
                按点击次数
              </button>
              <button type="button" className={sortBy === 'dwell' ? 'active' : ''} onClick={() => setSortBy('dwell')}>
                按停留时长
              </button>
            </div>
          </div>
          {sortedPages.length === 0 ? (
            <p className="hint">当前周期暂无页面访问记录。</p>
          ) : (
            <svg viewBox={`0 0 740 ${pageSvgH}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="分页面PV与停留对比图">
              <text x="4" y="14" fontSize="11" fontWeight="700" fill="#5a6570">
                业务页面
              </text>
              <text x="250" y="14" fontSize="11" fontWeight="700" fill="#1f5fbf">
                点击次数（PV）
              </text>
              <text x="515" y="14" fontSize="11" fontWeight="700" fill="#1f7a4d">
                平均有效活跃停留
              </text>
              {sortedPages.map((p, idx) => {
                const y = 26 + idx * 36
                const pvW = Math.max(8, Math.round((p.pv / maxPagePv) * 186))
                const dwellW = Math.max(10, Math.round((p.avgActiveSeconds / maxPageDwell) * 130))
                const dwellFill = p.avgActiveSeconds >= 240 ? '#1f7a4d' : '#c27d16'
                return (
                  <g key={p.route}>
                    {idx > 0 && <line x1="0" y1={y - 6} x2="740" y2={y - 6} stroke="#eef2f6" />}
                    <text x="4" y={y + 15} fontSize="12" fontWeight="650" fill="#0b2545">
                      {truncate(`${p.label} (${p.route})`, 26)}
                    </text>
                    <rect x="250" y={y + 4} width="186" height="12" rx="4" fill="#eef3f8" />
                    <rect x="250" y={y + 4} width={pvW} height="12" rx="4" fill="#1f5fbf" />
                    <text x="444" y={y + 14} fontSize="11.5" fontWeight="700" fill="#0b2545">
                      {p.pv} 次
                    </text>
                    <rect x="515" y={y + 5} width="130" height="10" rx="5" fill="#e4eaf0" />
                    <rect x="515" y={y + 5} width={dwellW} height="10" rx="5" fill={dwellFill} />
                    <text x="653" y={y + 14} fontSize="11.5" fontWeight="650" fill="#1f2933">
                      {formatDurationSec(p.avgActiveSeconds)}
                    </text>
                  </g>
                )
              })}
            </svg>
          )}
        </div>

        <div className="adm-panel" style={{ marginBottom: 0 }}>
          <div className="adm-panel-head">
            <div>
              <h3>集团域认证访客部门占比</h3>
              <p className="hint" style={{ margin: '2px 0 0' }}>
                按组织架构聚合统计（脱敏示例部门）
              </p>
            </div>
          </div>
          {depts.length === 0 ? (
            <p className="hint">暂无部门分布数据。</p>
          ) : (
            <div className="adm-donut-wrap">
              <svg viewBox="0 0 185 185" style={{ width: '100%', maxWidth: 185, height: 'auto', display: 'block', margin: '0 auto' }} role="img" aria-label="部门UV占比环形图">
                {depts.map((d, idx) => {
                  const seg = (d.pct / 100) * donutCirc
                  const offset = donutAcc
                  donutAcc += seg
                  return (
                    <circle
                      key={d.dept}
                      cx="92.5"
                      cy="92.5"
                      r={donutR}
                      fill="none"
                      stroke={DEPT_COLORS[idx % DEPT_COLORS.length]}
                      strokeWidth="22"
                      strokeDasharray={`${Math.max(2, seg - 2)} ${donutCirc}`}
                      strokeDashoffset={-offset}
                      transform="rotate(-90 92.5 92.5)"
                    />
                  )
                })}
                <text x="92.5" y="90" textAnchor="middle" fontSize="22" fontWeight="800" fill="#0b2545">
                  {data.kpis.uv}
                </text>
                <text x="92.5" y="108" textAnchor="middle" fontSize="11" fontWeight="600" fill="#5a6570">
                  域认证 UV
                </text>
              </svg>
              <div style={{ display: 'grid', gap: 8 }}>
                {depts.map((d, idx) => (
                  <div
                    key={d.dept}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      padding: '6px 10px',
                      borderRadius: 8,
                      background: '#f7f9fb',
                      border: '1px solid rgba(11,37,69,0.08)',
                      fontSize: 12,
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 650, color: '#0b2545' }}>
                      <span
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: '50%',
                          background: DEPT_COLORS[idx % DEPT_COLORS.length],
                          flexShrink: 0,
                        }}
                      />
                      {d.dept}
                    </span>
                    <span style={{ color: '#3d4754', whiteSpace: 'nowrap' }}>
                      <strong style={{ color: '#0b2545' }}>{d.pct.toFixed(1)}%</strong> · {d.uv} 人
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Row 4: 第二层受控实名域认证审计区 */}
      <section className="adm-audit-panel" aria-label="安全审计受控区">
        <div className="adm-security-strip">
          <span>🔒 安全审计受控区 · 每次实名查询自动记入审计日志 · 原始明细保留 90 天滚动归档</span>
          <span className="adm-tag adm-tag-amber">第二层权限分治 · 实名明细留痕</span>
        </div>

        <div style={{ padding: '16px 18px' }}>
          {!data.canViewDetails ? (
            <p className="hint" style={{ margin: 0 }}>
              当前身份（{user.displayName}）仅可查阅上方聚合运营图形指标；实名域认证访问明细仅限系统管理 / 造价授权管理身份展开检索。
            </p>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: detailsOpen ? 14 : 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <input
                    type="search"
                    value={detailQuery}
                    onChange={(e) => setDetailQuery(e.target.value)}
                    placeholder="搜索域账号、姓名、部门或网段…"
                    style={{ border: '1px solid rgba(11,37,69,0.18)', borderRadius: 8, padding: '6px 10px', fontSize: 12.5, width: 220 }}
                  />
                  <select
                    value={detailRoute}
                    onChange={(e) => setDetailRoute(e.target.value)}
                    style={{ border: '1px solid rgba(11,37,69,0.18)', borderRadius: 8, padding: '6px 10px', fontSize: 12.5, background: '#fff' }}
                  >
                    <option value="">全部页面路径</option>
                    {data.pages.map((p) => (
                      <option key={p.route} value={p.route}>
                        {p.label} ({p.route})
                      </option>
                    ))}
                  </select>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '5px 10px',
                      borderRadius: 8,
                      background: '#f7f9fb',
                      border: '1px solid rgba(11,37,69,0.1)',
                      fontSize: 12,
                      fontWeight: 600,
                      color: '#0b2545',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={detailSensitiveOnly}
                      onChange={(e) => setDetailSensitiveOnly(e.target.checked)}
                    />
                    仅看敏感页（造价 / 项目群 / 后台）
                  </label>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={detailsLoading}
                    onClick={() => fetchDetails()}
                  >
                    {detailsLoading ? '检索中…' : detailsOpen ? '按条件重新检索' : '展开实名访问明细'}
                  </button>
                </div>
                {detailsOpen && (
                  <button type="button" className="btn btn-outline" onClick={() => setDetailsOpen(false)}>
                    收起实名明细 ↑
                  </button>
                )}
              </div>

              {detailsOpen && (
                <>
                  {data.details.length === 0 ? (
                    <p className="hint">当前筛选条件下无实名访问明细记录。</p>
                  ) : (
                    <div className="admin-table-wrap">
                      <table className="data admin-table">
                        <thead>
                          <tr>
                            <th>访客姓名与域账号</th>
                            <th>所属部门</th>
                            <th>访问时间</th>
                            <th>停留页面路径</th>
                            <th>有效活跃停留</th>
                            <th>访问级别</th>
                            <th>终端内网段</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.details.map((row) => (
                            <tr key={row.id}>
                              <td style={{ fontWeight: 650, color: '#0b2545' }}>{row.userDisplay}</td>
                              <td>{row.dept}</td>
                              <td className="adm-mono">{dateText(row.enterAt)}</td>
                              <td className="adm-mono">
                                {row.routeLabel} ({row.route})
                              </td>
                              <td className="adm-mono">{formatDurationSec(row.activeSeconds)}</td>
                              <td>
                                {row.isSensitive ? (
                                  <span className="adm-tag adm-tag-red">敏感页</span>
                                ) : (
                                  <span className="adm-tag adm-tag-gray">常规访问</span>
                                )}
                              </td>
                              <td className="adm-mono">{row.ipMasked}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 10, fontSize: 11.5, color: '#5a6570' }}>
                    <span>共返回 {data.details.length} 条实名审计记录（单次上限 40 条）</span>
                    <span className="adm-mono">审计留痕已自动写入 audit_log（action=analytics_realname_query）</span>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  )
}

/* --------------------------------- 造价授权 --------------------------------- */

function GrantsTab({ setMsg }: { setMsg: SetMsg }) {
  const [grants, setGrants] = useState<Awaited<ReturnType<typeof client.adminCostGrants>> | null>(null)

  const load = () => {
    client
      .adminCostGrants()
      .then(setGrants)
      .catch((e: Error) => setMsg(e.message))
  }

  useEffect(() => {
    let cancelled = false
    client
      .adminCostGrants()
      .then((r) => {
        if (!cancelled) setGrants(r)
      })
      .catch((e: Error) => {
        if (!cancelled) setMsg(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [setMsg])

  const toggle = (subjectId: string, displayName: string, active: boolean) => {
    setMsg('')
    client
      .adminSaveCostGrant(subjectId, !active)
      .then(() => client.adminCostGrants())
      .then((r) => {
        setGrants(r)
        setMsg(active ? `已撤销 ${displayName} 的造价授权` : `已授予 ${displayName} 造价授权`)
      })
      .catch((e: Error) => setMsg(e.message))
  }

  return (
    <div className="adm-panel">
      <div className="adm-panel-head">
        <h3>造价授权名单</h3>
        <button type="button" className="btn btn-outline" onClick={load}>
          刷新
        </button>
      </div>
      <p className="hint" style={{ marginTop: 0 }}>
        此处只维护授权名单，不显示造价明细。授权名单仅造价授权维护身份（cost:grant）可查看和修改；未授权身份始终拿不到造价明细，造价授权也不带来审核权。
      </p>
      {!grants && <p className="hint">正在读取授权名单…</p>}
      {grants && (
        <div className="admin-table-wrap">
          <table className="data admin-table">
            <thead>
              <tr>
                <th>身份</th>
                <th>角色</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {grants.identities.map((i) => {
                const active = grants.grants.some((g) => g.subject_id === i.subjectId && g.active)
                return (
                  <tr key={i.subjectId}>
                    <td style={{ fontWeight: 650, color: '#0b2545' }}>{i.displayName}</td>
                    <td className="adm-mono">{i.role}</td>
                    <td>
                      <span className={active ? 'adm-tag adm-tag-green' : 'adm-tag adm-tag-gray'}>
                        {active ? '已授权' : '未授权'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={active ? 'btn adm-btn-danger-outline' : 'btn btn-primary'}
                        onClick={() => toggle(i.subjectId, i.displayName, active)}
                      >
                        {active ? '撤销造价授权' : '授予造价授权'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/* ---------------------------------- 审计 ---------------------------------- */

function AuditTab({ setMsg }: { setMsg: SetMsg }) {
  const [items, setItems] = useState<AdminAuditItem[]>([])
  const [loading, setLoading] = useState(true)

  const load = () => {
    setLoading(true)
    client
      .adminAudit(100)
      .then((r) => setItems(r.items))
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    let cancelled = false
    client
      .adminAudit(100)
      .then((r) => {
        if (!cancelled) setItems(r.items)
      })
      .catch((e: Error) => {
        if (!cancelled) setMsg(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [setMsg])

  return (
    <div className="adm-panel">
      <div className="adm-panel-head">
        <h3>审计记录（最近 100 条）</h3>
        <button type="button" className="btn btn-outline" onClick={load} disabled={loading}>
          刷新
        </button>
      </div>
      <p className="hint" style={{ marginTop: 0 }}>
        按时间倒序列出目录草稿保存、CSV 批量导入、批次发布与切回、内容审校与流转、造价授权、造价查阅及实名访问检索等操作。
      </p>
      {loading && items.length === 0 && <p className="hint">正在读取审计记录…</p>}
      {!loading && items.length === 0 && <p className="hint">暂无审计记录。</p>}
      {items.length > 0 && (
        <div className="admin-table-wrap">
          <table className="data admin-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>操作者</th>
                <th>动作</th>
                <th>详情</th>
              </tr>
            </thead>
            <tbody>
              {items.map((a) => {
                const detailText = safeJson(a.detail)
                return (
                  <tr key={a.id}>
                    <td className="adm-mono">{dateText(a.at)}</td>
                    <td className="adm-mono">{a.actorId ?? '—'}</td>
                    <td>
                      <span className="adm-tag adm-tag-blue">{a.action}</span>
                    </td>
                    <td className="admin-wrap-cell adm-mono" style={{ fontSize: 11.5 }} title={detailText}>
                      {truncate(detailText, 140)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/* ------------------------------- 重大事件 ------------------------------- */

const MAJOR_LEVEL_OPTIONS: Array<{ value: MajorEventLevel; label: string }> = [
  { value: 'safety', label: '红色 · 核安全警示' },
  { value: 'group_warning', label: '黄色 · 集团共性预警' },
  { value: 'milestone', label: '蓝色 · 重大里程碑' },
]

const MAJOR_VISIBILITY_OPTIONS: Array<{ value: MajorEventVisibility; label: string }> = [
  { value: 'public', label: '全站公开' },
  { value: 'internal', label: '仅内部登录可见' },
]

const MAJOR_EXPIRY_OPTIONS: Array<{
  value: '7d' | '15d' | '30d' | 'expired'
  label: string
}> = [
  { value: '7d', label: '7天' },
  { value: '15d', label: '15天' },
  { value: '30d', label: '30天' },
  { value: 'expired', label: '设为已过期' },
]

function majorDateInput(iso: string | null): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const d = new Date(t)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function majorExpiryText(iso: string | null): string {
  if (!iso) return '未设置'
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return '未设置'
  const d = new Date(t)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${hh}:${mm}`
}

function MajorEventsTab({ setMsg }: { setMsg: SetMsg }) {
  const [items, setItems] = useState<AdminMajorEventItem[]>([])
  const [activeCount, setActiveCount] = useState(0)
  const [maxActive, setMaxActive] = useState(5)
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState('')
  const [filter, setFilter] = useState<'all' | 'active' | 'pinned'>('all')
  const [search, setSearch] = useState('')

  useEffect(() => {
    let cancelled = false
    client
      .adminMajorEvents()
      .then((r) => {
        if (cancelled) return
        setItems(r.items)
        setActiveCount(r.activeCount)
        setMaxActive(r.maxActive)
      })
      .catch((e: unknown) => {
        if (!cancelled) setMsg(errText(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [setMsg])

  const reload = () => {
    setLoading(true)
    client
      .adminMajorEvents()
      .then((r) => {
        setItems(r.items)
        setActiveCount(r.activeCount)
        setMaxActive(r.maxActive)
      })
      .catch((e: unknown) => setMsg(errText(e)))
      .finally(() => setLoading(false))
  }

  const update = (item: AdminMajorEventItem, patch: MajorEventUpdateInput) => {
    const key = `${item.type}:${item.id}`
    setBusyKey(key)
    setMsg('')
    client
      .adminUpdateMajorEvent(item.type, item.id, patch)
      .then((r) => {
        const next = r.item
        if (next) {
          setItems((prev) =>
            prev.map((it) => (it.type === next.type && it.id === next.id ? next : it)),
          )
        } else {
          reload()
        }
        setActiveCount(r.activeCount)
        if (typeof r.maxActive === 'number') setMaxActive(r.maxActive)
        const m = next?.majorEvent
        const stateText = m?.active
          ? '当前生效中，首页通告条已更新'
          : m?.expired
            ? '已过期，首页不展示（原文保留）'
            : m?.enabled
              ? '已置顶但未生效'
              : '未置顶，首页不展示（原文保留）'
        setMsg(`已保存「${item.title}」：${stateText}`)
      })
      .catch((e: unknown) => setMsg(errText(e)))
      .finally(() => {
        setBusyKey((cur) => (cur === key ? '' : cur))
      })
  }

  const q = search.trim().toLowerCase()
  const visible = items.filter((it) => {
    if (filter === 'active' && !it.majorEvent.active) return false
    if (filter === 'pinned' && !it.majorEvent.enabled) return false
    if (q && !`${it.title} ${it.summary} ${it.id}`.toLowerCase().includes(q)) return false
    return true
  })

  return (
    <div className="adm-panel">
      <div className="adm-panel-head">
        <div className="adm-head-left">
          <h3>重大事件与核安全警示</h3>
          <span className={`adm-major-count${activeCount >= maxActive ? ' is-full' : ''}`}>
            当前生效 {activeCount} / {maxActive} 条
          </span>
        </div>
        <div className="adm-head-left">
          <span className="adm-tag adm-tag-blue">仅内容审核可维护</span>
          <button type="button" className="btn btn-outline" onClick={reload} disabled={loading}>
            刷新
          </button>
        </div>
      </div>
      <p className="adm-major-tip">
        首页通告条只展示「已发布 + 已置顶 + 未过期」的条目，按 核安全警示（红）→ 集团共性预警（黄）→ 重大里程碑（蓝）排序，首页最多展示 5 条，同时生效上限 {maxActive}{' '}
        条。取消置顶或设为已过期只从首页撤下，不删除原文；「仅内部登录可见」的条目对游客在通告条、内容列表、详情与评论中一并隐藏，登录后可见。
      </p>
      <div className="adm-major-toolbar">
        <div className="adm-major-filter" role="group" aria-label="筛选重大事件">
          {(
            [
              ['all', `全部已发布（${items.length}）`],
              ['active', `当前生效（${activeCount}）`],
              ['pinned', `已置顶（${items.filter((it) => it.majorEvent.enabled).length}）`],
            ] as Array<['all' | 'active' | 'pinned', string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={filter === id ? 'active' : ''}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          type="search"
          className="adm-major-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="检索标题、摘要或 ID…"
          aria-label="检索重大事件"
        />
      </div>

      {loading && items.length === 0 && <p className="hint">正在读取重大事件列表…</p>}
      {!loading && items.length === 0 && (
        <p className="adm-major-empty">当前没有已发布的经验反馈或同行动态可供设为重大事件。</p>
      )}
      {items.length > 0 && visible.length === 0 && (
        <p className="adm-major-empty">没有符合筛选条件的条目。</p>
      )}
      {visible.length > 0 && (
        <div className="adm-major-list">
          {visible.map((item) => {
            const m = item.majorEvent
            const key = `${item.type}:${item.id}`
            const busy = busyKey === key
            return (
              <article key={key} className={`adm-major-row${m.active ? ' is-active' : ''}`}>
                <div className="adm-major-main">
                  <div className="adm-major-title-line">
                    <span className={`adm-major-level-dot is-${m.level}`} aria-hidden="true" />
                    <span className="adm-tag adm-tag-gray">
                      {item.type === 'news' ? '同行动态' : '经验反馈'}
                    </span>
                    <strong>{item.title}</strong>
                    {m.active ? (
                      <span className="adm-tag adm-tag-green">生效中</span>
                    ) : m.expired ? (
                      <span className="adm-tag adm-tag-red">已过期 · 不展示</span>
                    ) : m.enabled ? (
                      <span className="adm-tag adm-tag-amber">已置顶 · 待生效</span>
                    ) : (
                      <span className="adm-tag adm-tag-gray">未置顶</span>
                    )}
                  </div>
                  <p className="adm-major-sub">{item.summary}</p>
                  <div className="adm-major-meta">
                    ID {item.id} · {item.authorDisplay || '—'} · 到期 {majorExpiryText(m.expiresAt)}
                    {m.expired ? '（已过期）' : ''} · 更新 {dateText(item.updatedAt)}
                  </div>
                </div>

                <div className="adm-major-controls">
                  <div className="adm-major-field">
                    <span className="adm-major-label">首页置顶</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={m.enabled}
                      aria-pressed={m.enabled}
                      aria-label={`${m.enabled ? '取消置顶' : '置顶到首页'}：${item.title}`}
                      className={`adm-major-switch${m.enabled ? ' is-on' : ''}`}
                      disabled={busy}
                      onClick={() => update(item, { enabled: !m.enabled })}
                    >
                      <span className="adm-major-switch-track" aria-hidden="true">
                        <i />
                      </span>
                      <span>{m.enabled ? '已置顶' : '未置顶'}</span>
                    </button>
                  </div>

                  <div className="adm-major-field">
                    <span className="adm-major-label">事件级别</span>
                    <div className="adm-major-seg" role="group" aria-label="事件级别">
                      {MAJOR_LEVEL_OPTIONS.map((opt) => {
                        const selected = m.level === opt.value
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            className={`adm-major-chip is-${opt.value}${selected ? ' is-selected' : ''}`}
                            aria-pressed={selected}
                            disabled={busy || selected}
                            onClick={() => update(item, { level: opt.value })}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="adm-major-field">
                    <span className="adm-major-label">可见范围</span>
                    <div className="adm-major-seg" role="group" aria-label="可见范围">
                      {MAJOR_VISIBILITY_OPTIONS.map((opt) => {
                        const selected = m.visibility === opt.value
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            className={`adm-major-chip${selected ? ' is-selected' : ''}`}
                            aria-pressed={selected}
                            disabled={busy || selected}
                            onClick={() => update(item, { visibility: opt.value })}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="adm-major-field is-expiry">
                    <span className="adm-major-label">有效期</span>
                    <div className="adm-major-exp">
                      {MAJOR_EXPIRY_OPTIONS.map((opt) => {
                        const selected = m.preset === opt.value
                        const isExpired = opt.value === 'expired'
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            className={`adm-exp-btn${isExpired ? ' is-expired' : ''}${selected ? ' is-selected' : ''}`}
                            aria-pressed={selected}
                            disabled={busy}
                            onClick={() => update(item, { preset: opt.value })}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                      <label
                        className={`adm-major-date${m.preset === 'custom' ? ' is-selected' : ''}`}
                      >
                        <span>手动选择日期</span>
                        <input
                          type="date"
                          value={majorDateInput(m.expiresAt)}
                          aria-label={`手动选择到期日期：${item.title}`}
                          disabled={busy}
                          onChange={(e) => {
                            const v = e.target.value
                            if (v) update(item, { preset: 'custom', expiresAt: v })
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ------------------------------- 目录主从编辑器 ------------------------------- */

function numberOrNull(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return null
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : null
}

function unitDotColor(status: string) {
  if (status === 'operating') return '#1f7a4d'
  if (status === 'under_construction') return '#1f5fbf'
  if (status === 'built_not_operating') return '#1f6d82'
  return '#8a94a0'
}

function hualongDotColor(attention: string) {
  if (attention === 'alert') return '#b42318'
  if (attention === 'watch') return '#c87f12'
  return '#1f7a4d'
}

function CatalogEditor({
  tab,
  catalog,
  selectedId,
  planYear,
  onSelect,
  onPlanYear,
  onChange,
  onAddNew,
}: {
  tab: CatalogKey
  catalog: Array<Record<string, unknown>>
  selectedId: string
  planYear: string
  onSelect: (id: string) => void
  onPlanYear: (year: string) => void
  onChange: (items: Array<Record<string, unknown>>) => void
  onAddNew?: () => void
}) {
  const [search, setSearch] = useState('')
  const selected = catalog.find((item) => textOf(item.id) === selectedId) || catalog[0]
  const updateSelected = (patch: Record<string, unknown>) => {
    if (!selected) return
    onChange(catalog.map((item) => (textOf(item.id) === textOf(selected.id) ? { ...item, ...patch } : item)))
  }
  const years = (selected?.years as Array<Record<string, unknown>> | undefined) || []
  const yearRow = years.find((row) => textOf(row.year) === planYear) || years[0]
  const updateYear = (patch: Record<string, unknown>) => {
    if (!selected || !yearRow) return
    const nextYears = years.map((row) => (textOf(row.year) === textOf(yearRow.year) ? { ...row, ...patch } : row))
    updateSelected({ years: nextYears })
  }
  const isGlobalPlan = tab === 'plans' && textOf(selected?.id) === 'global'
  const approvalHistory = Array.isArray(selected?.approvalHistory)
    ? (selected?.approvalHistory as Array<Record<string, unknown>>)
    : []
  const updateApprovalRecord = (index: number, patch: Record<string, unknown>) => {
    if (!selected) return
    const next = approvalHistory.map((rec, i) => (i === index ? { ...rec, ...patch } : rec))
    updateSelected({ approvalHistory: next })
  }
  const addApprovalRecord = () => {
    if (!selected) return
    const used = new Set(approvalHistory.map((rec) => Number(rec.year)).filter((n) => Number.isFinite(n)))
    let y = used.size ? Math.max(...Array.from(used)) + 1 : new Date().getFullYear()
    while (used.has(y)) y++
    updateSelected({
      approvalHistory: [
        ...approvalHistory,
        { year: y, approvedCount: 0, approvedGw: 0, note: '示例占位，非真实历史核准' },
      ].sort((a, b) => Number((a as { year?: unknown }).year) - Number((b as { year?: unknown }).year)),
    })
  }
  const removeApprovalRecord = (index: number) => {
    if (!selected) return
    updateSelected({ approvalHistory: approvalHistory.filter((_, i) => i !== index) })
  }

  const filtered = catalog.filter((item) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    const hay = `${textOf(item.name)} ${textOf(item.label)} ${textOf(item.unitName)} ${textOf(item.country)} ${textOf(item.id)} ${textOf(item.model)}`.toLowerCase()
    return hay.includes(q)
  })

  if (catalog.length === 0) {
    return (
      <div style={{ marginTop: 12 }}>
        <p className="hint">当前目录没有条目。</p>
        {onAddNew && (
          <button type="button" className="btn btn-outline" onClick={onAddNew}>
            + 新增条目
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="adm-master-detail">
      {/* 左侧 320px 可检索列表 */}
      <div className="adm-sidebar">
        <input
          type="search"
          className="adm-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`检索 ${catalog.length} 条目录记录…`}
        />
        {onAddNew && (
          <button type="button" className="adm-btn-dashed" onClick={onAddNew}>
            + 新增条目
          </button>
        )}
        <div className="adm-scroll-list">
          {filtered.map((item) => {
            const id = textOf(item.id)
            const active = id === textOf(selected?.id)
            const title = textOf(item.name || item.label || item.unitName || id)
            const sub =
              tab === 'units'
                ? `${textOf(item.country)} · ${textOf(item.modelShort || item.model || '—')}`
                : tab === 'hualong'
                  ? `${textOf(item.group)} · ${textOf(item.stage || '—')}`
                  : tab === 'cost'
                    ? `${textOf(item.group)} · ${textOf(item.stage || '—')}`
                    : `${((item.years as unknown[] | undefined) || []).length} 个年度`
            const badge =
              tab === 'units'
                ? item.durationMonths != null
                  ? `${textOf(item.durationMonths)}月`
                  : '—'
                : tab === 'hualong'
                  ? `${textOf(item.completionPct ?? 0)}%`
                  : tab === 'cost'
                    ? `${textOf(item.investment ?? 0)}亿`
                    : id
            const dotColor =
              tab === 'units'
                ? unitDotColor(textOf(item.status))
                : tab === 'hualong'
                  ? hualongDotColor(textOf(item.attention))
                  : '#1f5fbf'
            return (
              <button
                key={id}
                type="button"
                className={`adm-item-card ${active ? 'active' : ''}`}
                onClick={() => onSelect(id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: '#0b2545' }}>
                    <span className="adm-dot" style={{ background: dotColor }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#5a6570', marginTop: 2 }}>{sub}</div>
                </div>
                <span className="adm-mono" style={{ fontSize: 12, fontWeight: 700, color: '#0b2545', whiteSpace: 'nowrap' }}>
                  {badge}
                </span>
              </button>
            )
          })}
          {filtered.length === 0 && <p className="hint">无匹配条目。</p>}
        </div>
      </div>

      {/* 右侧双栏结构化表单 */}
      <div className="adm-detail-box">
        {selected && (
          <>
            <div className="adm-detail-head">
              <div className="adm-head-left">
                <h3 style={{ margin: 0, fontSize: 17, color: '#0b2545' }}>
                  {textOf(selected.name || selected.label || selected.unitName || selected.id)}
                </h3>
                <span className="adm-tag adm-tag-blue adm-mono">{textOf(selected.id)}</span>
              </div>
              <span className="hint" style={{ margin: 0 }}>
                当前目录共 {catalog.length} 条
              </span>
            </div>

            {tab === 'units' && (
              <div className="adm-grid-2">
                <Field label="名称" value={textOf(selected.name)} onChange={(v) => updateSelected({ name: v })} />
                <Field label="国家/地区" value={textOf(selected.country)} onChange={(v) => updateSelected({ country: v })} />
                <SelectField
                  label="状态"
                  value={textOf(selected.status)}
                  options={[
                    ['operating', '在运'],
                    ['under_construction', '在建'],
                    ['built_not_operating', '已建成未商运'],
                    ['decommissioned', '退役'],
                  ]}
                  onChange={(v) => updateSelected({ status: v })}
                />
                <SelectField
                  label="型号"
                  value={textOf(selected.model)}
                  options={[
                    ['HPR1000', 'HPR1000'],
                    ['CPR1000', 'CPR1000'],
                    ['EPR', 'EPR'],
                    ['AP1000', 'AP1000'],
                    ['VVER-1200', 'VVER-1200'],
                    ['APR1400', 'APR1400'],
                    ['OTHER', '其他型号'],
                  ]}
                  onChange={(v) => updateSelected({ model: v, modelShort: v === 'OTHER' ? selected.modelShort : v })}
                />
                <Field label="型号简称" value={textOf(selected.modelShort)} onChange={(v) => updateSelected({ modelShort: v })} />
                <Field
                  label="装机容量 MW"
                  value={textOf(selected.capacityMw)}
                  onChange={(v) => updateSelected({ capacityMw: numberOrNull(v) })}
                />
                <Field label="开工日期" value={textOf(selected.startDate)} onChange={(v) => updateSelected({ startDate: v || null })} />
                <Field label="FCD" value={textOf(selected.fcdDate)} onChange={(v) => updateSelected({ fcdDate: v || null })} />
                <Field
                  label="首次并网"
                  value={textOf(selected.firstGridDate)}
                  onChange={(v) => updateSelected({ firstGridDate: v || null })}
                />
                <Field
                  label="商运日期"
                  value={textOf(selected.commercialDate)}
                  onChange={(v) => updateSelected({ commercialDate: v || null })}
                />
                <Field
                  label="建造工期（月）"
                  value={textOf(selected.durationMonths)}
                  onChange={(v) => updateSelected({ durationMonths: numberOrNull(v) })}
                />
                <SelectField
                  label="工期类型"
                  value={textOf(selected.durationKind)}
                  options={[
                    ['final', '已建成工期'],
                    ['elapsed', '在建已持续'],
                  ]}
                  onChange={(v) => updateSelected({ durationKind: v })}
                />
              </div>
            )}

            {tab === 'plans' && (
              <>
                <div className="adm-plan-editor-note">
                  历史实绩（截止年及以前，含开工 / 商运 / 退出 / 年末同时在建 / 年末净在运）由 data.csv 只读快照自动汇总，不在后台维护；
                  此处仅维护未来年份预测{isGlobalPlan ? '。全球口径不统计、不显示新核准与核准待开工储备。' : '与历史核准记录（示例环境须保留示例占位说明）。'}
                </div>
                <div className="adm-grid-2">
                  <Field label="分组名称" value={textOf(selected.label)} onChange={(v) => updateSelected({ label: v })} />
                  <label className="field">
                    预测年份
                    <select value={planYear} onChange={(e) => onPlanYear(e.target.value)}>
                      {years.map((row) => (
                        <option key={textOf(row.year)} value={textOf(row.year)}>
                          {textOf(row.year)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {yearRow && (
                  <div className="adm-grid-2" style={{ marginTop: 10 }}>
                    {!isGlobalPlan && (
                      <>
                        <Field
                          label="新核准台数（预测）"
                          value={textOf(yearRow.approvedCount)}
                          onChange={(v) => updateYear({ approvedCount: numberOrNull(v) })}
                        />
                        <Field
                          label="新核准 GW（预测）"
                          value={textOf(yearRow.approvedGw)}
                          onChange={(v) => updateYear({ approvedGw: numberOrNull(v) })}
                        />
                      </>
                    )}
                    <Field
                      label="开工台数"
                      value={textOf(yearRow.startCount)}
                      onChange={(v) => updateYear({ startCount: numberOrNull(v) })}
                    />
                    <Field
                      label="开工 GW"
                      value={textOf(yearRow.startGw)}
                      onChange={(v) => updateYear({ startGw: numberOrNull(v) })}
                    />
                    <Field
                      label="投产台数（商运）"
                      value={textOf(yearRow.commissionCount)}
                      onChange={(v) => updateYear({ commissionCount: numberOrNull(v) })}
                    />
                    <Field
                      label="投产 GW（商运）"
                      value={textOf(yearRow.commissionGw)}
                      onChange={(v) => updateYear({ commissionGw: numberOrNull(v) })}
                    />
                    <div className="admin-field-full">
                      <Field
                        label="缺数说明"
                        value={textOf(yearRow.missingReason)}
                        onChange={(v) => updateYear({ missingReason: v || null })}
                      />
                    </div>
                  </div>
                )}

                {!isGlobalPlan && (
                  <div className="adm-approval-block">
                    <div className="adm-approval-head">
                      <div>
                        <strong>历史核准记录（approvalHistory）</strong>
                        <p className="hint" style={{ margin: '3px 0 0' }}>
                          仅用于 {textOf(selected.id) === 'china' ? '中国' : '中广核'}口径，年份不得晚于实绩截止年；示例批次请保留「示例占位，非真实历史核准」说明。
                        </p>
                      </div>
                      <button type="button" className="btn btn-outline" onClick={addApprovalRecord}>
                        + 新增核准年份
                      </button>
                    </div>
                    {approvalHistory.length === 0 ? (
                      <p className="hint" style={{ margin: '8px 0 0' }}>
                        暂无历史核准记录：年末核准待开工储备将自未来预测年的首个核准记录起递推。
                      </p>
                    ) : (
                      <div className="admin-table-wrap" style={{ marginTop: 8 }}>
                        <table className="data admin-table adm-approval-table">
                          <thead>
                            <tr>
                              <th>年份</th>
                              <th>核准台数</th>
                              <th>核准 GW</th>
                              <th>说明（note）</th>
                              <th>操作</th>
                            </tr>
                          </thead>
                          <tbody>
                            {approvalHistory.map((rec, idx) => (
                              <tr key={`${textOf(rec.year)}-${idx}`}>
                                <td style={{ width: 96 }}>
                                  <input
                                    type="number"
                                    value={textOf(rec.year)}
                                    onChange={(e) =>
                                      updateApprovalRecord(idx, { year: numberOrNull(e.target.value) ?? 0 })
                                    }
                                    aria-label={`历史核准年份 ${idx + 1}`}
                                  />
                                </td>
                                <td style={{ width: 110 }}>
                                  <input
                                    type="number"
                                    min={0}
                                    step={1}
                                    value={textOf(rec.approvedCount)}
                                    onChange={(e) =>
                                      updateApprovalRecord(idx, { approvedCount: numberOrNull(e.target.value) })
                                    }
                                    aria-label={`历史核准台数 ${idx + 1}`}
                                  />
                                </td>
                                <td style={{ width: 120 }}>
                                  <input
                                    type="number"
                                    min={0}
                                    step={0.01}
                                    value={textOf(rec.approvedGw)}
                                    onChange={(e) =>
                                      updateApprovalRecord(idx, { approvedGw: numberOrNull(e.target.value) })
                                    }
                                    aria-label={`历史核准 GW ${idx + 1}`}
                                  />
                                </td>
                                <td>
                                  <input
                                    value={textOf(rec.note)}
                                    onChange={(e) => updateApprovalRecord(idx, { note: e.target.value })}
                                    aria-label={`历史核准说明 ${idx + 1}`}
                                    placeholder="例如：示例占位，非真实历史核准"
                                  />
                                </td>
                                <td style={{ width: 86 }}>
                                  <button
                                    type="button"
                                    className="btn adm-btn-danger"
                                    onClick={() => removeApprovalRecord(idx)}
                                  >
                                    删除
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {tab === 'hualong' && (
              <div className="adm-grid-2">
                <Field label="名称" value={textOf(selected.name)} onChange={(v) => updateSelected({ name: v })} />
                <SelectField
                  label="分组"
                  value={textOf(selected.group)}
                  options={[
                    ['hpr10', '华龙 1.0'],
                    ['hpr20', '华龙 2.0'],
                    ['other', '其他'],
                  ]}
                  onChange={(v) => updateSelected({ group: v })}
                />
                <Field label="阶段" value={textOf(selected.stage)} onChange={(v) => updateSelected({ stage: v })} />
                <Field
                  label="完成比例 (%)"
                  value={textOf(selected.completionPct)}
                  onChange={(v) => updateSelected({ completionPct: numberOrNull(v) ?? 0 })}
                />
                <Field
                  label="发烧图 · 开工月数（fcdMonth）"
                  value={textOf(selected.fcdMonth)}
                  onChange={(v) => updateSelected({ fcdMonth: numberOrNull(v) })}
                />
                <Field
                  label="发烧图 · 年底目标完成%（targetPct）"
                  value={textOf(selected.targetPct)}
                  onChange={(v) => updateSelected({ targetPct: numberOrNull(v) })}
                />
                <Field label="计划日期" value={textOf(selected.planDate)} onChange={(v) => updateSelected({ planDate: v || null })} />
                <Field
                  label="实际或预测日期"
                  value={textOf(selected.actualOrForecastDate)}
                  onChange={(v) => updateSelected({ actualOrForecastDate: v || null })}
                />
                <SelectField
                  label="关注级别"
                  value={textOf(selected.attention)}
                  options={[
                    ['normal', '正常'],
                    ['watch', '关注'],
                    ['alert', '预警'],
                  ]}
                  onChange={(v) => updateSelected({ attention: v })}
                />
                <Field
                  label="关注说明"
                  value={textOf(selected.attentionText)}
                  onChange={(v) => updateSelected({ attentionText: v })}
                />
                <div className="admin-field-full">
                  <Field
                    label="发烧图 · 延误/偏差原因（delayReason）"
                    value={textOf(selected.delayReason)}
                    onChange={(v) => updateSelected({ delayReason: v })}
                  />
                </div>
                <Field label="近期进展" value={textOf(selected.recent)} onChange={(v) => updateSelected({ recent: v })} />
                <Field label="下一步" value={textOf(selected.next)} onChange={(v) => updateSelected({ next: v })} />
                <div className="admin-field-full">
                  <Field label="风险说明" value={textOf(selected.risk)} onChange={(v) => updateSelected({ risk: v })} />
                </div>
              </div>
            )}

            {tab === 'cost' && (
              <div className="adm-grid-2">
                <Field label="机组名称" value={textOf(selected.unitName)} onChange={(v) => updateSelected({ unitName: v })} />
                <Field label="分组" value={textOf(selected.group)} onChange={(v) => updateSelected({ group: v })} />
                <Field label="阶段" value={textOf(selected.stage)} onChange={(v) => updateSelected({ stage: v })} />
                <Field
                  label="批准概算"
                  value={textOf(selected.approvedBudget)}
                  onChange={(v) => updateSelected({ approvedBudget: numberOrNull(v) ?? 0 })}
                />
                <Field
                  label="投资"
                  value={textOf(selected.investment)}
                  onChange={(v) => updateSelected({ investment: numberOrNull(v) ?? 0 })}
                />
                <Field
                  label="超期%"
                  value={textOf(selected.overrunPct)}
                  onChange={(v) => updateSelected({ overrunPct: numberOrNull(v) ?? 0 })}
                />
                <Field
                  label="超概%"
                  value={textOf(selected.overcostPct)}
                  onChange={(v) => updateSelected({ overcostPct: numberOrNull(v) ?? 0 })}
                />
                <SelectField
                  label="投资口径"
                  value={textOf(selected.investmentKind)}
                  options={[
                    ['actual', '实际'],
                    ['forecast', '预测'],
                  ]}
                  onChange={(v) => updateSelected({ investmentKind: v, series: v })}
                />
              </div>
            )}

            <div className="adm-batch-bar">
              <span style={{ fontSize: 12, fontWeight: 700, color: '#1f7a4d' }}>
                ✓ 结构化字段校验就绪 · 修改后请点击上方「保存草稿」或「发布新批次」
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="field">
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Array<[string, string]>
  onChange: (value: string) => void
}) {
  return (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}
