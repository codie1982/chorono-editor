'use client'
import { useRef, useState } from 'react'
import type { ChronoScene, Keyframe, Track } from '@/lib/types'
import { DEFAULT_TIMELINE_SETTINGS } from '@/lib/types'
import { applyKeyframeBatch, type KeyCollisionPolicy } from '@/lib/timeline/authoring/keyframeBatch'
import { makeBulkMoveKfCmd, makeDeleteKfCmd, makeUpdateEasingCmd, makeUpdateKfValueCmd, type KfMove } from '@/lib/editor/commands-keyframe'
import TimelineRuler from '@/components/timeline/TimelineRuler'
import TimelineKeyframe from '@/components/timeline/TimelineKeyframe'
import KeyframeSpreadsheet from '@/components/timeline/KeyframeSpreadsheet'
import { useTimelineViewport } from '@/components/timeline/hooks/useTimelineViewport'
import { useKeyframeDrag } from '@/components/timeline/hooks/useKeyframeDrag'
import type { ModelClipEditor } from './ModelContentTimeline'
import { detailButton } from './DetailWorkspaceShell'
import { modelTrackPresentation } from '@/lib/model3d/animation/modelTrackPresentation'
import type { ModelSelection } from '@/lib/model3d/inspection/types'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import { modelPathFromTrack, modelSelectionName, modelTrackBelongsToSelection } from '@/lib/model3d/animation/modelTrackScope'
import { DopeSheetNotes, DopeSheetNoteFlags } from '@/components/dope-sheet/DopeSheetNotes'
import { DopeSheetCommands } from '@/components/dope-sheet/DopeSheetCommands'
import { DopeSheetRangeBar } from '@/components/dope-sheet/DopeSheetRangeBar'
import { useDopeSheetAuthoring } from '@/components/dope-sheet/useDopeSheetAuthoring'
import { BulkEditPolicyControl } from '@/components/timeline/authoring/BulkEditPolicyControl'
import { sameKeyTime } from '@/lib/timeline/authoring/keyTimePolicy'
import { useTimelineMarquee } from '@/components/timeline/hooks/useTimelineMarquee'

type KeyRow = { kind: 'group' | 'section'; id: string; label: string; tracks: Track[] }
  | { kind: 'track'; id: string; label: string; track: Track; color: string }

/** Reuses the main editor's ruler, captured-pointer key dragging, collision
 * policy, easing commands and numeric key sheet. Only this owner's bound clip
 * can be edited. Previews are cancelled on unmount; one gesture is one local
 * history step and never publishes a main-scene mutation.
 */
