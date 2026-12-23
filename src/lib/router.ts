import { useEffect, useState } from 'react'

export function currentPath() {
  return window.location.pathname || '/'
}

export function navigate(to: string) {
  const url = new URL(to, window.location.origin)
  window.history.pushState({}, '', url.pathname + url.search + url.hash)
  window.dispatchEvent(new PopStateEvent('popstate'))
  if (url.hash) {
    requestAnimationFrame(() => {
      document.querySelector(url.hash)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  } else {
    window.scrollTo(0, 0)
  }
}

export function usePath() {
  const [path, setPath] = useState(currentPath)
  useEffect(() => {
    const onPop = () => setPath(currentPath())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return path
}
