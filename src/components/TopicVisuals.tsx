import type { TopicMetricItem, TopicStepItem } from '../api/client'

export interface TopicStageDef {
  id: 'civil' | 'lift' | 'install' | 'commission'
  code: string
  label: string
  short: string
  color: string
  soft: string
}

export interface TopicIconDef {
  id: 'auto-weld' | 'open-top' | 'modular' | 'civil' | 'coastal' | 'digital'
  label: string
  stage: TopicStageDef['id']
  summary: string
}

export const TOPIC_STAGES: TopicStageDef[] = [
  {
    id: 'civil',
    code: '01',
    label: '01 土建施工',
    short: '土建施工',
    color: '#0b2545',
    soft: '#e8eef5',
  },
  {
    id: 'lift',
    code: '02',
    label: '02 穹顶与重件吊装',
    short: '穹顶与重件吊装',
    color: '#1f5fbf',
    soft: '#eef3f8',
  },
  {
    id: 'install',
    code: '03',
    label: '03 核岛/常规岛安装',
    short: '核岛/常规岛安装',
    color: '#2563a6',
    soft: '#e8f1fa',
  },
  {
    id: 'commission',
    code: '04',
    label: '04 联合调试与数字化移交',
    short: '调试与数字化移交',
    color: '#1f7a4d',
    soft: '#e3f3eb',
  },
]

export const TOPIC_ICONS: TopicIconDef[] = [
  {
    id: 'auto-weld',
    label: '主管道自动焊',
    stage: 'install',
    summary: '全位置窄间隙 TIG 轨道焊与 PAUT 扇扫检测',
  },
  {
    id: 'open-top',
    label: '开顶法吊装',
    stage: 'lift',
    summary: '敞顶安全壳垂直吊装主设备与穹顶后置封顶',
  },
  {
    id: 'modular',
    label: '模块化建造',
    stage: 'civil',
    summary: '厂外预制拼装、SPMT 转运与核岛格间就位',
  },
  {
    id: 'civil',
    label: '核岛土建',
    stage: 'civil',
    summary: '核岛筏基浇筑、钢衬里筒体与预应力结构',
  },
  {
    id: 'coastal',
    label: '海工取排水',
    stage: 'civil',
    summary: '造岛机围堰平台、取排水隧洞与滨海装备',
  },
  {
    id: 'digital',
    label: '三维数字化移交',
    stage: 'commission',
    summary: '3D 模型挂载系统移交包 (TOP) 与尾项闭环',
  },
]

export function normalizeTopicStage(stageId?: string, title = '', id = ''): TopicStageDef['id'] {
  if (stageId === 'civil' || stageId === 'lift' || stageId === 'install' || stageId === 'commission') {
    return stageId
  }
  const key = `${stageId || ''} ${id} ${title}`
  if (key.includes('开顶') || key.includes('吊装') || key.includes('穹顶') || key.includes('dome') || key.includes('lift') || key.includes('open-top')) {
    return 'lift'
  }
  if (key.includes('自动焊') || key.includes('安装') || key.includes('主管道') || key.includes('weld')) {
    return 'install'
  }
  if (key.includes('调试') || key.includes('移交') || key.includes('数字') || key.includes('digital')) {
    return 'commission'
  }
  return 'civil'
}

export function inferTopicIcon(heroIcon?: string, id = '', title = ''): TopicIconDef['id'] {
  const validIds: TopicIconDef['id'][] = ['auto-weld', 'open-top', 'modular', 'civil', 'coastal', 'digital']
  const key = `${id} ${title}`
  // If heroIcon is explicitly set to a non-default icon, respect it; if it's default 'open-top', check title/id for better match on legacy seeds
  if (heroIcon && validIds.includes(heroIcon as TopicIconDef['id'])) {
    if (heroIcon !== 'open-top' || key.includes('开顶') || key.includes('吊装') || key.includes('open-top') || key.includes('heavy-lift')) {
      return heroIcon as TopicIconDef['id']
    }
  }
  if (key.includes('自动焊') || key.includes('主管道') || key.includes('weld')) return 'auto-weld'
  if (key.includes('模块') || key.includes('modular')) return 'modular'
  if (key.includes('海工') || key.includes('造岛') || key.includes('取排水') || key.includes('island') || key.includes('coastal')) return 'coastal'
  if (key.includes('数字') || key.includes('移交') || key.includes('三维') || key.includes('digital')) return 'digital'
  if (key.includes('土建') || key.includes('筏基') || key.includes('civil')) return 'civil'
  return 'open-top'
}

function renderBlueprintGrid(patternId: string) {
  return (
    <>
      <defs>
        <pattern id={patternId} width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e2eaf2" strokeWidth="0.75" />
        </pattern>
      </defs>
      <rect width="560" height="220" fill="#f4f7fa" />
      <rect width="560" height="220" fill={`url(#${patternId})`} />
    </>
  )
}

