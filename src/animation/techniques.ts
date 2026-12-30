import type { TechniqueId } from '../catalog/catalog'
import type { Technique } from './editor'

/** One file per technique in ./techniques, written by the editor's save button. */
const files = import.meta.glob<Technique>('./techniques/*.json', { eager: true, import: 'default' })

/** Also updated on save, so a new technique shows up without reloading. */
export const TECHNIQUES: Partial<Record<TechniqueId, Technique>> = Object.fromEntries(
  Object.entries(files).map(([path, technique]) => [path.slice('./techniques/'.length, -'.json'.length), technique]),
)
