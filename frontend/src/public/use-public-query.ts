import {useEffect, useState} from 'react';

// pushState does not emit popstate, including same-path navigation.
export const publicQueryNavigationEvent = 'usd:query-navigation';

/** Keep the current history entry shareable without creating one per keystroke. */
export function usePublicQuery(key: string, fallback = '', route = '') {
  const read = () => new URLSearchParams(window.location.search).get(key) ?? fallback;
  const [value, setValue] = useState(read);
  useEffect(() => {
    const restore = () => setValue(read());
    restore();
    window.addEventListener('popstate', restore);
    window.addEventListener(publicQueryNavigationEvent, restore);
    return () => {
      window.removeEventListener('popstate', restore);
      window.removeEventListener(publicQueryNavigationEvent, restore);
    };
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