function AutoWeldSvg({ uid }: { uid: string }) {
  return (
    <svg viewBox="0 0 560 220" width="100%" style={{ display: 'block' }} role="img" aria-label="核岛主管道全位置窄间隙自动焊与 PAUT 扇扫检测原理图">
      {renderBlueprintGrid(`bp-aw-${uid}`)}
      {/* 标题角标 */}
      <rect x="16" y="14" width="236" height="24" rx="5" fill="#ffffff" stroke="rgba(11,37,69,0.12)" />
      <text x="26" y="30" fontSize="11" fontWeight="700" fill="#0b2545">A. 窄间隙 TIG 轨道焊剖面 + PAUT 扇扫</text>

      {/* 左侧主管道断面 */}
      <rect x="28" y="64" width="184" height="32" rx="3" fill="#dce5ef" stroke="#0b2545" strokeWidth="1.5" />
      <rect x="28" y="150" width="184" height="32" rx="3" fill="#dce5ef" stroke="#0b2545" strokeWidth="1.5" />
      <rect x="28" y="96" width="184" height="54" fill="#eef3f8" stroke="#8eabc8" strokeWidth="1" strokeDasharray="4 3" />
      <text x="116" y="127" textAnchor="middle" fontSize="11" fontWeight="700" fill="#3d4754">DN800 主管道内腔 (冷/热段)</text>

      {/* 右侧主管道断面 */}
      <rect x="234" y="64" width="184" height="32" rx="3" fill="#dce5ef" stroke="#0b2545" strokeWidth="1.5" />
      <rect x="234" y="150" width="184" height="32" rx="3" fill="#dce5ef" stroke="#0b2545" strokeWidth="1.5" />
      <rect x="234" y="96" width="184" height="54" fill="#eef3f8" stroke="#8eabc8" strokeWidth="1" strokeDasharray="4 3" />

      {/* U型窄间隙坡口与多层焊道 */}
      <polygon points="212,64 234,64 229,96 217,96" fill="#fff6df" stroke="#d97706" strokeWidth="1.3" />
      <line x1="215" y1="74" x2="231" y2="74" stroke="#d97706" strokeWidth="1.4" />
      <line x1="216" y1="84" x2="230" y2="84" stroke="#d97706" strokeWidth="1.4" />
      <polygon points="217,150 229,150 234,182 212,182" fill="#e3f3eb" stroke="#1f7a4d" strokeWidth="1.3" />
      <line x1="215" y1="162" x2="231" y2="162" stroke="#1f7a4d" strokeWidth="1.2" />
      <line x1="214" y1="172" x2="232" y2="172" stroke="#1f7a4d" strokeWidth="1.2" />

      {/* 轨道焊机头 */}
      <rect x="196" y="42" width="54" height="16" rx="4" fill="#1f5fbf" />
      <text x="223" y="53.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#ffffff">TIG 轨道头</text>
      <line x1="223" y1="58" x2="223" y2="66" stroke="#d97706" strokeWidth="2.2" />
      <circle cx="223" cy="67" r="3" fill="#d97706" />

      {/* PAUT 相控阵探头与绿色扇扫波束 */}
      <rect x="256" y="52" width="38" height="12" rx="3" fill="#1f7a4d" />
      <text x="275" y="61" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#ffffff">PAUT</text>
      <polygon points="270,64 220,96 232,96" fill="#1f7a4d" fillOpacity="0.24" stroke="#1f7a4d" strokeWidth="1.1" strokeDasharray="3 2" />
      <text x="318" y="127" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1f7a4d">相控阵超声无损扇扫</text>

      {/* 右侧参数闭环面板 */}
      <rect x="434" y="34" width="112" height="162" rx="8" fill="#ffffff" stroke="rgba(11,37,69,0.14)" />
      <text x="490" y="54" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b2545">数字化工艺闭环</text>
      <rect x="444" y="66" width="92" height="28" rx="5" fill="#eef3f8" />
      <text x="490" y="79" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1f5fbf">热输入闭环控制</text>
      <text x="490" y="90" textAnchor="middle" fontSize="8.5" fill="#5a6570">电流/送丝自动记录</text>
      <rect x="444" y="102" width="92" height="28" rx="5" fill="#e3f3eb" />
      <text x="490" y="115" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1f7a4d">PAUT 替代 RT</text>
      <text x="490" y="126" textAnchor="middle" fontSize="8.5" fill="#5a6570">无辐射清场干扰</text>
      <rect x="444" y="138" width="92" height="28" rx="5" fill="#fff6df" stroke="#f0d7a2" />
      <text x="490" y="151" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#7a5410">窄间隙坡口减量</text>
      <text x="490" y="162" textAnchor="middle" fontSize="8.5" fill="#7a5410">熔敷量显著降低</text>

      {/* 底部标尺 */}
      <line x1="28" y1="200" x2="418" y2="200" stroke="#8eabc8" strokeWidth="1" />
      <text x="223" y="213" textAnchor="middle" fontSize="10" fill="#5a6570">全位置 360° 轨道焊接 + 在线检测同步（工程示意图）</text>
    </svg>
  )
}

