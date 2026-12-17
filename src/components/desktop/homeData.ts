import { useEffect, useState } from 'react'
import { desktopHub, type CloudProject, type HubOverview } from './desktopHub'
import type { DesktopProject } from './desktopProjects'

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 })

/** Match the Web Hub's decimal unit scale, including fractional bytes per display unit. */
export function storageSize(bytes: number) {
  const unit = bytes ? Math.min(5, Math.floor(Math.log10(bytes) / 3)) : 0
  return number.format(bytes / 1000 ** unit) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB', 'PB'][unit]
}

export type RecentCard = { local?: DesktopProject; cloud?: CloudProject; date: string }

/** Prefer local folders that belong to this exact account and project.
 * Identical names or a copied folder UUID alone never establish a link. */
export function recentCards(local: DesktopProject[], data?: HubOverview): RecentCard[] {
  const links = new Map(data?.linked.map(({ key, id }) => [key, id]))
  const remote = new Map(data?.recent?.map(item => [item.projectId, item]))
  const cards: RecentCard[] = local.map(folder => {
    const cloud = links.get(folder.key) === folder.id ? remote.get(folder.id) : undefined
    if (cloud) remote.delete(folder.id)
    return { local: folder, cloud, date: folder.openedAt }
  })
  for (const cloud of Array.from(remote.values())) cards.push({ cloud, date: cloud.updatedAt })
  return cards.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 4)
}

/** Discard old owners synchronously, coalesce sync bursts and never initiate
 * a sync or gallery mutation to refresh the dashboard. */
export function useHomeData(owner?: string) {
  const api = desktopHub()
  const [tick, setTick] = useState(0)
  const [result, setResult] = useState<{ owner: string; tick: number; data?: HubOverview }>()
  const refresh = () => setTick(value => value + 1)
  useEffect(() => {
    if (!owner || !api) { setResult(undefined); return }
    let alive = true
    void api.dashboard(owner).then(data => {
      if (alive) setResult({ owner, tick, data })
    }, () => { if (alive) setResult({ owner, tick }) })
    return () => { alive = false }
  }, [owner, tick, api])
  useEffect(() => {
    if (!owner || !api) return
    let timer: number | undefined
    const cancel = api.onSync((_key, state) => {
      if (state.status !== 'synced') return
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, 400)
    })
    return () => { cancel(); window.clearTimeout(timer) }
  }, [owner, api])
  const value = result?.owner === owner && result?.tick === tick ? result : undefined
  return { data: value?.data, loading: !!owner && !value, refresh }
}
