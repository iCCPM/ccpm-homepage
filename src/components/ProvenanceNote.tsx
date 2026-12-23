import type { Provenance } from '../api/client'

export function ExampleBanner({ text = '示例数据，非生产数据' }: { text?: string }) {
  return <div className="example-banner" role="status">{text}</div>
}

export function ProvenanceNote({ p }: { p?: Provenance | null }) {
  if (!p) return null
  return (
    <div className="provenance">
      <span>来源：{p.sourceLabel}</span>
      <span>口径：{p.口径}</span>
      <span>单位：{p.unit}</span>
      <span>更新：{p.updatedAt}</span>
      {p.snapshotBatch && <span>批次：{p.snapshotBatch}</span>}
    </div>
  )
}

export function SoftLink({
  href,
  configured,
  children,
  className,
}: {
  href: string | null
  configured: boolean
  children: React.ReactNode
  className?: string
}) {
  if (!configured || !href) {
    return (
      <button
        type="button"
        className={className}
        disabled
        title="CCPM_SYSTEM_URL 未配置，待接入"
      >
        <span>{children}</span>
      </button>
    )
  }
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}