function OpenTopSvg({ uid }: { uid: string }) {
  return (
    <svg viewBox="0 0 560 220" width="100%" style={{ display: 'block' }} role="img" aria-label="核岛开顶法垂直吊装原理图">
      {renderBlueprintGrid(`bp-ot-${uid}`)}
      <rect x="16" y="12" width="248" height="24" rx="5" fill="#ffffff" stroke="rgba(11,37,69,0.12)" />
      <text x="26" y="28" fontSize="11" fontWeight="700" fill="#0b2545">A. 核岛开顶法垂直引入主设备剖面</text>

      {/* 地坪线 */}
      <line x1="20" y1="194" x2="540" y2="194" stroke="#8eabc8" strokeWidth="1.5" />
      <text x="28" y="209" fontSize="10" fill="#5a6570">±0.00m 厂坪标高</text>

      {/* 3200t 主履带吊 */}
      <rect x="52" y="178" width="78" height="16" rx="4" fill="#0b2545" />
      <rect x="64" y="162" width="44" height="16" rx="3" fill="#2563a6" />
      <rect x="40" y="166" width="20" height="14" rx="2" fill="#5a6570" />
      <line x1="94" y1="162" x2="268" y2="30" stroke="#1f5fbf" strokeWidth="4.2" strokeLinecap="round" />
      <line x1="104" y1="166" x2="275" y2="36" stroke="#1f5fbf" strokeWidth="2" strokeLinecap="round" />
      <line x1="56" y1="166" x2="268" y2="30" stroke="#8eabc8" strokeWidth="1.2" strokeDasharray="4 3" />
      {/* 吊钩与钢绳 */}
      <line x1="268" y1="30" x2="268" y2="66" stroke="#0b2545" strokeWidth="1.8" />
      <rect x="260" y="62" width="16" height="8" rx="2" fill="#0b2545" />

      {/* 敞顶安全壳筒体 */}
      <rect x="190" y="80" width="16" height="114" fill="#dce5ef" stroke="#0b2545" strokeWidth="1.5" />
      <rect x="330" y="80" width="16" height="114" fill="#dce5ef" stroke="#0b2545" strokeWidth="1.5" />
      <rect x="206" y="174" width="124" height="20" fill="#e8eef5" stroke="#0b2545" strokeWidth="1.3" />
      {/* 内部堆芯支座 */}
      <rect x="240" y="148" width="56" height="26" rx="3" fill="#ffffff" stroke="#5a6570" strokeWidth="1.2" />
      <text x="268" y="165" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#3d4754">堆坑/支座</text>

      {/* 吊装中的 RPV / SG 主设备 */}
      <rect x="248" y="76" width="40" height="52" rx="10" fill="#eef3f8" stroke="#1f5fbf" strokeWidth="2" />
      <line x1="248" y1="90" x2="288" y2="90" stroke="#1f5fbf" strokeWidth="1.1" />
      <line x1="248" y1="114" x2="288" y2="114" stroke="#1f5fbf" strokeWidth="1.1" />
      <text x="268" y="106" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#1f5fbf">RPV/SG</text>
      {/* 垂直下降绿色箭头 */}
      <line x1="268" y1="130" x2="268" y2="145" stroke="#1f7a4d" strokeWidth="2.2" />
      <polygon points="263,141 273,141 268,148" fill="#1f7a4d" />

      {/* 右侧地面预拼穹顶（待后置封顶） */}
      <path d="M 386 194 A 66 56 0 0 1 518 194 Z" fill="#e3f3eb" stroke="#1f7a4d" strokeWidth="1.6" strokeDasharray="5 3" />
      <text x="452" y="175" textAnchor="middle" fontSize="11" fontWeight="700" fill="#1f7a4d">地面预拼穹顶</text>
      <text x="452" y="189" textAnchor="middle" fontSize="9.5" fill="#5a6570">主设备就位后整体封顶</text>
      <path d="M 452 134 C 446 92, 396 68, 344 74" fill="none" stroke="#1f7a4d" strokeWidth="1.6" strokeDasharray="4 3" />
      <polygon points="348,69 338,75 349,79" fill="#1f7a4d" />

      {/* 左侧吊机标注气泡 */}
      <rect x="24" y="48" width="136" height="36" rx="6" fill="#eef3f8" stroke="#1f5fbf" strokeWidth="1" />
      <text x="92" y="64" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0b2545">3200t 级主履带吊</text>
      <text x="92" y="78" textAnchor="middle" fontSize="9.5" fill="#1f5fbf">敞顶垂直引入 · 解除串联</text>
    </svg>
  )
}

