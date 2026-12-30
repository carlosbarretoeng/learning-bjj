import type { Frame } from './rig'
import data from './upa.json'

/**
 * One frame per step; captions live in i18n under `upa.steps`, in the same order.
 * Metres, y up. You start on your back with the head towards -x and roll towards -z.
 * Poses can be adjusted in the app's editor and exported back into upa.json.
 */
export const upa = data as unknown as Frame[]
