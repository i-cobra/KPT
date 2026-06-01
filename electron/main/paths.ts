import { existsSync } from 'fs'
import { join } from 'path'

/** electron-vite emits preload as index.mjs (dev and production). */
export function getPreloadPath(dirname: string): string {
  const mjs = join(dirname, '../preload/index.mjs')
  if (existsSync(mjs)) return mjs
  return join(dirname, '../preload/index.js')
}