function ModularSvg({ uid }: { uid: string }) {
  return (
    <svg viewBox="0 0 560 220" width="100%" style={{ display: 'block' }} role="img" aria-label="核电模块化建造与 SPMT 转运就位原理图">
      {renderBlueprintGrid(`bp-md-${uid}`)}
      <rect x="16" y="12" width="240" height="24" rx="5" fill="#ffffff" stroke="rgba(11,37,69,0.12)" />
      <text x="26" y="28" fontSize="11" fontWeight="700" fill="#0b2545">A. 工厂预制 → SPMT 转运 → 核岛格间就位</text>

      {/* 左侧预制工厂 */}
      <rect x="26" y="70" width="136" height="106" rx="5" fill="#ffffff" stroke="#0b2545" strokeWidth="1.5" />
      <polygon points="20,70 94,42 168,70" fill="#e8eef5" stroke="#0b2545" strokeWidth="1.5" />
      <rect x="42" y="92" width="44" height="32" rx="3" fill="#e3f3eb" stroke="#1f7a4d" strokeWidth="1.5" />
      <text x="64" y="112" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1f7a4d">CA01</text>
      <rect x="98" y="92" width="44" height="32" rx="3" fill="#eef3f8" stroke="#1f5fbf" strokeWidth="1.5" />
      <text x="120" y="112" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1f5fbf">CA20</text>
      <rect x="42" y="134" width="100" height="28" rx="3" fill="#f7f9fb" stroke="#8eabc8" strokeWidth="1.2" />
      <text x="92" y="152" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#3d4754">管道/结构一体预装</text>
      <text x="94" y="196" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b2545">01 厂外拼装车间</text>

      {/* 中间 SPMT 转运 */}
      <line x1="172" y1="124" x2="314" y2="124" stroke="#1f7a4d" strokeWidth="2.2" strokeDasharray="6 3" />
      <polygon points="310,118 322,124 310,130" fill="#1f7a4d" />
      <rect x="196" y="86" width="96" height="30" rx="5" fill="#e3f3eb" stroke="#1f7a4d" strokeWidth="1.5" />
      <text x="244" y="105" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1f7a4d">整体模块包</text>
      {/* SPMT 平板车 */}
      <rect x="200" y="132" width="88" height="12" rx="3" fill="#0b2545" />
      {[210, 228, 246, 264, 280].map((cx) => (
        <circle key={cx} cx={cx} cy="148" r="4.5" fill="#3d4754" />
      ))}
      <text x="244" y="170" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1f7a4d">SPMT 准时化转运</text>
      <text x="244" y="185" textAnchor="middle" fontSize="9.5" fill="#5a6570">减少高空散装交叉</text>

      {/* 右侧核岛结构格间 */}
      <rect x="334" y="54" width="198" height="122" rx="5" fill="#ffffff" stroke="#0b2545" strokeWidth="1.6" />
      <line x1="334" y1="94" x2="532" y2="94" stroke="#8eabc8" strokeWidth="1.2" />
      <line x1="334" y1="135" x2="532" y2="135" stroke="#8eabc8" strokeWidth="1.2" />
      <line x1="400" y1="54" x2="400" y2="176" stroke="#8eabc8" strokeWidth="1.2" />
      <line x1="466" y1="54" x2="466" y2="176" stroke="#8eabc8" strokeWidth="1.2" />
      <rect x="342" y="100" width="50" height="28" rx="3" fill="#e3f3eb" stroke="#1f7a4d" strokeWidth="1.6" />
      <text x="367" y="118" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1f7a4d">已就位</text>
      <rect x="408" y="61" width="50" height="26" rx="3" fill="#eef3f8" stroke="#1f5fbf" strokeWidth="1.6" />
      <text x="433" y="78" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#1f5fbf">吊装中</text>
      <rect x="474" y="100" width="50" height="28" rx="3" fill="#fff6df" stroke="#d97706" strokeWidth="1.4" strokeDasharray="3 2" />
      <text x="499" y="118" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#7a5410">待对接</text>
      <text x="433" y="196" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b2545">03 核岛格间整体吊装就位</text>
    </svg>
  )
}

