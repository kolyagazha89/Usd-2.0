import type {publicCalendarCatalog,publicCalendarSeasons,publicCalendarStages} from './scoped-public-read-preview';

/** Transport-only types; no registration, detail, record or participant APIs. */
export type PublicCalendarSeasonsResponse=Awaited<ReturnType<typeof publicCalendarSeasons>>;
export type PublicCalendarStagesResponse=Awaited<ReturnType<typeof publicCalendarStages>>;
export type PublicCalendarCatalogResponse=Awaited<ReturnType<typeof publicCalendarCatalog>>;
