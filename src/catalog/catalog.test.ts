import { describe, expect, it } from 'vitest'
import ptBR from '../i18n/pt-BR.json'
import { CATALOG, searchCatalog } from './catalog'

const label = (key: string) => {
  const [group, id] = key.split('.')
  return (ptBR as unknown as Record<string, Record<string, string>>)[group][id]
}

describe('searchCatalog', () => {
  it('has a name for every technique', () => {
    for (const id of Object.values(CATALOG).flat()) expect(label(`technique.${id}`)).toBeTruthy()
  })

  it('ignores accents and matches names or categories', () => {
    expect(searchCatalog('triangulo', label)).toEqual([{ category: 'submission', ids: ['triangle'] }])
    expect(searchCatalog('raspagens', label)[0].ids).toHaveLength(CATALOG.sweep.length)
    expect(searchCatalog('xyz', label)).toEqual([])
  })
})
