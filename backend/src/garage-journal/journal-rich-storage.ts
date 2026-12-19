import { createHash } from 'node:crypto';
import {
  normalizeRichArticle,
  type RichArticleBlock,
  type ValidatedRichArticle,
} from './journal-rich-document';

type LegacyProjection = { title: string; body: string; blocks: unknown };
type LegacyRow = LegacyProjection & { id: string };
type LegacyRevision = LegacyRow & { version: number };
type PublishedSnapshot = { published: unknown; publishedLegacyHash: string | null };
type RichDraftAnchor = { legacyVersion: number; draftLegacyHash: string | null; publishedLegacyHash: string | null };
export type JournalRichSnapshot = { format: 2; blocks: RichArticleBlock[] };

// JSONB may reorder object keys, but section/photo order and text are part of the projection.
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Fingerprint the actual legacy row, not a sanitized view that might hide a concurrent v1 edit. */
export function journalLegacyHash({ title, body, blocks }: LegacyProjection): string {
  return createHash('sha256').update(stableJson({ title, body, blocks })).digest('hex');
}

/** Accepts an already-normalized document; persist only the sidecar envelope, never HTML. */
export function toJournalRichSnapshot(article: ValidatedRichArticle): JournalRichSnapshot {
  return { format: article.format, blocks: article.blocks };
}

function decodeSnapshot(value: unknown, entryId: string, allowEmptyAlt = false): ValidatedRichArticle | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const envelope = value as Record<string, unknown>;
  if (envelope.format !== 2 || Object.keys(envelope).length !== 2 || !Array.isArray(envelope.blocks)) return null;
  try {
    return normalizeRichArticle(envelope.blocks, entryId, undefined, { allowEmptyAlt });
  } catch {
    return null;
  }
}

/** Owner recovery may read a conflicted draft without making that draft writable. */
export function readJournalRichSnapshot(value: unknown, entryId: string): JournalRichSnapshot | null {
  const normalized = decodeSnapshot(value, entryId, true);
  return normalized && toJournalRichSnapshot(normalized);
}

/** Check again inside the same transaction as the caller's entry + draft revision CAS. */
export function journalRichDraftConflicts(row: LegacyRevision, sidecar: RichDraftAnchor | null): boolean {
  if (!sidecar) return false;
  const hash = sidecar.draftLegacyHash ?? sidecar.publishedLegacyHash;
  return sidecar.legacyVersion !== row.version || (hash !== null && hash !== journalLegacyHash(row));
}

/** Caller must first verify PUBLISHED state, consent, ownership and photo visibility. */
export function readPublishedJournalRich(row: LegacyRow, sidecar: PublishedSnapshot | null): JournalRichSnapshot | null {
  if (!sidecar?.publishedLegacyHash || sidecar.publishedLegacyHash !== journalLegacyHash(row)) return null;
  const normalized = decodeSnapshot(sidecar.published, row.id);
  if (!normalized || journalLegacyHash({ ...row, blocks: normalized.legacyBlocks }) !== sidecar.publishedLegacyHash) return null;
  return toJournalRichSnapshot(normalized);
}
