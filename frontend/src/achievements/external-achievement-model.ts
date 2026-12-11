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
};

export type ExternalSubmission = ExternalAchievement & {
  evidenceUrl: string;
  publish: boolean;
  status: keyof typeof externalStatusLabels;
  rejectionReason: string | null;
  revision: number;
};

export type ExternalPage<T = ExternalAchievement> = {
  data: T[];
  nextCursor: string | null;
};