function CivilSvg({ uid }: { uid: string }) {
  return (
    <svg viewBox="0 0 560 220" width="100%" style={{ display: 'block' }} role="img" aria-label="核岛土建筏基与钢衬里筒体施工示意">
      {renderBlueprintGrid(`bp-cv-${uid}`)}
      <rect x="16" y="12" width="234" height="24" rx="5" fill="#ffffff" stroke="rgba(11,37,69,0.12)" />
      <text x="26" y="28" fontSize="11" fontWeight="700" fill="#0b2545">A. 核岛筏基浇筑与筒体滑模/钢衬里</text>

      {/* 岩基与垫层 */}
      <rect x="48" y="172" width="464" height="22" rx="3" fill="#dce2e8" stroke="#5a6570" strokeWidth="1.2" />
      <text x="280" y="187" textAnchor="middle" fontSize="10" fontWeight="700" fill="#3d4754">核安全级基岩与防水垫层 (-12.00m)</text>

      {/* 核岛大体积混凝土筏基 FCD */}
      <rect x="78" y="138" width="404" height="34" rx="4" fill="#eef3f8" stroke="#0b2545" strokeWidth="1.6" />
      <line x1="212" y1="138" x2="212" y2="172" stroke="#1f5fbf" strokeWidth="1.2" strokeDasharray="4 2" />
      <line x1="348" y1="138" x2="348" y2="172" stroke="#1f5fbf" strokeWidth="1.2" strokeDasharray="4 2" />
      <text x="145" y="159" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0b2545">FCD 浇筑区 I</text>
      <text x="280" y="159" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1f5fbf">核心筏基配筋与温控</text>
      <text x="415" y="159" textAnchor="middle" fontSize="10" fontWeight="700" fill="#0b2545">FCD 浇筑区 III</text>

      {/* 钢衬里与安全壳筒体环带 */}
      <rect x="152" y="56" width="22" height="82" fill="#2563a6" fillOpacity="0.16" stroke="#1f5fbf" strokeWidth="1.5" />
      <rect x="386" y="56" width="22" height="82" fill="#2563a6" fillOpacity="0.16" stroke="#1f5fbf" strokeWidth="1.5" />
      <line x1="174" y1="84" x2="386" y2="84" stroke="#1f7a4d" strokeWidth="1.6" strokeDasharray="5 3" />
      <line x1="174" y1="112" x2="386" y2="112" stroke="#1f7a4d" strokeWidth="1.6" strokeDasharray="5 3" />
      <rect x="218" y="64" width="124" height="34" rx="6" fill="#ffffff" stroke="#1f5fbf" strokeWidth="1.2" />
      <text x="280" y="79" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0b2545">钢衬里模块分层爬升</text>
      <text x="280" y="92" textAnchor="middle" fontSize="9.5" fill="#1f7a4d">土建与预埋件同步交安</text>

      {/* 右侧标高尺 */}
      <line x1="504" y1="56" x2="504" y2="172" stroke="#0b2545" strokeWidth="1.3" />
      <text x="510" y="62" fontSize="9.5" fontWeight="700" fill="#0b2545">+45m</text>
      <text x="510" y="142" fontSize="9.5" fontWeight="700" fill="#0b2545">±0.0m</text>
      <text x="510" y="174" fontSize="9.5" fill="#5a6570">-12m</text>
    </svg>
  )
}

function CoastalSvg({ uid }: { uid: string }) {
  return (
    <svg viewBox="0 0 560 220" width="100%" style={{ display: 'block' }} role="img" aria-label="沿海取排水隧洞与海工造岛装备原理图">
      {renderBlueprintGrid(`bp-co-${uid}`)}
      <rect x="16" y="12" width="234" height="24" rx="5" fill="#ffffff" stroke="rgba(11,37,69,0.12)" />
      <text x="26" y="28" fontSize="11" fontWeight="700" fill="#0b2545">A. 沿海取排水隧洞与造岛机海工协同</text>

      {/* 海平面与海水 */}
      <rect x="230" y="90" width="306" height="58" fill="#dcebf7" />
      <path d="M 230 90 Q 255 84 280 90 T 330 90 T 380 90 T 430 90 T 480 90 T 536 90" fill="none" stroke="#1f5fbf" strokeWidth="1.8" />
      <text x="488" y="82" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1f5fbf">外海潮位线</text>

      {/* 厂址陆域与海床 */}
      <polygon points="24,78 230,78 258,148 536,148 536,204 24,204" fill="#e8eef5" stroke="#0b2545" strokeWidth="1.3" />

      {/* 岸上循环水泵房 */}
      <rect x="44" y="48" width="94" height="30" rx="4" fill="#ffffff" stroke="#0b2545" strokeWidth="1.5" />
      <text x="91" y="67" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0b2545">联合泵房 (PX)</text>

      {/* 造岛机/自升式海工平台 */}
      <rect x="304" y="60" width="96" height="22" rx="4" fill="#1f5fbf" />
      <text x="352" y="75" textAnchor="middle" fontSize="10" fontWeight="700" fill="#ffffff">海工造岛装备平台</text>
      <line x1="318" y1="82" x2="318" y2="148" stroke="#0b2545" strokeWidth="3.5" />
      <line x1="386" y1="82" x2="386" y2="148" stroke="#0b2545" strokeWidth="3.5" />
      <rect x="334" y="138" width="36" height="16" rx="2" fill="#fff6df" stroke="#d97706" strokeWidth="1.4" />
      <text x="352" y="149" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#7a5410">沉箱</text>

      {/* 深海取排水隧洞 */}
      <path d="M 91 78 L 91 174 L 444 174 L 444 134" fill="none" stroke="#1f7a4d" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.22" />
      <path d="M 91 78 L 91 174 L 444 174 L 444 134" fill="none" stroke="#1f7a4d" strokeWidth="2.2" strokeDasharray="6 4" />
      <rect x="424" y="120" width="40" height="18" rx="4" fill="#1f7a4d" />
      <text x="444" y="132.5" textAnchor="middle" fontSize="9" fontWeight="700" fill="#ffffff">取水口</text>
      <text x="268" y="191" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#1f7a4d">盾构/顶管取排水隧洞并行推进（避开海面风浪窗口）</text>
    </svg>
  )
}

