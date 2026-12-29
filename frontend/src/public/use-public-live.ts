import {useEffect, useState} from 'react';

type Update<T> = {key: string; data?: T; updatedAt?: number; failed: boolean};

export function usePublicLive<T>(key: string, interval: number, read: () => Promise<T>, refreshOnFocus = false) {
  const [update, setUpdate] = useState<Update<T>>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!key) return;
    let active = true;
    let running = false;
    function markUnavailable() {
      setUpdate(previous => ({...(previous?.key === key ? previous : {}), key, failed: true}));
    }
    async function refresh() {
      if (running || document.hidden) return;
      if (navigator.onLine === false) { markUnavailable(); return; }
      running = true;
      try {
        const data = await read();
        if (active) setUpdate({key, data, updatedAt: Date.now(), failed: false});
      } catch {
        if (active) markUnavailable();
      } finally {
        running = false;
      }
    }
    void refresh();
    const timer = interval ? window.setInterval(refresh, interval) : undefined;
    window.addEventListener('online', refresh);
    if (refreshOnFocus) window.addEventListener('focus', refresh);
    window.addEventListener('offline', markUnavailable);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
      if (refreshOnFocus) window.removeEventListener('focus', refresh);
      window.removeEventListener('offline', markUnavailable);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [key, interval, read, revision, refreshOnFocus]);
  const current = update?.key === key ? update : undefined;
  return {
    data: current?.data,
    updatedAt: current?.updatedAt,
    failed: current?.failed ?? false,
    loading: Boolean(key && !current),
    retry: () => setRevision(value => value + 1),
  };
}
