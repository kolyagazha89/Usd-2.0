import {useEffect, useState} from 'react';
import {apiGet} from '../api';

type Snapshot<T> = {
  path: string;
  data?: T;
  pending: boolean;
  failed: boolean;
  retryAt?: number;
};

/** Retain the last successful response during a retry of the same resource. */
export function usePublicResource<T>(path: string) {
  const [revision, retry] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot<T>>();
  useEffect(() => {
    if (!path) return;
    let active = true;
    setSnapshot(previous => ({
      path,
      data: previous?.path === path ? previous.data : undefined,
      pending: true,
      failed: false,
    }));
    apiGet<T>(path).then(data => {
      if (active) setSnapshot({path, data, pending: false, failed: false});
    }, (error: {retryAt?: number} | null) => {
      if (active) setSnapshot(previous => ({...previous, path, pending: false, failed: true, retryAt: error?.retryAt}));
    });
    return () => { active = false; };
  }, [path, revision]);

  const current = snapshot?.path === path ? snapshot : undefined;
  return {
    data: current?.data,
    loading: Boolean(path) && (current?.pending ?? true),
    failed: current?.failed ?? false,
    retryAt: current?.retryAt,
    retry: () => retry(value => value + 1),
  };
}
