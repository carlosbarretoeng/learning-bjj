import type { Frame } from './rig'
import data from './techniques/upa.json'

/**
 * The upa's poses, for the tests. Metres, y up. You start on your back with the head towards -x
 * and roll towards -z.
 */
export const upa = data.frames as unknown as Frame[]
