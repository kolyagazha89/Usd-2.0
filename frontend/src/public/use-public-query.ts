import {useEffect, useState} from 'react';

/** Keep the current history entry shareable without creating one per keystroke. */
export function usePublicQuery(key: string, fallback = '', route = '') {
  const read = () => new URLSearchParams(window.location.search).get(key) ?? fallback;
  const [value, setValue] = useState(read);
  useEffect(() => {
    const restore = () => setValue(read());
    restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [key, fallback, route]);
  function update(next: string) {
    const url = new URL(window.location.href);
    if (next === fallback || !next) url.searchParams.delete(key);
    else url.searchParams.set(key, next);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    setValue(next);
  }
  return [value, update] as const;
}