export function ModelContentKeys({ model, view = 'timeline', selection, selectionName, onSelectObject }: { model: ModelClipEditor; view?: 'timeline' | 'dope'; selection?: ModelSelection; selectionName?: string; onSelectObject?(selection: ModelSelection): void }) {
  const { editor, timeline: clip, context, selectedKeys, setSelectedKeys, playback } = model
  const timeline = clip!, durationMs = timeline.durationMs
  const viewport = useTimelineViewport(durationMs)
  // Gesture-local index: avoid searching each track/key for every moving key
  // on each preview. Cleared with the gesture; never part of source/history.
  const base = useRef<{ scene: ChronoScene; keys: Map<string, Omit<KfMove, 'toMs'>> } | null>(null)
  const [sheet, setSheet] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [selectedOnly, setSelectedOnly] = useState(true)
  const [animatedOnly, setAnimatedOnly] = useState(false)
  const [settings, setSettings] = useState(DEFAULT_TIMELINE_SETTINGS)
  const [collisionPolicy, setCollisionPolicy] = useState<KeyCollisionPolicy>('reject')
  const [positioned, setPositioned] = useState(false)
  const scopedTracks = timeline.tracks.filter(track => modelTrackBelongsToSelection(track.target, selectedOnly ? selection : undefined)
    && (!animatedOnly || track.keyframes.length > 0))
  const selectedName = selectionName ?? modelSelectionName(model.previewLayer.model3d, selection)
  const groups = new Map<string, Map<string, Track[]>>()
  for (const track of scopedTracks) {
    const path = modelPathFromTrack(track.target)!, label = modelTrackPresentation(model.previewLayer.model3d, path)
    const group = (selectedOnly ? selectedName : null) ?? label.group
    if (query && !`${group} ${label.section} ${label.label}`.toLowerCase().includes(query.toLowerCase())) continue
    const sections = groups.get(group) ?? new Map<string, Track[]>()
    sections.set(label.section, [...(sections.get(label.section) ?? []), track]); groups.set(group, sections)
  }
  if (selectedName && selectedOnly && !groups.size) groups.set(selectedName, new Map())
  const rows: KeyRow[] = []
  for (const [group, sections] of Array.from(groups.entries())) {
    const groupId = `group:${group}`, groupTracks = Array.from(sections.values()).flat()
    rows.push({ kind: 'group', id: groupId, label: group, tracks: groupTracks })
    if (view === 'timeline' || collapsed.has(groupId)) continue
    for (const [section, tracks] of Array.from(sections.entries())) {
      const sectionId = `${groupId}:${section}`
      rows.push({ kind: 'section', id: sectionId, label: section, tracks })
      if (collapsed.has(sectionId)) continue
      for (const track of tracks) {
        const info = modelTrackPresentation(model.previewLayer.model3d, modelPathFromTrack(track.target)!)
        rows.push({ kind: 'track', id: track.target, label: `${info.label}${info.unit ? ` · ${info.unit}` : ''}`, track, color: info.color })
      }
    }
  }
  const visibleTracks = rows.flatMap(row => row.kind === 'group' ? row.tracks : [])
  const all = visibleTracks.flatMap(track => track.keyframes.map(kf => ({ track, kf })))
  const tools = useDopeSheetAuthoring({
    editor, timeline, context, targets: visibleTracks.map(track => track.target), selectedKeys, onSelect: setSelectedKeys,
    playheadMs: playback.currentTimeMs, playing: playback.isPlaying, collisionPolicy,
    clipboardRef: model.dopeClipboard, sharedKeys: model.keyClipboard,
  })
  const frameMs = 1000 / editor.scene.composition.frameRate
  const timingLabel = (ms: number) => ({ text: tools.frames ? `${+(ms / frameMs).toFixed(3)} frames` : `${+ms.toFixed(3)} milliseconds`,
    subframe: !sameKeyTime(ms, Math.round(ms / frameMs) * frameMs) })
  const snapStep = settings.snapEnabled && settings.snapToFrame ? frameMs : 0
  const activeKeys = all.filter(item => selectedKeys.has(item.kf.id))
  const contentRows = useRef<HTMLDivElement>(null)
  const marquee = useTimelineMarquee({ container: contentRows, labelWidth: 0, context: `${timeline.id}:${view}:${tools.mode}`,
    selectedIds: new Set(activeKeys.map(item => item.kf.id)), onSelect: setSelectedKeys,
    hitTest: box => new Set(rows.flatMap((row, index) => {
      const y = index * 28 + 14
      if (y < box.y || y > box.y + box.h) return []
      const tracks = row.kind === 'track' ? [row.track] : row.tracks
      return tracks.flatMap(track => track.keyframes.filter(key => {
        const x = viewport.msToScreenPx(key.timeMs)
        return x >= box.x && x <= box.x + box.w
      }).map(key => key.id))
    })),
  })
  const toggle = (id: string) => setCollapsed(current => { const next = new Set(current); next.has(id) ? next.delete(id) : next.add(id); return next })
  const selectObject = (track: Track) => {
    const path = modelPathFromTrack(track.target)!, primitive = path.match(/^model3d\.modeling\.objectsById\.([^.]+)\./)
    const node = path.match(/^model3d\.content\.instances\.([^.]+)\.(?:nodes|jointRotations)\.([^.]+)(?:\.|$)/)
    if (primitive) onSelectObject?.({ instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: primitive[1] })
    else if (node) onSelectObject?.({ instanceId: node[1], nodeId: node[2] })
    else {
      const instance = path.match(/^model3d\.content\.instances\.([^.]+)\./)?.[1]
      const firstNode = instance && Object.keys(model.previewLayer.model3d?.content?.instances[instance]?.nodes ?? {})[0]
      if (instance && firstNode) onSelectObject?.({ instanceId: instance, nodeId: firstNode })
    }
  }
  const select = (id: string, shift: boolean) => setSelectedKeys(previous => {
    const next = shift ? new Set(previous) : new Set<string>(); next.has(id) ? next.delete(id) : next.add(id); return next
  })
  const groupPress = useRef<{ leader: string; ids: readonly string[] }>()
  const drag = useKeyframeDrag({ timeline, durationMs, frameRate: editor.scene.composition.frameRate, settings,
    clientXToMs: viewport.clientXToMs,
    onBegin: () => {
      playback.handlePause()
      const scene = editor.getCommittedScene(), keys = new Map<string, Omit<KfMove, 'toMs'>>()
      for (const track of scene.timelines.find(item => item.id === timeline.id)!.tracks) for (const key of track.keyframes) {
        keys.set(key.id, { timelineId: timeline.id, target: track.target, kfId: key.id, fromMs: key.timeMs })
      }
      base.current = { scene, keys }; editor.beginTransaction()
    },
    onPreview: moves => {
      if (!base.current) return
      const snapshot = base.current
      try { editor.previewTransaction(applyKeyframeBatch(snapshot.scene, { moves: Object.entries(moves).map(([id, toMs]) => ({ ...snapshot.keys.get(id)!, toMs })) }, { context, collisionPolicy })) }
      catch (failure) { editor.previewTransaction(snapshot.scene); model.setError(failure instanceof Error ? failure.message : String(failure)) }
    },
    onCommit: moves => {
      try { editor.commitTransaction(makeBulkMoveKfCmd(moves.map(move => ({ ...move, target: move.trackTarget })), { context, collisionPolicy })) }
      catch (failure) { editor.cancelTransaction(); model.setError(failure instanceof Error ? failure.message : String(failure)) }
      base.current = null
    },
    onCancel: () => { editor.cancelTransaction(); base.current = null }, onLoneClick: (id, shift) => {
      const press = groupPress.current
      groupPress.current = undefined
      if (press?.leader === id) setSelectedKeys(previous => new Set((shift ? Array.from(previous) : []).concat(press.ids)))
      else select(id, shift)
    },
  })
  const begin = (event: React.PointerEvent<HTMLElement>, items: typeof all, summary = false) => {
    if (event.button !== 0 || editor.isTransactionActive() || !items.length) return
    groupPress.current = summary ? { leader: items[0].kf.id, ids: items.map(item => item.kf.id) } : undefined
    const snapshots = items.map(item => ({ kfId: item.kf.id, trackTarget: item.track.target, timelineId: timeline.id, originalMs: item.kf.timeMs }))
    drag.beginDrag(event, snapshots[0], items.every(item => selectedKeys.has(item.kf.id))
      ? activeKeys.map(item => ({ kfId: item.kf.id, trackTarget: item.track.target, timelineId: timeline.id, originalMs: item.kf.timeMs })) : snapshots)
  }
  const remove = (target: string, kf: Keyframe) => editor.dispatchCommand(makeDeleteKfCmd(timeline.id, target, kf, context))
  const easing = (target: string, kf: Keyframe, type: Keyframe['easing']['type']) => editor.dispatchCommand(makeUpdateEasingCmd(timeline.id, target, kf.id, kf.easing,
    type === 'customBezier' ? { type, bezier: kf.easing.bezier ?? { cx1: .25, cy1: .1, cx2: .25, cy2: 1 } } : { type }, context))
  const trackLabel = (track: Track) => { const info = modelTrackPresentation(model.previewLayer.model3d, modelPathFromTrack(track.target)!); return `${info.group} · ${info.section} · ${info.label}` }
  return <div className="flex h-full min-h-0 flex-col bg-[#0b1423] text-slate-200" onKeyDown={tools.onKeyDown}>
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-700/70 px-3 py-1">
      <span className="font-medium text-cyan-200">{selection ? selectedName ?? 'Selected object' : '3D scene overview'}</span>
      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">{visibleTracks.length} channels · {all.length} keys</span>
      <button className={detailButton} disabled={!all.length} onClick={() => setSelectedKeys(new Set(all.filter(item => tools.targets.includes(item.track.target)).map(item => item.kf.id)))}>Select keys</button>
      <button className={detailButton} disabled={!activeKeys.length} aria-pressed={sheet} onClick={() => setSheet(!sheet)}>Key properties</button>
      {view === 'dope' && <>
        <button className={detailButton} aria-pressed={selectedOnly} onClick={() => setSelectedOnly(current => !current)}>Selected Only</button>
        <button className={detailButton} aria-pressed={animatedOnly} onClick={() => setAnimatedOnly(current => !current)}>Animated Only</button>
        <button className={detailButton} aria-pressed={settings.snapEnabled} onClick={() => setSettings(current => ({ ...current, snapEnabled: !current.snapEnabled }))}>Snap</button>
        <BulkEditPolicyControl policy={collisionPolicy} onChange={setCollisionPolicy} />
      </>}
      {view === 'dope' && <input aria-label="Search 3D channels" value={query} onChange={event => setQuery(event.target.value)}
        className="ml-auto min-w-0 w-40 rounded border border-slate-600 bg-[#101b2d] px-2 py-1 text-slate-100 focus-visible:outline-2 focus-visible:outline-cyan-300" placeholder="Find 3D channel" />}
      <div className="ml-auto flex items-center gap-1" role="group" aria-label="Timeline zoom">
        <button className={detailButton} aria-label="Zoom out timeline" disabled={viewport.zoomFactor <= 1} onClick={() => viewport.setZoomFactor(viewport.zoomFactor / 1.5)}>−</button>
        <button className={detailButton} aria-label="Fit timeline" onClick={() => { viewport.setZoomFactor(1); viewport.setScrollLeftPx(0) }}>Fit</button>
        <button className={detailButton} aria-label="Zoom in timeline" onClick={() => viewport.setZoomFactor(viewport.zoomFactor * 1.5)}>+</button>
      </div>
    </div>
    {view === 'dope' && <><DopeSheetCommands tools={tools} fps={editor.scene.composition.frameRate} durationMs={durationMs}
      settings={settings} onSettings={setSettings} positioned={positioned} onPositioned={setPositioned} />
      <DopeSheetNotes key={timeline.id} timeline={timeline} editor={editor} playheadMs={playback.currentTimeMs}
        frameMs={tools.frames ? frameMs : 0} locked={tools.locked} onSeek={playback.handleSeek} /></>}
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      <div className="w-64 shrink-0 border-r border-slate-700/70 text-slate-200"><div className="h-6 border-b border-slate-700/70 bg-[#101b2d] px-2 text-[10px] leading-6 uppercase tracking-wider text-slate-400">Object / animated property</div>{rows.map(row => row.kind === 'track'
        ? <button key={row.id} type="button" onClick={event => view === 'dope'
          ? tools.selectChannels([row.track.target], event.shiftKey || event.metaKey || event.ctrlKey) : selectObject(row.track)}
          onDoubleClick={() => selectObject(row.track)} aria-pressed={view === 'dope' ? tools.selectedChannels.has(row.track.target) : undefined}
          className={`flex h-7 w-full items-center gap-2 truncate border-t border-slate-800 text-left hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-cyan-300 ${view === 'dope' ? 'pl-8' : 'pl-3'}`} title={row.label}>
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: row.color }} /><span className="truncate">{row.label}</span><span className="ml-auto shrink-0 pr-2 text-[10px] text-slate-400">{row.track.keyframes.length}</span></button>
        : <button key={row.id} type="button" aria-expanded={!collapsed.has(row.id)} onClick={() => toggle(row.id)}
          className={`flex h-7 w-full items-center truncate border-t border-slate-700 bg-[#14243a] text-left font-medium hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-cyan-300 ${row.kind === 'section' ? 'pl-5 text-slate-300' : 'pl-2 text-cyan-200'}`}>
          <span aria-hidden="true" className="mr-2">{collapsed.has(row.id) ? '▸' : '▾'}</span><span className="truncate">{row.label}</span><span className="ml-auto shrink-0 pr-2 text-[10px] text-slate-400">{row.tracks.length}</span></button>)}
      </div>
      <div ref={viewport.trackAreaRef} className="min-w-0 flex-1 overflow-hidden" onWheel={viewport.onWheel}>
        <div className="relative">
        <TimelineRuler frameStepMs={view === 'dope' && tools.frames ? frameMs : undefined} durationMs={durationMs} currentTimeMs={playback.currentTimeMs} totalContentPx={viewport.totalContentPx}
          scrollLeftPx={viewport.scrollLeftPx} msToScreenPx={viewport.msToScreenPx} clientXToMs={viewport.clientXToMs} onSeek={playback.handleSeek}
          onRangeSelect={(startMs, endMs, additive) => {
            const range = { ...tools.range, startMs, endMs }
            if (tools.mode === 'time') {
              const snap = (time: number) => snapStep && !additive ? Math.min(durationMs, Math.round(time / snapStep) * snapStep) : time
              tools.selectTime({ ...range, startMs: snap(startMs), endMs: snap(endMs) }, [])
            }
            else setSelectedKeys(new Set([...(additive ? activeKeys.map(item => item.kf.id) : []),
              ...all.filter(item => item.kf.timeMs >= startMs && item.kf.timeMs <= endMs).map(item => item.kf.id)]))
          }} />
        {view === 'dope' && <DopeSheetNoteFlags markers={timeline.markers} toX={viewport.msToScreenPx} onSeek={playback.handleSeek} />}
        </div>
        <div ref={contentRows} tabIndex={0} aria-label="3D timing grid" className="relative min-h-12 outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-cyan-300"
          {...(view === 'dope' && tools.mode === 'keys' && !tools.locked ? marquee.bindings : {})}>
        {rows.map(row => <div key={row.id} className={`relative h-7 border-t ${row.kind === 'track' ? 'border-gray-800' : 'border-slate-700 bg-[#14243a]'}`}>
          <span className="absolute inset-y-0 w-px bg-sky-400 pointer-events-none" style={{ left: viewport.msToScreenPx(playback.currentTimeMs) }} />
          {view === 'dope' && tools.mode === 'ranges' && row.kind === 'track' && <DopeSheetRangeBar track={row.track} label={row.label}
            stepMs={snapStep} durationMs={durationMs} toX={viewport.msToScreenPx} toMs={viewport.clientXToMs}
            onChoose={range => tools.selectTime(range, [row.track.target])}
            onApply={range => tools.editRange(positioned ? 'position-range' : 'move-range', range, [row.track.target])} disabled={tools.locked} />}
          {(view !== 'dope' || tools.mode === 'keys') && (row.kind !== 'track' ? Array.from(new Set(row.tracks.flatMap(track => track.keyframes.map(key => key.timeMs)))).map(timeMs => {
            const items = row.tracks.flatMap(track => track.keyframes.filter(key => key.timeMs === timeMs).map(kf => ({ track, kf })))
            const ids = items.map(item => item.kf.id), firstPreview = drag.previewMs[ids[0]]
            const time = view === 'dope' ? timingLabel(timeMs) : { text: `${timeMs} ms`, subframe: false }
            return <button key={timeMs} type="button" aria-label={`${ids.length} keys at ${time.text} in ${row.label}${time.subframe ? ' · subframe' : ''}`}
              title={`${ids.length} keys · ${time.text}`} data-subframe={time.subframe || undefined} aria-pressed={ids.every(id => selectedKeys.has(id))}
              onPointerDown={event => begin(event, items, true)} onClick={event => { if (event.detail === 0) setSelectedKeys(new Set(ids)) }}
              className={`absolute top-2 h-2 w-2 rotate-45 border border-amber-200 focus-visible:outline-2 focus-visible:outline-cyan-300 ${ids.every(id => selectedKeys.has(id)) ? 'bg-cyan-400' : 'bg-amber-400'}`}
              style={{ left: viewport.msToScreenPx(firstPreview ?? timeMs) - 4 }}>
              {time.subframe && <span className="pointer-events-none absolute inset-0.5 rounded-full bg-slate-900" />}
            </button>
          }) : row.track.keyframes.map(kf => <TimelineKeyframe key={kf.id} kf={kf} x={viewport.msToScreenPx(kf.timeMs)} isSelected={selectedKeys.has(kf.id)} isDragging={drag.previewMs[kf.id] !== undefined}
            timingLabel={view === 'dope' ? timingLabel(kf.timeMs) : undefined} onSelect={shift => select(kf.id, shift)} onDelete={() => remove(row.track.target, kf)} onSetEasing={type => easing(row.track.target, kf, type)} onDoubleClick={() => { setSelectedKeys(new Set([kf.id])); setSheet(true) }}
            onPointerDown={event => {
              const group = selectedKeys.has(kf.id) ? all.filter(item => selectedKeys.has(item.kf.id)) : [{ track: row.track, kf }]
              begin(event, [{ track: row.track, kf }, ...group.filter(item => item.kf.id !== kf.id)])
            }} />))}
        </div>)}
        {view === 'dope' && tools.mode === 'time' && tools.range.endMs > tools.range.startMs && <div data-dope-time-selection=""
          className="pointer-events-none absolute inset-y-0 bg-cyan-400/15" style={{ left: viewport.msToScreenPx(tools.range.startMs),
            width: viewport.msToScreenPx(tools.range.endMs) - viewport.msToScreenPx(tools.range.startMs) }} />}
        {marquee.box && <div className="pointer-events-none absolute z-30 border border-blue-400 bg-blue-500/15"
          style={{ left: marquee.box.x, top: marquee.box.y, width: marquee.box.w, height: marquee.box.h }} />}
        {!all.length && <p className="px-3 py-3 text-slate-400">{selection ? 'This object has no keys in this clip. Set a key on one of its properties.' : 'Select a 3D object or set scene and camera keys.'}</p>}
        </div>
      </div>
    </div>
    {sheet && <div className="max-h-40 shrink-0 overflow-auto border-t border-slate-700"><KeyframeSpreadsheet rows={activeKeys.map(({ track, kf }) => ({
      kfId: kf.id, trackTarget: track.target,
      label: trackLabel(track),
      timeMs: kf.timeMs, value: typeof kf.value === 'number' ? kf.value : null, easingType: kf.easing.type,
    }))} onClose={() => setSheet(false)}
      onUpdateTime={(id, target, from, to) => editor.dispatchCommand(makeBulkMoveKfCmd([{ timelineId: timeline.id, target, kfId: id, fromMs: from, toMs: to }], { context, collisionPolicy }))}
      onUpdateValue={(id, target, from, to) => editor.dispatchCommand(makeUpdateKfValueCmd(timeline.id, target, id, from, to, context))}
      onUpdateEasing={(id, target, type) => { const item = all.find(item => item.kf.id === id); if (item) easing(target, item.kf, type) }}
      onDelete={(id, target) => { const item = all.find(item => item.kf.id === id); if (item) remove(target, item.kf) }} />
    </div>}
  </div>
}
