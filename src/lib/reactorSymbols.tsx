/** 型号符号：形状和短名表示型号，颜色留给状态 */

export const MODEL_SHAPES = [
  { id: 'HPR1000', label: 'HPR1000', shape: 'circle' as const },
  { id: 'CPR1000', label: 'CPR1000', shape: 'triangle' as const },
  { id: 'EPR', label: 'EPR', shape: 'diamond' as const },
  { id: 'AP1000', label: 'AP1000', shape: 'square' as const },
  { id: 'VVER-1200', label: 'VVER-1200', shape: 'hex' as const },
  { id: 'APR1400', label: 'APR1400', shape: 'ring' as const },
  { id: 'OTHER', label: '其他型号', shape: 'bar' as const },
]

export type ModelShape = (typeof MODEL_SHAPES)[number]['shape']

export function modelShape(model: string): ModelShape {
  return MODEL_SHAPES.find((m) => m.id === model)?.shape || 'bar'
}

export function ReactorSymbolSvg({
  shape,
  fill = '#dce9f7',
  stroke = '#0b2748',
  size = 14,
  shortName,
}: {
  shape: ModelShape
  fill?: string
  stroke?: string
  size?: number
  shortName?: string
}) {
  const s = size
  const h = s / 2
  if (shape === 'circle') {
    return (
      <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
        <circle cx={h} cy={h} r={h - 1.5} fill={fill} stroke={stroke} strokeWidth={1.4} />
      </svg>
    )
  }
  if (shape === 'triangle') {
    return (
      <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
        <polygon
          points={`${h},1.5 ${s - 1.5},${s - 1.5} 1.5,${s - 1.5}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.4}
        />
      </svg>
    )
  }
  if (shape === 'diamond') {
    return (
      <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
        <polygon
          points={`${h},1.2 ${s - 1.2},${h} ${h},${s - 1.2} 1.2,${h}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.4}
        />
      </svg>
    )
  }
  if (shape === 'square') {
    return (
      <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
        <rect x={2} y={2} width={s - 4} height={s - 4} fill={fill} stroke={stroke} strokeWidth={1.4} />
      </svg>
    )
  }
  if (shape === 'hex') {
    const r = h - 1.5
    const pts = Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 3) * i - Math.PI / 6
      return `${h + r * Math.cos(a)},${h + r * Math.sin(a)}`
    }).join(' ')
    return (
      <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
        <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={1.4} />
      </svg>
    )
  }
  if (shape === 'bar') {
    const w = Math.max(s + 18, 36)
    return (
      <svg width={w} height={s} viewBox={`0 0 ${w} ${s}`} aria-hidden>
        <rect x={1} y={h - 4} width={w - 2} height={8} rx={2} fill={fill} stroke={stroke} strokeWidth={1.2} />
        {shortName ? (
          <text x={w / 2} y={h + 3} textAnchor="middle" fontSize={8} fill={stroke}>
            {shortName}
          </text>
        ) : null}
      </svg>
    )
  }
  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
      <circle cx={h} cy={h} r={h - 1.2} fill="none" stroke={stroke} strokeWidth={1.4} />
      <circle cx={h} cy={h} r={h - 4} fill="none" stroke={stroke} strokeWidth={1.2} />
    </svg>
  )
}
