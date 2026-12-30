/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string
  readonly VITE_USD_PUBLIC_CALENDAR_RELEASE?: string
  readonly VITE_USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE?: string
  readonly VITE_USD_PUBLIC_PERFORMANCE_RELEASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
