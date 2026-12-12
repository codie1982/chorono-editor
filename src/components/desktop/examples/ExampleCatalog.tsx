'use client'

import { useEffect, useState } from 'react'
import { desktopExamples, type ExampleCard, type ExampleDetails, type ExampleSelection } from './desktopExamples'

type CatalogView = { items: ExampleCard[]; more: boolean }
type LoadState<T> = { result?: T; error?: string }

const empty = 'desktop-empty-projects'
const button = 'desktop-project-button'

/** Browse the public catalog separately from the user's local project folders.
 * A selected variant is delivered to the same controller as deep-link opens. */
export function ExampleCatalog({ onOpen, onBack, busy }: {
  onOpen(selection: ExampleSelection): Promise<boolean>
  onBack(): void
  busy: boolean
}) {
  const [page, setPage] = useState(1)
  const [reload, setReload] = useState(0)
  const [selected, setSelected] = useState<ExampleCard>()
  const [list, setList] = useState<LoadState<CatalogView>>({})
  const [details, setDetails] = useState<LoadState<ExampleDetails>>({})

  useEffect(() => {
    const api = desktopExamples()
    if (!api) return
    let active = true
    setList({})
    void api.list(page).then(
      result => { if (active) setList({ result }) },
      error => { if (active) setList({ error: (error as Error).message }) },
    )
    return () => { active = false }
  }, [page, reload])

  useEffect(() => {
    const api = desktopExamples()
    if (!api || !selected) return
    let active = true
    setDetails({})
    void api.inspect(selected.collection, selected.slug).then(
      result => { if (active) setDetails({ result }) },
      error => { if (active) setDetails({ error: (error as Error).message }) },
    )
    return () => { active = false }
  }, [selected, reload])

  const failure = selected ? details.error : list.error
  const loading = selected ? !details.result && !failure : !list.result && !failure
  return <section className="desktop-recent" aria-labelledby="example-catalog-title" aria-busy={loading || busy}>
    <div className="desktop-project-column-title">
      <h2 id="example-catalog-title">{selected?.title ?? 'Examples'}</h2>
      <button type="button" className={button} disabled={busy}
        onClick={() => selected ? setSelected(undefined) : onBack()}>{selected ? 'Back to Examples' : 'Back to Updates'}</button>
    </div>
    {failure && <div className={empty} role="alert">
      <p>{failure}</p>
      <button type="button" className={button} onClick={() => setReload(value => value + 1)}>Try again</button>
    </div>}
    {loading && <p className={empty} role="status">Loading examples…</p>}
    {selected && details.result && <>
      <p className={empty}>{details.result.description}</p>
      {details.result.variants.length ? <ul aria-label="Project variants">
        {details.result.variants.map(variant => <li key={variant.key}>
          <button type="button" className={button} disabled={busy}
            onClick={() => void onOpen({ collection: selected.collection, slug: selected.slug, variant: variant.key })}>Open {variant.label}</button>
        </li>)}
      </ul> : <p className={empty}>There is no editable project for this example.</p>}
    </>}
    {!selected && list.result && <>
      {list.result.items.length ? <ul>
        {list.result.items.map(item => <li key={item.collection + '/' + item.slug} className="desktop-recent-row">
          <button type="button" className="desktop-project-card" disabled={busy} onClick={() => { setDetails({}); setSelected(item) }}>
            <span><strong>{item.title}</strong><small>{item.description}</small></span>
          </button>
        </li>)}
      </ul> : <p className={empty}>No published examples.</p>}
      {(page > 1 || list.result.more) && <nav aria-label="Examples pages" className="desktop-home-actions">
        <button type="button" className={button} disabled={busy || page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button>
        <button type="button" className={button} disabled={busy || !list.result.more} onClick={() => setPage(value => value + 1)}>Next</button>
      </nav>}
    </>}
  </section>
}