function DigitalHandoverSvg({ uid }: { uid: string }) {
  return (
    <svg viewBox="0 0 560 220" width="100%" style={{ display: 'block' }} role="img" aria-label="三维数字化移交与系统移交包闭环图">
      {renderBlueprintGrid(`bp-dg-${uid}`)}
      <rect x="16" y="12" width="234" height="24" rx="5" fill="#ffffff" stroke="rgba(11,37,69,0.12)" />
      <text x="26" y="28" fontSize="11" fontWeight="700" fill="#0b2545">A. 3D 模型挂载系统移交包 (TOP) 架构</text>

      {/* 左侧 3D 核岛数字孪生线框 */}
      <g transform="translate(36, 52)">
        <rect x="0" y="0" width="152" height="132" rx="8" fill="#0b2545" />
        <polygon points="76,20 128,44 76,68 24,44" fill="#1f5fbf" fillOpacity="0.45" stroke="#60a5fa" strokeWidth="1.5" />
        <polygon points="24,44 76,68 76,106 24,82" fill="#1f5fbf" fillOpacity="0.25" stroke="#60a5fa" strokeWidth="1.3" />
        <polygon points="128,44 76,68 76,106 128,82" fill="#1f7a4d" fillOpacity="0.32" stroke="#4ade80" strokeWidth="1.3" />
        <text x="76" y="122" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#ffffff">全厂 3D 工程模型</text>
      </g>

      {/* 中间数据总线 */}
      <line x1="188" y1="118" x2="254" y2="118" stroke="#1f5fbf" strokeWidth="2.4" />
      <polygon points="250,113 260,118 250,123" fill="#1f5fbf" />
      <rect x="196" y="92" width="52" height="18" rx="4" fill="#eef3f8" stroke="#1f5fbf" />
      <text x="222" y="104.5" textAnchor="middle" fontSize="9" fontWeight="700" fill="#1f5fbf">KKS 编码</text>

      {/* 右侧三大数字化移交包 */}
      {[
        { y: 46, color: '#1f5fbf', bg: '#eef3f8', title: 'TOP-01 安装电子质保包', sub: '焊缝/无损检验/材质单自动挂接' },
        { y: 98, color: '#d97706', bg: '#fff6df', title: 'TOP-02 调试尾项消缺闭环', sub: 'A/B/C 类尾项在线签审清零' },
        { y: 150, color: '#1f7a4d', bg: '#e3f3eb', title: 'TOP-03 移交生产数字底座', sub: '一键交接运维台账与三维导航' },
      ].map((pkg) => (
        <g key={pkg.title}>
          <rect x="266" y={pkg.y} width="268" height="42" rx="8" fill="#ffffff" stroke="rgba(11,37,69,0.14)" />
          <rect x="274" y={pkg.y + 8} width="26" height="26" rx="6" fill={pkg.bg} />
          <path d={`M ${281} ${pkg.y + 21} l 4 4 8 -8`} fill="none" stroke={pkg.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <text x="310" y={pkg.y + 18} fontSize="11.5" fontWeight="700" fill="#0b2545">{pkg.title}</text>
          <text x="310" y={pkg.y + 33} fontSize="9.5" fill="#5a6570">{pkg.sub}</text>
        </g>
      ))}
    </svg>
  )
}

export function TopicHeroSchematic({
  iconId,
  imageData,
  compact = false,
  title,
}: {
  iconId?: string
  imageData?: string | null
  compact?: boolean
  title?: string
}) {
  const resolved = inferTopicIcon(iconId, '', title || '')
  const uid = `${resolved}-${compact ? 'c' : 'f'}`

  if (imageData && imageData.trim()) {
    return (
      <div
        style={{
          position: 'relative',
          background: '#f4f7fa',
          borderRadius: compact ? '8px' : '10px',
          border: '1px solid rgba(11, 37, 69, 0.1)',
          overflow: 'hidden',
          aspectRatio: compact ? '16 / 8' : '16 / 7',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <img
          src={imageData}
          alt={title || '专题工程示意图'}
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
        />
        <span
          style={{
            position: 'absolute',
            right: 8,
            top: 8,
            padding: '2px 8px',
            borderRadius: 999,
            background: 'rgba(11, 37, 69, 0.78)',
            color: '#fff',
            fontSize: 10,
            fontWeight: 700,
          }}
        >
          专题简图
        </span>
      </div>
    )
  }

  return (
    <div
      style={{
        background: '#f4f7fa',
        borderRadius: compact ? '8px' : '10px',
        border: '1px solid rgba(11, 37, 69, 0.1)',
        overflow: 'hidden',
      }}
    >
      {resolved === 'auto-weld' ? (
        <AutoWeldSvg uid={uid} />
      ) : resolved === 'modular' ? (
        <ModularSvg uid={uid} />
      ) : resolved === 'civil' ? (
        <CivilSvg uid={uid} />
      ) : resolved === 'coastal' ? (
        <CoastalSvg uid={uid} />
      ) : resolved === 'digital' ? (
        <DigitalHandoverSvg uid={uid} />
      ) : (
        <OpenTopSvg uid={uid} />
      )}
    </div>
  )
}

const DEFAULT_METRICS: TopicMetricItem[] = [
  {
    label: '关键路径窗口压缩（示例）',
    chartType: 'compare',
    beforeValue: 100,
    afterValue: 76,
    unit: '%',
    deltaText: '压缩约 24%',
  },
  {
    label: '平行作业协同度（示例）',
    chartType: 'arc',
    value: 82,
    unit: '%',
    deltaText: '高协同区间',
  },
  {
    label: '一次验收合格率（示例）',
    chartType: 'ring',
    value: 96,
    unit: '%',
    deltaText: '示范参考口径',
  },
]

export function TopicMetricGauges({ metrics }: { metrics?: TopicMetricItem[] }) {
  const list = Array.isArray(metrics) && metrics.length > 0 ? metrics : DEFAULT_METRICS
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: 12,
      }}
    >
      {list.map((m, idx) => {
        if (m.chartType === 'compare') {
          const before = Number(m.beforeValue ?? 100)
          const after = Number(m.afterValue ?? 75)
          const maxVal = Math.max(before, after, 1)
          const wBefore = Math.round((before / maxVal) * 180)
          const wAfter = Math.round((after / maxVal) * 180)
          return (
            <div
              key={`${m.label}-${idx}`}
              style={{
                background: '#f7f9fb',
                border: '1px solid rgba(11,37,69,0.1)',
                borderRadius: 10,
                padding: '12px 14px',
                display: 'grid',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <strong style={{ fontSize: 13, color: '#0b2545' }}>{m.label}</strong>
                {m.deltaText && (
                  <span
                    style={{
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: '#e3f3eb',
                      color: '#1f7a4d',
                      fontSize: 11,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {m.deltaText}
                  </span>
                )}
              </div>
              <svg viewBox="0 0 260 66" width="100%" style={{ display: 'block' }} role="img" aria-label={m.label}>
                <text x="0" y="18" fontSize="11" fill="#5a6570">传统</text>
                <rect x="36" y="7" width="180" height="14" rx="4" fill="#e4eaf0" />
                <rect x="36" y="7" width={wBefore} height="14" rx="4" fill="#8eabc8" />
                <text x="222" y="18" fontSize="11" fontWeight="700" fill="#3d4754">
                  {before}
                  {m.unit}
                </text>

                <text x="0" y="48" fontSize="11" fontWeight="700" fill="#1f5fbf">优化</text>
                <rect x="36" y="37" width="180" height="14" rx="4" fill="#e4eaf0" />
                <rect x="36" y="37" width={wAfter} height="14" rx="4" fill="#1f7a4d" />
                <text x="222" y="48" fontSize="11" fontWeight="800" fill="#1f7a4d">
                  {after}
                  {m.unit}
                </text>
              </svg>
            </div>
          )
        }

        if (m.chartType === 'arc') {
          const val = Number(m.value ?? 80)
          const pct = Math.max(0, Math.min(100, val > 100 ? 100 : val))
          const arcLen = 141.37
          const filled = (pct / 100) * arcLen
          return (
            <div
              key={`${m.label}-${idx}`}
              style={{
                background: '#f7f9fb',
                border: '1px solid rgba(11,37,69,0.1)',
                borderRadius: 10,
                padding: '12px 14px',
                display: 'grid',
                gap: 6,
                justifyItems: 'center',
              }}
            >
              <strong style={{ fontSize: 13, color: '#0b2545', alignSelf: 'start' }}>{m.label}</strong>
              <svg viewBox="0 0 140 76" width="140" height="76" role="img" aria-label={m.label}>
                <path
                  d="M 25 64 A 45 45 0 0 1 115 64"
                  fill="none"
                  stroke="#e4eaf0"
                  strokeWidth="11"
                  strokeLinecap="round"
                />
                <path
                  d="M 25 64 A 45 45 0 0 1 115 64"
                  fill="none"
                  stroke="#1f5fbf"
                  strokeWidth="11"
                  strokeLinecap="round"
                  strokeDasharray={`${filled.toFixed(1)} ${arcLen}`}
                />
                <text x="70" y="56" textAnchor="middle" fontSize="20" fontWeight="800" fill="#0b2545">
                  {val}
                  <tspan fontSize="11" fill="#5a6570">{m.unit}</tspan>
                </text>
              </svg>
              {m.deltaText && (
                <span style={{ fontSize: 11, fontWeight: 700, color: '#1f5fbf' }}>{m.deltaText}</span>
              )}
            </div>
          )
        }

        // ring gauge
        const val = Number(m.value ?? 92)
        const pct = Math.max(0, Math.min(100, val > 100 ? 100 : val))
        const circ = 2 * Math.PI * 30
        const filled = (pct / 100) * circ
        return (
          <div
            key={`${m.label}-${idx}`}
            style={{
              background: '#f7f9fb',
              border: '1px solid rgba(11,37,69,0.1)',
              borderRadius: 10,
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <svg viewBox="0 0 80 80" width="76" height="76" style={{ flexShrink: 0 }} role="img" aria-label={m.label}>
              <circle cx="40" cy="40" r="30" fill="none" stroke="#e4eaf0" strokeWidth="9" />
              <circle
                cx="40"
                cy="40"
                r="30"
                fill="none"
                stroke="#1f7a4d"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={`${filled.toFixed(1)} ${circ.toFixed(1)}`}
                transform="rotate(-90 40 40)"
              />
              <text x="40" y="44" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0b2545">
                {val}
                <tspan fontSize="9.5" fill="#5a6570">{m.unit}</tspan>
              </text>
            </svg>
            <div style={{ display: 'grid', gap: 4 }}>
              <strong style={{ fontSize: 13, color: '#0b2545' }}>{m.label}</strong>
              {m.deltaText && (
                <span
                  style={{
                    justifySelf: 'start',
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: '#e3f3eb',
                    color: '#1f7a4d',
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  {m.deltaText}
                </span>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

const DEFAULT_STEPS: TopicStepItem[] = [
  { title: '前置设计冻结', tag: '接口确认', detail: '锁定关键接口包络与预埋条件' },
  { title: '厂外/地面预制', tag: '并行制造', detail: '在非关键路径完成主要拼装与试验' },
  { title: '核心窗口引入', tag: '受控作业', detail: '按气象与共享吊机窗口一次就位' },
  { title: '联检移交闭环', tag: '质保归档', detail: '同步电子质保与下道工序交安' },
]

export function TopicStepFlow({ steps }: { steps?: TopicStepItem[] }) {
  const list = Array.isArray(steps) && steps.length > 0 ? steps : DEFAULT_STEPS
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${Math.min(list.length, 4)}, minmax(0, 1fr))`,
        gap: 10,
      }}
      className="tv-step-grid"
    >
      {list.map((s, idx) => (
        <div
          key={`${s.title}-${idx}`}
          style={{
            position: 'relative',
            background: '#f7f9fb',
            border: '1px solid rgba(11, 37, 69, 0.1)',
            borderTop: '3px solid #1f5fbf',
            borderRadius: 10,
            padding: '12px 12px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 24,
                height: 24,
                borderRadius: 6,
                background: '#eef3f8',
                color: '#1f5fbf',
                fontSize: 11,
                fontWeight: 800,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {String(idx + 1).padStart(2, '0')}
            </span>
            {s.tag && (
              <span
                style={{
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: '#ffffff',
                  border: '1px solid rgba(11, 37, 69, 0.12)',
                  color: '#0b2545',
                  fontSize: 10.5,
                  fontWeight: 650,
                }}
              >
                {s.tag}
              </span>
            )}
          </div>
          <h4 style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: '#0b2545', lineHeight: 1.35 }}>
            {s.title}
          </h4>
          {s.detail && (
            <p style={{ margin: 0, fontSize: 12, color: '#3d4754', lineHeight: 1.45 }}>{s.detail}</p>
          )}
          {idx < list.length - 1 && (
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              aria-hidden="true"
              style={{
                position: 'absolute',
                right: -12,
                top: '50%',
                transform: 'translateY(-50%)',
                zIndex: 2,
              }}
              className="tv-step-arrow"
            >
              <path d="M2 7h9M8 3.5L11.5 7 8 10.5" fill="none" stroke="#1f5fbf" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </div>
      ))}
    </div>
  )
}
