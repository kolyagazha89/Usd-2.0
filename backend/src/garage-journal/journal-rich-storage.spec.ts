import { normalizeRichArticle } from './journal-rich-document';
import {
  journalLegacyHash,
  journalRichDraftConflicts,
  readJournalRichSnapshot,
  readPublishedJournalRich,
  toJournalRichSnapshot,
} from './journal-rich-storage';

const id = 'a4d336a6-6bff-4835-832a-e0aa5aa4a1f2';
const assetId = `garage-journal-${id}-3f10637a-7ac4-429c-aa02-d5e13dbfdfde`;
const article = normalizeRichArticle([
  { kind: 'heading', text: 'Акустика', level: 2, runs: [{ text: 'Акустика', bold: true }] },
  { kind: 'image', assetId, caption: 'Багажник', alt: 'Акустическая система' },
], id);
const published = toJournalRichSnapshot(article);
const row = { id, title: 'Мой автомобиль', body: 'Акустика', blocks: article.legacyBlocks, version: 5 };
const sidecar = {
  draftLegacyHash: journalLegacyHash(row), legacyVersion: row.version,
  published, publishedLegacyHash: journalLegacyHash(row),
};

describe('journal rich sidecar compatibility', () => {
  it('ignores object key order after a JSONB roundtrip without ignoring block order', () => {
    const stored = { ...row, blocks: [
      { text: 'Акустика', kind: 'heading' },
      { alt: 'Акустическая система', caption: 'Багажник', assetId, kind: 'image' },
    ] };
    expect(journalLegacyHash(stored)).toBe(sidecar.publishedLegacyHash);
    expect(journalLegacyHash({ ...stored, blocks: [...stored.blocks].reverse() })).not.toBe(sidecar.publishedLegacyHash);
  });

  it('distinguishes a legacy fallback from an explicitly empty document', () => {
    expect(journalLegacyHash({ ...row, blocks: [] })).not.toBe(journalLegacyHash({ ...row, blocks: null }));
  });

  it('returns the saved rich publication and never the working draft', () => {
    const draft = toJournalRichSnapshot(normalizeRichArticle([{ kind: 'paragraph', text: 'Ещё не опубликовано' }], id));
    const withDraft = { ...sidecar, draft };
    expect(readPublishedJournalRich(row, withDraft)).toEqual(published);
  });

  it('uses the flat fallback after rollback writers change title, body, or blocks', () => {
    expect(readPublishedJournalRich({ ...row, title: 'Старый редактор' }, sidecar)).toBeNull();
    expect(readPublishedJournalRich({ ...row, body: 'Старый редактор' }, sidecar)).toBeNull();
    expect(readPublishedJournalRich({ ...row, blocks: [] }, sidecar)).toBeNull();
    expect(sidecar.published).toEqual(published);
  });

  it('fails closed if a snapshot does not match the stored flat projection', () => {
    const different = toJournalRichSnapshot(normalizeRichArticle([{ kind: 'paragraph', text: 'Другая запись' }], id));
    expect(readPublishedJournalRich(row, { ...sidecar, published: different })).toBeNull();
    expect(readPublishedJournalRich(row, { ...sidecar, published: { format: 3, blocks: published.blocks } })).toBeNull();
  });

  it('preserves the private draft for explicit recovery even after a legacy editing conflict', () => {
    const changed = { ...row, title: 'Версия старого редактора', version: row.version + 1 };
    expect(journalRichDraftConflicts(changed, sidecar)).toBe(true);
    expect(readJournalRichSnapshot(published, id)).toEqual(published);
  });

  it('requires both the observed version and observed full projection to match before rewriting', () => {
    expect(journalRichDraftConflicts(row, sidecar)).toBe(false);
    expect(journalRichDraftConflicts({ ...row, version: row.version + 1 }, sidecar)).toBe(true);
    expect(journalRichDraftConflicts({ ...row, title: 'Несогласованная запись' }, sidecar)).toBe(true);
    expect(journalRichDraftConflicts(row, null)).toBe(false);
  });

  it('retains the last public snapshot after a version-only update if caller still verifies public visibility', () => {
    const versionOnly = { ...row, version: row.version + 1 };
    const { id, title, body, blocks } = versionOnly;
    expect(readPublishedJournalRich({ id, title, body, blocks }, sidecar)).toEqual(published);
  });

  it('recovers a draft photo before the author supplies alt text, but cannot publish that snapshot', () => {
    const draft = normalizeRichArticle([{ kind: 'image', assetId, caption: '', alt: '' }], id, undefined, { allowEmptyAlt: true });
    const candidate = toJournalRichSnapshot(draft);
    expect(readJournalRichSnapshot(candidate, id)).toEqual(candidate);
    const legacy = { ...row, blocks: draft.legacyBlocks };
    expect(readPublishedJournalRich(legacy, { published: candidate, publishedLegacyHash: journalLegacyHash(legacy) })).toBeNull();
  });

  it('rejects a stored image that does not belong to the requested entry', () => {
    expect(readJournalRichSnapshot(published, 'be437eb7-729e-4185-806b-04bf3f8dddab')).toBeNull();
  });
});
