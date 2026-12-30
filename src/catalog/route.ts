import { useSyncExternalStore } from 'react'
import { CATALOG, type TechniqueId } from './catalog'

// Hash routes work on any static host, with no server rewrites.
const PREFIX = '#/golpes/'

export const techniqueHref = (id: TechniqueId) => `${PREFIX}${id}`

export function parseRoute(hash: string): TechniqueId | null {
  const id = hash.startsWith(PREFIX) ? hash.slice(PREFIX.length) : ''
  return (Object.values(CATALOG).flat() as string[]).includes(id) ? (id as TechniqueId) : null
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

export const useRoute = () => parseRoute(useSyncExternalStore(subscribe, () => window.location.hash))
