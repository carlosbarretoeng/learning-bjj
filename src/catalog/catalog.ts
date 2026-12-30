/** Built-in list of techniques. Names live in i18n under `technique.<id>`. */
export const CATALOG = {
  escape: ['upa', 'elbowKnee', 'sideControlEscape', 'backEscape'],
  sweep: ['scissorSweep', 'hipBump', 'pendulumSweep'],
  pass: ['toreando', 'kneeSlice', 'doubleUnder'],
  submission: ['armbar', 'triangle', 'kimura', 'guillotine', 'rearNakedChoke', 'crossCollarChoke'],
  takedown: ['doubleLeg', 'singleLeg', 'osotoGari'],
} as const

export type Category = keyof typeof CATALOG
export type TechniqueId = (typeof CATALOG)[Category][number]

/** Techniques that already have a 3D animation. */
export const ANIMATED: ReadonlySet<TechniqueId> = new Set(['upa'])

const normalize = (text: string) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()

/** Categories with the techniques whose name, or category name, matches the query. */
export function searchCatalog(query: string, label: (key: string) => string) {
  const wanted = normalize(query)
  return (Object.keys(CATALOG) as Category[])
    .map((category) => {
      const whole = normalize(label(`category.${category}`)).includes(wanted)
      const ids: TechniqueId[] = CATALOG[category].filter((id) => whole || normalize(label(`technique.${id}`)).includes(wanted))
      return { category, ids }
    })
    .filter((group) => group.ids.length > 0)
}
