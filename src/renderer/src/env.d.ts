/// <reference types="vite/client" />
import type { AdapterApi } from '@shared/ipc'

declare global {
  interface Window {
    api: AdapterApi
  }
}

export {}
