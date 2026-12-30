/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USD_NATIONAL_MEASUREMENT_REVIEW_RELEASE?: string;
  readonly VITE_USD_NATIONAL_INTAKE_PREVIEW?: string;
  readonly VITE_USD_PARTNER_PROPOSAL_REVIEW_RELEASE?: string;
  readonly VITE_API_URL?: string
  readonly VITE_USD_PUBLIC_CALENDAR_RELEASE?: string
  readonly VITE_USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE?: string
  readonly VITE_USD_PARTNER_EVENT_DRAFT_RELEASE?: string
  readonly VITE_USD_REGIONAL_JUDGE_INSPECTION_CREATE_RELEASE?: string
  readonly VITE_USD_REGIONAL_JUDGE_MEASUREMENT_RELEASE?: string
  readonly VITE_USD_PUBLIC_PERFORMANCE_RELEASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
