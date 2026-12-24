import { useEffect, useState } from 'react';
import { apiGet } from '../api';
import type { SportAwardKind } from './SportBadge';
import { usePublicResource } from './use-public-resource';

type Badge = {id: string; kind: SportAwardKind};
const base = '/sport-achievements/highlights?';

function indexBadges(data?: Badge[]) {
  return new Map((Array.isArray(data) ? data : []).map(row => [row.id, row.kind]));
}

export function useSportHighlights(query: string) {
  const {data} = usePublicResource<Badge[]>(query ? base + query : '');
  return indexBadges(data);
}

type BadgeSelection = {keys: string; revision: number; data?: Badge[]};
const batchLimit = 24;
const parallelLimit = 3;

export function useProfileBadges(input: string[]) {
  const keys = [...new Set(input)].join(',');
  const [selection, setSelection] = useState<BadgeSelection>({keys, revision: 0});
  // Reset on a committed selection change, including A → B → A. A cached
  // result for an old set is not proof of its current publication consent.
  if (selection.keys !== keys) {
    setSelection({keys, revision: selection.revision + 1});
  }
  useEffect(() => {
    const invalidate = () => setSelection(previous => ({keys: previous.keys, revision: previous.revision + 1}));
    const onPageShow = (event: PageTransitionEvent) => {if (event.persisted) invalidate();};
    const events = ['usd:auth-context-changed', 'usd:session-expired', 'focus', 'online', 'offline', 'storage'];
    for (const event of events) window.addEventListener(event, invalidate);
    document.addEventListener('visibilitychange', invalidate);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      for (const event of events) window.removeEventListener(event, invalidate);
      document.removeEventListener('visibilitychange', invalidate);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);
  const revision = selection.revision;
  useEffect(() => {
    if (!keys || document.hidden || window.navigator.onLine === false) return;
    let active = true;
    const ids = keys.split(',');
    const pages = Array.from({length: Math.ceil(ids.length / batchLimit)}, (_, index) =>
      ids.slice(index * batchLimit, (index + 1) * batchLimit));
    const received: Badge[][] = pages.map(() => []);
    let next = 0;
    async function read() {
      while (active && next < pages.length) {
        const index = next++;
        const page = pages[index];
        try {
          const rows = await apiGet<Badge[]>(base + new URLSearchParams({people: page.join(',')}));
          if (active && Array.isArray(rows)) received[index] = rows.filter(row => row && page.includes(row.id));
        } catch {
          // Failed reads never preserve old achievements; refresh on next
          // selection, auth, focus or connection change.
        }
      }
    }
    void Promise.all(pages.slice(0, parallelLimit).map(() => read())).then(() => {
      if (active) setSelection(previous =>
        previous.keys === keys && previous.revision === revision
          ? {...previous, data: received.flat()} : previous);
    });
    return () => {active = false;};
  }, [keys, revision]);
  // Appending a page always checks every visible ID against the no-store
  // highlights endpoint, never the badges from the preceding selection.
  return indexBadges(selection.keys === keys && !document.hidden && window.navigator.onLine !== false
    ? selection.data : undefined);
}
