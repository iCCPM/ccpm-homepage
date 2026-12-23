import { navigate } from '../lib/router'

export function ModuleEntry({ href, label }: { href: string; label: string }) {
  const displayLabel = label.includes('→') ? label : `${label} →`
  return (
    <a
      className="module-entry link-action"
      href={href}
      onClick={(e) => {
        e.preventDefault()
        navigate(href)
      }}
    >
      {displayLabel}
    </a>
  )
}
