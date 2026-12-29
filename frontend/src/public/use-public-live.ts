import {useEffect, useState} from 'react';

type Selection = {key:string; epoch:number};
type Update<T> = {selection:Selection; data?: T; updatedAt?: number; failed: boolean};

export function usePublicLive<T>(key: string, interval: number, read: () => Promise<T>, refreshOnFocus = false, enabled = true) {
  const [update, setUpdate] = useState<Update<T>>();
  const [revision, setRevision] = useState(0);
  // Retain results during a refresh of the current selection, not across a
  // departure and return to the same ID. Update own state during render to
  // establish the new epoch before children can render an old snapshot.
  const [previousSelection, setSelection] = useState<Selection>(()=>({key,epoch:0}));
  const selection=previousSelection.key===key?previousSelection:{key,epoch:previousSelection.epoch+1};
  if(selection!==previousSelection)setSelection(selection);
  useEffect(() => {
    // Route visibility can pause a non-revocable archive without changing
    // its selection. Actual authority changes still change the key/epoch.
    if (!key || !enabled) return;
    let active = true;
    let running = false;
    function markUnavailable() {
      setUpdate(previous => ({...(previous?.selection === selection ? previous : {}), selection, failed: true}));
    }
    async function refresh() {
      if (running || document.hidden) return;
      if (navigator.onLine === false) { markUnavailable(); return; }
      running = true;
      try {
        const data = await read();
        if (active) setUpdate({selection, data, updatedAt: Date.now(), failed: false});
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
  }, [selection, interval, read, revision, refreshOnFocus, enabled]);
  const current = update?.selection === selection ? update : undefined;
  return {
    data: current?.data,
    updatedAt: current?.updatedAt,
    failed: current?.failed ?? false,
    loading: Boolean(enabled && key && !current),
    retry: () => setRevision(value => value + 1),
  };
}
