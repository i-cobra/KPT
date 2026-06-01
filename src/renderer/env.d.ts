import type { KptApi } from '../../electron/preload/index'

declare global {
  interface Window {
    kpt: KptApi
  }
}

export {}
