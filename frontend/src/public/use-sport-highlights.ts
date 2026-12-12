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

export function useProfileBadges(ids: string[]) {
  const keys = ids.join(',');
  const [snapshot, setSnapshot] = useState<{keys: string; data: Badge[]}>();
  useEffect(() => {
    if (!keys) return;
    let active = true;
    const ids = keys.split(',');
    const pages = Array.from({length: Math.ceil(ids.length / 24)}, (_, index) => ids.slice(index*24, (index+1)*24));
    Promise.allSettled(pages.map(page => apiGet<Badge[]>(base + new URLSearchParams({people: page.join(',')}))))
      .then(settled => {
        if (active) setSnapshot({keys, data: settled.flatMap(result => result.status === 'fulfilled' && Array.isArray(result.value) ? result.value : [])});
      });
    return () => {active = false;};
  }, [keys]);
  return indexBadges(snapshot?.keys === keys ? snapshot.data : undefined);
}
