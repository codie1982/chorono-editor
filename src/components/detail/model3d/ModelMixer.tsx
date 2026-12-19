'use client'
import { useState } from 'react'
import { parseTrackTarget } from '@/lib/timeline/TrackTargetParser'
import { bakeModelMix, type MixerStrip } from '@/lib/model3d/animation/modelMixer'
import { detailButton } from '../DetailWorkspaceShell'
import type { ModelClipEditor } from '../ModelContentTimeline'
import { ModelNumber } from './ModelNumber'

/** A local strip list for an explicit mixdown. Reorder with buttons or
 * drag. Edits affect no clips until the ordinary draft command succeeds. */
export function ModelMixer({ model }: { model: ModelClipEditor }) {
  const [rows, setRows] = useState<MixerStrip[]>([])
  const [sceneRoot, setSceneRoot] = useState(false)
  const [fps, setFps] = useState(24)
  const [name, setName] = useState('Mixdown')
  const { editor, change, select, setError } = model
  const clips = editor.scene.timelines
  function move(i: number, j: number) {
    if (i === j || !rows[i] || !rows[j]) return
    const next = rows.slice()
    next.splice(j, 0, ...next.splice(i, 1))
    setRows(next)
  }
  function bake() {
    try {
      const id = 'mix_' + crypto.randomUUID()
      const mixed = bakeModelMix(editor.scene, { strips: rows, root: sceneRoot ? 'scene' : 'clip' }, id, name, fps)
      change('Bake animation mix', () => mixed)
      select(id)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <details className="max-h-56 overflow-auto text-xs">
      <summary className="w-fit cursor-pointer py-1 text-cyan-200">Animation Mixer</summary>
      <div className="flex flex-wrap gap-1">
        {clips.map((clip) => (
          <button
            type="button"
            className={detailButton}
            key={clip.id}
            disabled={rows.length >= 32}
            onClick={() =>
              setRows([
                ...rows,
                {
                  clipId: clip.id,
                  startMs: Math.max(0, ...rows.map((r) => r.startMs + ((r.outMs - r.inMs) * r.repeats) / r.speed)),
                  inMs: 0,
                  outMs: clip.durationMs,
                  speed: 1,
                  repeats: 1,
                  curve: 'smooth',
                  fadeMs: 0,
                },
              ])
            }
          >
            + {('name' in clip && String(clip.name)) || clip.id}
          </button>
        ))}
      </div>
      <p className="py-1 text-slate-300">
        Higher numbers take priority. Overlap strips to blend. Source clips stay intact.
      </p>
      {rows.map((s, i) => {
        const clip = clips.find((c) => c.id === s.clipId)
        const patch = (value: Partial<MixerStrip>) =>
          setRows(rows.map((row, k) => (k === i ? { ...s, ...value } : row)))
        const paths =
          clip?.tracks.filter((t) => t.keyframes.length).map((t) => parseTrackTarget(t.target)!.propertyPath) ?? []
        return (
          <fieldset
            className="border-t border-slate-600 py-1"
            key={i}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const from = e.dataTransfer.getData('application/x-chorono-strip')
              if (from) move(Number(from), i)
            }}
          >
            <legend
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/x-chorono-strip', String(i))}
              className="cursor-grab"
            >
              {i + 1} · {clip ? ('name' in clip ? String(clip.name) : clip.id) : 'Missing clip'}
            </legend>
            <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(130px,1fr))]">
              {(['startMs', 'inMs', 'outMs', 'speed', 'repeats', 'fadeMs'] as const).map((key) => (
                <ModelNumber
                  key={key}
                  label={key.replace('Ms', '')}
                  value={s[key]}
                  step={key === 'speed' ? 0.1 : 1}
                  unit={key.endsWith('Ms') ? 'ms' : undefined}
                  min={key === 'speed' ? 0.01 : key === 'repeats' ? 1 : 0}
                  max={key === 'speed' ? 16 : key === 'repeats' ? 100 : 86400000}
                  integer={key === 'repeats'}
                  onChange={(value) => patch({ [key]: value })}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              <select
                className={detailButton}
                aria-label="Fade curve"
                value={s.curve}
                onChange={(e) => patch({ curve: e.target.value === 'smooth' ? 'smooth' : 'linear' })}
              >
                <option value="smooth">Smooth</option>
                <option value="linear">Linear</option>
              </select>
              <button className={detailButton} disabled={!i} onClick={() => move(i, i - 1)}>
                Up
              </button>
              <button className={detailButton} disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}>
                Down
              </button>
              <button className={detailButton} onClick={() => setRows(rows.filter((_, k) => k !== i))}>
                Remove
              </button>
            </div>
            <details>
              <summary className="cursor-pointer">Bone and channel mask · {s.mask?.length ?? 'All'}</summary>
              {paths.map((p) => (
                <label className="block break-all" key={p}>
                  <input
                    type="checkbox"
                    checked={!s.mask || s.mask.includes(p)}
                    onChange={(e) =>
                      patch({
                        mask: e.target.checked
                          ? [...(s.mask ?? []), p]
                          : (s.mask ?? paths).filter((item) => item !== p),
                      })
                    }
                  />{' '}
                  {p}
                </label>
              ))}
            </details>
          </fieldset>
        )
      })}
      <div className="flex flex-wrap items-center gap-2 py-1">
        <label>
          <input type="checkbox" checked={sceneRoot} onChange={(e) => setSceneRoot(e.target.checked)} /> Scene owns
          root translation
        </label>
        <ModelNumber label="FPS" value={fps} min={1} max={120} step={1} resetValue={24} onChange={setFps} />
        <input
          aria-label="New clip name"
          className="w-32 bg-slate-800 p-1"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
        />
        <button className={detailButton} disabled={!rows.length || !name.trim()} onClick={bake}>
          Bake to new clip
        </button>
      </div>
    </details>
  )
}
