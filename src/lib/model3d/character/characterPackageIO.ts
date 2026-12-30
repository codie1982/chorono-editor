import { assetSourcePool } from '../../asset/sources'
import { portableSceneInScope } from '../../export/portable'
import { editorOutputResources, outputJson, type OutputScope } from '../../export/resources'
import type { TextDownloadResult } from '../../export/text'
import { utf8ByteLength } from '../../format/json'
import { BoundedBinaryReader } from '../../resources/io'
import type { ResourceLease } from '../../resources/residency'
import type { ModelInventory } from '../content/types'
import type { Model3DData } from '../types'
import type { ChronoScene } from '../../types'
import { assertInstanceInventory } from '../content/assertInstanceInventory'
import { modelAssetService } from '../resources/ModelAssetService'
import { assertTextureSetInventory } from '../texture/modelTextureSets'
import { CHARACTER_DECODER, HELPER_CHARACTER_DECODER, type CharacterSampleRate } from './bakedCharacter'
import { CHARACTER_PACKAGE_FORMAT, MAX_CHARACTER_PACKAGE_BYTES, assertBakedCharacterInventory, characterPackageAsset,
  validateCharacterPackage, type CharacterPackage } from './characterPackage'

interface CharacterOutputOptions { signal?: AbortSignal; rate: CharacterSampleRate; progress?: (completed: number, total: number) => void }

/** Own the original URL and decoded model for the entire cancellable bake,
 * then serialize a standalone file. No output or editor mutation on failure. */
export function acquireCharacterPackageDownload(scene: ChronoScene, options: CharacterOutputOptions): Promise<ResourceLease<TextDownloadResult>> {
  return assetSourcePool.withAssets(scene.assets, () => editorOutputResources.run(async (scope, signal) => {
    const temporary = scope.child()
    try {
      const editable = await portableSceneInScope(scene, temporary, signal)
      if (editable.assets.some(asset => !/^data:[^,]*;base64,/.test(asset.url)))
        throw new Error('Character Package requires embedded project assets. Import linked files locally before packaging.')
      const profile = editable.projectModelScenes![0], model = profile.model3d
      const modelLease = await modelAssetService.acquire(characterPackageAsset(scene), { signal })
      try {
        assertEditableCharacterInventory(model, modelLease.value.inventory)
        if (!modelLease.value.bakeCharacter) throw new Error('This model backend cannot bake animation.')
        const baked = await modelLease.value.bakeCharacter(model, { rate: options.rate, signal, progress: options.progress,
          allocateValues: count => temporary.own(count * 8, () => new Array<number>(count)).value })
        const packageValue: CharacterPackage = { format: CHARACTER_PACKAGE_FORMAT, version: 1, decoder: baked.helperIds ? HELPER_CHARACTER_DECODER : CHARACTER_DECODER, editable, baked }
        validateCharacterPackage(packageValue)
        assertBakedCharacterInventory(baked,modelLease.value.inventory)
        scope.check(signal)
        return characterDownload(scope, temporary, packageValue, `${fileStem(profile.name)}.chorono-character.json`)
      } finally { modelLease.release() }
    } finally { temporary.dispose() }
  }, { signal: options.signal }))
}

/** Open a local package under an actual-byte cap and check its original
 * SHA-256, editable rig and baked layout against the existing bounded decoder.
 * The returned pin owns the parsed results. The verifier's model pin is always
 * released and decoded assets do not escape the IO boundary. */
export function acquireCharacterPackageFile(file: Blob, options: { signal?: AbortSignal } = {}): Promise<ResourceLease<CharacterPackage>> {
  return editorOutputResources.run(async (scope, signal) => {
    const limit = MAX_CHARACTER_PACKAGE_BYTES
    if (file.size > limit) throw new Error('Character Package exceeds 32 MiB.')
    const input = await new BoundedBinaryReader({ maxBytes: limit, budget: scope.budget }).readResponse(new Response(file), { signal })
    const packageValue = (() => {
      try {
        return scope.own(Math.max(1, input.buffer.byteLength * 4), () => {
          const json = new TextDecoder('utf-8', { fatal: true }).decode(input.buffer)
          return validateCharacterPackage(JSON.parse(json))
        }).value
      } finally { input.release() }
    })()
    const modelLease = await modelAssetService.acquire(characterPackageAsset(packageValue.editable), { signal })
    try {
      scope.check(signal)
      const inventory = modelLease.value.inventory
      assertEditableCharacterInventory(packageValue.editable.projectModelScenes![0].model3d, inventory)
      assertBakedCharacterInventory(packageValue.baked, inventory)
      return packageValue
    } finally { modelLease.release() }
  }, options)
}

/** Save the checked editable source through the ordinary project JSON format. */
export function acquireEditableCharacterDownload(packagePin: ResourceLease<CharacterPackage>, signal?: AbortSignal): Promise<ResourceLease<TextDownloadResult>> {
  const pin = packagePin.retain()
  return editorOutputResources.run(async scope => {
    const editable = pin.value.editable
    const temporary = scope.child()
    try { return characterDownload(scope, temporary, editable, `${fileStem(editable.projectModelScenes![0].name)}.chorono.json`) }
    finally { temporary.dispose() }
  }, { signal }).finally(() => pin.release())
}

/** Reuse ordinary instance/UV validation against the package asset bytes. */
function assertEditableCharacterInventory(model: Model3DData, inventory?: ModelInventory): asserts inventory is ModelInventory {
  if (!inventory) throw new Error('Character Package asset could not be decoded.')
  assertInstanceInventory(model.content!.instances.primary, inventory)
  for (const set of model.textureSets?.sets ?? []) assertTextureSetInventory(model, set, inventory)
}

/** Bound an isolated model name before choosing a download filename. */
export function fileStem(name: string): string { return name.trim().replace(/[\\/:*?"<>|]/g, '-').slice(0, 100) || 'Character' }

/** Reserve both UTF-8 output and Blob ownership; only the Blob leaves scope. */
export function characterDownload(scope: OutputScope, temporary: OutputScope, data: unknown, filename: string): TextDownloadResult {
  const limit = MAX_CHARACTER_PACKAGE_BYTES
  const text = outputJson(temporary, data, { maxBytes: limit, maxChars: limit }).value
  const blob = scope.own(Math.max(1, utf8ByteLength(text, limit)), () => new Blob([text], { type: 'application/json' })).value
  return { blob, filename, warnings: [] }
}
