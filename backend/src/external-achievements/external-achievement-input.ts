import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';

function object(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Некорректные данные достижения');
  return raw as Record<string, unknown>;
}

function text(raw: unknown, field: string, limit: number, optional=false): string {
  if (optional && (raw === null || raw === undefined || raw === '')) return '';
  if (typeof raw !== 'string' || /[\p{Cc}]/u.test(raw) || !raw.trim() || raw.trim().length > limit) {
    throw new BadRequestException(field + ' — от 1 до ' + limit + ' символов');
  }
  return raw.trim();
}

function integer(raw: unknown, field: string, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < min || raw > max) {
    throw new BadRequestException(field + ' — целое число от ' + min + ' до ' + max);
  }
  return raw;
}

export function readRevision(raw: unknown): number {
  return integer(raw, 'Версия', 1, 2147483646);
}

export function readSubmission(raw: unknown) {
  const input = object(raw);
  const format = text(input.format, 'Формат', 120);
  const event = text(input.event, 'Соревнование', 180);
  const now = new Date();
  const year = integer(input.year, 'Год', 1900, now.getUTCFullYear());
  const rawDate = text(input.eventDate, 'Дата', 10, true);
  const eventDate = rawDate ? new Date(rawDate + 'T00:00:00Z') : null;
  if (eventDate && (!Number.isFinite(eventDate.getTime()) || eventDate.toISOString().slice(0, 10) !== rawDate ||
      eventDate.getUTCFullYear() !== year || eventDate > now)) {
    throw new BadRequestException('Дата должна относиться к указанному году и уже прошедшему соревнованию');
  }
  const direction = text(input.direction, 'Направление', 120);
  const className = text(input.className, 'Класс', 120);
  const result = text(input.result, 'Результат', 120);
  const title = text(input.title, 'Титул', 120, true) || null;
  const place = input.place == null ? null : integer(input.place, 'Место', 1, 100000);
  if (typeof input.publish !== 'boolean') throw new BadRequestException('Выберите, показывать ли достижение в паспорте');
  const evidenceUrl = text(input.evidenceUrl, 'Ссылка на подтверждение', 2000, true);
  const proofUploadId = input.proofUploadId;
  if (proofUploadId != null && (typeof proofUploadId !== 'string' || !/^[0-9a-f-]{36}$/.test(proofUploadId))) {
    throw new BadRequestException('Некорректный файл подтверждения');
  }
  if (!evidenceUrl && !proofUploadId) {
    throw new BadRequestException('Добавьте HTTPS-ссылку или загрузите документ');
  }
  if (evidenceUrl) {
    try {
      const url = new URL(evidenceUrl);
      if (!/^https:\/\//i.test(evidenceUrl) || url.protocol !== 'https:' || url.username || url.password) throw new Error();
    } catch {
      throw new BadRequestException('Добавьте HTTPS-ссылку на протокол или подтверждающий документ');
    }
  }
  const classification = {format, event, direction, className};
  const fingerprint = createHash('sha256').update(JSON.stringify([
    eventIdentity(classification), year, rawDate,
  ])).digest('hex');
  return {...classification, year, eventDate, result, title, place, evidenceUrl, proofUploadId: proofUploadId as string | null | undefined, publish: input.publish, fingerprint};
}

function normalizeName(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase('ru-RU').replaceAll('ё', 'е')
    .replace(/(?<![а-яa-z])(?:чемп|чемп-т)\.(?![а-яa-z])/gu, 'чемпионат')
    .replace(/(?<![а-яa-z])(?:сорев|сор-ние)\.(?![а-яa-z])/gu, 'соревнование')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

export function eventIdentity({format, event, direction, className}: {format: string; event: string; direction: string; className: string}) {
  return JSON.stringify([format, event, direction, className].map(normalizeName));
}

export function readReview(raw: unknown) {
  const input = object(raw);
  const revision = readRevision(input.revision);
  const confirmSeparateEvent = input.confirmSeparateEvent === true;
  if (input.decision === 'APPROVED') return {revision, status: 'APPROVED' as const, rejectionReason: null, confirmSeparateEvent};
  if (input.decision === 'REJECTED' || input.decision === 'REVOKED' || input.decision === 'PENDING') {
    return {revision, status: input.decision, rejectionReason: text(input.reason, 'Причина решения', 500), confirmSeparateEvent} as const;
  }
  throw new BadRequestException('Выберите решение модерации');
}

export function readVisibility(raw: unknown) {
  const input = object(raw);
  if (typeof input.publish !== 'boolean') throw new BadRequestException('Выберите видимость достижения');
  return {revision: readRevision(input.revision), publish: input.publish};
}
