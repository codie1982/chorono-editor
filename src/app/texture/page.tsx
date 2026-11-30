'use client'
import { TextureWorkspace } from '@/components/imageEditor/TextureWorkspace'
/** Standalone entry shares the editor's actual layered source/portable engine.
 * Scene assets are available when opened from the main Texture View entry. */
export default function TexturePage(){return <TextureWorkspace onClose={()=>{window.location.href='/'}}/>}
