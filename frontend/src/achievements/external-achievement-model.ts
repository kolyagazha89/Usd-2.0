export type ExternalAchievement = {
  id: string;
  format: string;
  event: string;
  year: number;
  eventDate: string | null;
  direction: string;
  className: string;
  result: string;
  place: number | null;
  title: string | null;
};

export const externalStatusLabels = {
  PENDING: 'На проверке',
  APPROVED: 'Подтверждено',
  REJECTED: 'Отклонено',
  REVOKED: 'Подтверждение отозвано',
};

export type ExternalSubmission = ExternalAchievement & {
  evidenceUrl: string;
  proofUpload?: {id:string; contentType:string} | null;
  publish: boolean;
  status: keyof typeof externalStatusLabels;
  rejectionReason: string | null;
  revision: number;
  submittedAt?: string;
  reviewedAt?: string | null;
  duplicateWarning?: boolean;
};

export type ExternalPage<T = ExternalAchievement> = {
  data: T[];
  nextCursor: string | null;
};

/** Match the API's UTC competition-date boundary, even in a local timezone
 * that has already entered (or has not yet entered) the next day/year. */
export function externalAchievementCalendar(now = new Date()) {
  return {year: now.getUTCFullYear(), maxDate: now.toISOString().slice(0, 10)};
}
