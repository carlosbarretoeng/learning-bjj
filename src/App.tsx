import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { loadDraft, newTechnique, saveDraft } from './animation/editor'
import { TECHNIQUES } from './animation/techniques'
import { searchCatalog, type TechniqueId } from './catalog/catalog'
import { techniqueHref, useRoute } from './catalog/route'

// Loaded on demand: three.js is much larger than the rest of the app.
const TechniqueViewer = lazy(() => import('./animation/TechniqueViewer'))

const status = (id: TechniqueId) => (TECHNIQUES[id] ? 'watch' : loadDraft(id) ? 'draft' : 'soon')

export default function App() {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const route = useRoute()
  // A new draft lives in the browser's storage: this asks for another look at it.
  const [, setCreated] = useState(0)
  const groups = searchCatalog(query, (key) => t(key as string))

  if (route && status(route) !== 'soon') {
    return (
      <Suspense fallback={<p>{t('viewer.loading')}</p>}>
        <TechniqueViewer key={route} id={route} onClose={() => (window.location.hash = '')} />
      </Suspense>
    )
  }

  if (route) return <Create key={route} id={route} onCreated={() => setCreated((n) => n + 1)} />

  return (
    <main>
      <header>
        <h1>{t('app.title')}</h1>
        <input type="search" aria-label={t('home.search')} placeholder={t('home.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </header>
      {groups.length === 0 && <p>{t('home.empty')}</p>}
      {groups.map(({ category, ids }) => (
        <section key={category}>
          <h2>{t(`category.${category}`)}</h2>
          <ul>
            {ids.map((id) => (
              <li key={id}>
                <a className={status(id) === 'soon' ? 'technique soon' : 'technique'} href={techniqueHref(id)}>
                  {t(`technique.${id}`)}
                  <small>{t(`home.${status(id)}`)}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}

/** A technique nobody has animated yet: it can be started from any position already recorded. */
function Create({ id, onCreated }: { id: TechniqueId; onCreated: () => void }) {
  const { t } = useTranslation()
  const [choice, setChoice] = useState(0)
  const positions = Object.values(TECHNIQUES).flatMap(({ captions, frames }) =>
    frames.filter((f) => !f.tween).map((frame, i) => ({ frame, title: captions['pt-BR'][i].title })),
  )
  return (
    <main>
      <a href="#/">{t('actions.back')}</a>
      <h1>{t(`technique.${id}`)}</h1>
      <p>{t('home.soon')}</p>
      <label>
        {t('home.from')}
        <select value={choice} onChange={(e) => setChoice(Number(e.target.value))}>
          {positions.map((position, i) => <option key={i} value={i}>{position.title}</option>)}
        </select>
      </label>
      <button
        onClick={() => {
          saveDraft(id, newTechnique(positions[choice].frame, positions[choice].title))
          onCreated()
        }}
      >
        {t('home.create')}
      </button>
    </main>
  )
}
