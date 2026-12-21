import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { articleBlockText, normalizeArticleBlocks, normalizeArticleLink, unsafeArticleText, type ArticleBlock } from './journal-content';

export type RichRun = {text: string; bold?: true; italic?: true; href?: string};
export type RichArticleBlock = ArticleBlock & Partial<{
  runs: RichRun[]; level: 2 | 3; ordered: true; itemRuns: RichRun[][];
  galleryId: string; variant: 'divider';
}>;
export type ValidatedRichArticle = {format: 2; blocks: RichArticleBlock[]; legacyBlocks: ArticleBlock[]; legacyHash: string};

const mediaGrouping = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const limit = 12000;
type Input = Record<string, unknown>;

function invalid(): never {
  throw new BadRequestException('Проверьте форматирование статьи.');
}

function only(value: unknown, keys: readonly string[]): Input {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const record = value as Input;
  if (Object.keys(record).some(key => !keys.includes(key))) invalid();
  return record;
}

function readRuns(value: unknown, projected: string, budget: {remaining: number}): RichRun[] {
  if (!Array.isArray(value) || !value.length || value.length > Math.min(projected.length + 16, 512)) invalid();
  const runs: RichRun[] = [];
  let length = 0;
  for (const raw of value) {
    const input = only(raw, ['text', 'bold', 'italic', 'href']);
    if (typeof input.text !== 'string' || (input.bold !== undefined && input.bold !== true) ||
        (input.italic !== undefined && input.italic !== true)) invalid();
    const text = input.text.replace(/\r\n?/g, '\n');
    length += text.length;
    if (!text || length > projected.length + 16 || unsafeArticleText.test(text)) invalid();
    const href = input.href === undefined ? undefined : normalizeArticleLink(input.href);
    if (href && (budget.remaining -= href.length) < 0) invalid();
    const previous = runs.at(-1);
    if (previous && previous.bold === input.bold && previous.italic === input.italic && previous.href === href) {
      previous.text += text;
    } else {
      runs.push({text, ...(input.bold === true ? {bold: true} : {}),
        ...(input.italic === true ? {italic: true} : {}), ...(href ? {href} : {})});
    }
  }
  if (runs.map(run => run.text).join('').trim() !== projected) invalid();
  if ((budget.remaining -= length - projected.length) < 0) invalid();
  return runs;
}

/** Legacy normalization runs first, preserving limits, media ownership and plain clients. */
export function normalizeRichArticle(raw: unknown, entryId?: string, allowImage?: (assetId: string) => boolean, options: {allowEmptyAlt?: boolean} = {}): ValidatedRichArticle {
  const legacyBlocks = normalizeArticleBlocks(raw, entryId, allowImage, options);
  const blocks = formatValidatedArticleBlocks(raw as unknown[], legacyBlocks, limit);
  const legacyHash = createHash('sha256').update(JSON.stringify(legacyBlocks)).digest('hex');
  return {format: 2, blocks, legacyBlocks, legacyHash};
}

/** Validate formatting after the owning domain has validated its own limits and media IDs.
 * Never use this as a substitute for checking ownership or publication permissions. */
export function formatValidatedArticleBlocks(input: unknown[], legacyBlocks: ArticleBlock[], maxSize: number): RichArticleBlock[] {
  if (input.length !== legacyBlocks.length) invalid();
  const budget = {remaining: maxSize - legacyBlocks.reduce((sum, block) => sum + (block.kind === 'image' ?
    block.alt.length + block.caption.length : articleBlockText(block).length + (block.kind === 'link' ? block.href.length : 0)), 0)};
  const seenGalleries = new Set<string>();
  let lastGallery: string | undefined;
  return legacyBlocks.map((block, index): RichArticleBlock => {
    const previousGallery = lastGallery;
    lastGallery = undefined;
    if (block.kind === 'image') {
      const row = only(input[index], ['kind', 'assetId', 'alt', 'caption', 'galleryId', 'cover']);
      if (row.galleryId === undefined) return block;
      if (typeof row.galleryId !== 'string' || !mediaGrouping.test(row.galleryId)) invalid();
      const galleryId = row.galleryId.toLowerCase();
      if (seenGalleries.has(galleryId) && previousGallery !== galleryId) invalid();
      lastGallery = galleryId;
      seenGalleries.add(galleryId);
      return {...block, galleryId};
    }
    if (block.kind === 'list') {
      const row = only(input[index], ['kind', 'items', 'ordered', 'itemRuns']);
      if (row.ordered !== undefined && row.ordered !== true) invalid();
      const itemRuns = row.itemRuns;
      if (itemRuns !== undefined && (!Array.isArray(itemRuns) || itemRuns.length !== block.items.length)) invalid();
      return {...block, ...(row.ordered === true ? {ordered: true} : {}),
        ...(itemRuns === undefined ? {} : {itemRuns: block.items.map((item, i) => readRuns((itemRuns as unknown[])[i], item, budget))})};
    }
    if (block.kind === 'link') {
      only(input[index], ['kind', 'text', 'href']);
      return block;
    }
    const row = only(input[index], ['kind', 'text', 'runs', ...(block.kind === 'heading' ? ['level'] :
      block.kind === 'paragraph' ? ['variant'] : [])]);
    if (block.kind === 'heading' && row.level !== undefined && row.level !== 2 && row.level !== 3) invalid();
    if (row.variant !== undefined) {
      if (row.variant !== 'divider' || block.text !== '—' || row.runs !== undefined) invalid();
      return {...block, variant: 'divider'};
    }
    return {...block, ...(row.runs === undefined ? {} : {runs: readRuns(row.runs, block.text, budget)}),
      ...(row.level === 2 || row.level === 3 ? {level: row.level} : {})};
  });
}
