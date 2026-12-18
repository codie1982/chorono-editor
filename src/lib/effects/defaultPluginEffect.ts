import { filmDefaults, filmTypes } from './film/fields'
export const PLUGIN_EFFECT_TYPES = ['blur', 'glow', 'shadow', 'innerShadow', 'innerGlow', 'tint', 'vignette', ...filmTypes] as const
export type PluginEffectType = typeof PLUGIN_EFFECT_TYPES[number]

/** Initialize one editor effect with its own ID and the existing default parameters. */
export function defaultEffectFor(type: PluginEffectType, id = `effect_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`) {
  switch (type) {
    default: return {id,type,enabled:true,params:{...filmDefaults[type]}}
    case 'blur':        return { id, type, enabled: true, params: { radius: 4 } }
    case 'glow':        return { id, type, enabled: true, params: { color: '#60A5FA', radius: 8, intensity: 0.8 } }
    case 'shadow':      return { id, type, enabled: true, params: { color: '#000000', blur: 4, offsetX: 2, offsetY: 2, opacity: 0.5 } }
    case 'innerShadow': return { id, type, enabled: true, params: { color: '#000000', blur: 6, offsetX: 2, offsetY: 2, opacity: 0.5 } }
    case 'innerGlow':   return { id, type, enabled: true, params: { color: '#FFFFFF', radius: 10, intensity: 0.8 } }
    case 'tint':        return { id, type, enabled: true, params: { color: '#3B82F6', strength: 0.5, blend: 'overlay' } }
    case 'vignette':    return { id, type, enabled: true, params: { color: '#000000', strength: 0.5, innerStop: 0.4 } }
  }
}
