import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ANIMATED, searchCatalog } from './catalog/catalog'
import { techniqueHref, useRoute } from './catalog/route'

// Loaded on demand: three.js is much larger than the rest of the app.
const UpaViewer = lazy(() => import('./animation/UpaViewer'))

export default function App() {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const route = useRoute()
  const groups = searchCatalog(query, (key) => t(key as string))

  if (route === 'upa') {
    return (
      <Suspense fallback={<p>{t('upa.loading')}</p>}>
        <UpaViewer onClose={() => (window.location.hash = '')} />
      </Suspense>
    )
  }

  if (route) {
    return (
      <main>
        <a href="#/">{t('actions.back')}</a>
        <h1>{t(`technique.${route}`)}</h1>
        <p>{t('home.soon')}</p>
      </main>
    )
  }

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
                <a className={ANIMATED.has(id) ? 'technique' : 'technique soon'} href={techniqueHref(id)}>
                  {t(`technique.${id}`)}
                  <small>{t(ANIMATED.has(id) ? 'home.watch' : 'home.soon')}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}
