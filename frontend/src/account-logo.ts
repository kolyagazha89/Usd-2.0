import {useEffect, useState, type SyntheticEvent} from 'react';
import {publicBrandingAssetUrl} from './public/metadata-model';
import {getPublicMediaApiBase} from './public/public-entity-photo-url';

const EMBLEM = '/usd/usd-emblem-192.webp';
const ORIGINAL = '/usd/usd-original.png';
const UPLOAD = '/media/public-file/SITE_ASSET/branding-logoUrl';
const CACHE = 'usd_brand_logo';

export function cacheBrandLogo(url: string) {
  try {
    if (url) localStorage.setItem(CACHE, url);
    else localStorage.removeItem(CACHE);
  } catch { /* Storage is optional in private browsing. */ }
}

function cachedLogo() {
  try { return localStorage.getItem(CACHE); } catch { return null; }
}

// Unlike the public site, direct login and the admin sidebar do not already
// have CMS settings. Avoid fetching news, portfolios, or refreshing auth here.
async function readLogo(base: string, signal: AbortSignal): Promise<string | null | undefined> {
  const response = await window.fetch(base + '/site-settings/public/branding', {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal,
  });
  // An older API has no projection. Verify the historical asset before use.
  if (response.status === 404) return base + UPLOAD;
  if (!response.ok) return undefined;
  const {logoUrl} = await response.json();
  return logoUrl === null || typeof logoUrl === 'string' ? logoUrl : undefined;
}

export function useAccountLogo(branding?: {logoUrl?: string | null} | null) {
  const state = useState(EMBLEM);
  const [, setLogo] = state;
  useEffect(() => {
    if (branding === null) return; // Participant settings are still loading.
    let base: string;
    try { base = getPublicMediaApiBase(); }
    catch { return; } // Invalid LAN bootstrap: use only the packaged emblem.
    const request = new AbortController();
    const origin = window.location.origin;
    const source = branding ? Promise.resolve(branding.logoUrl) : readLogo(base, request.signal);
    void source.catch(() => undefined).then(value => {
      if (request.signal.aborted) return;
      // Only a failed read may reuse the last good logo. A deliberate removal
      // must not resurrect stale artwork or probe an unconfigured media URL.
      const configured = value === undefined ? cachedLogo() : value;
      const url = publicBrandingAssetUrl(
        configured && base === '/venue-api' ? base + UPLOAD : configured, origin, EMBLEM, base,
      );
      if (url === origin + EMBLEM) {
        if (value !== undefined) cacheBrandLogo('');
        setLogo(EMBLEM);
        return;
      }
      const image = new window.Image();
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.onload = () => {
        if (request.signal.aborted) return;
        setLogo(url);
        cacheBrandLogo(/[?#]/.test(url) ? '' : url);
      };
      image.src = url;
    });
    return () => request.abort();
  }, [branding]);
  return state;
}

// A cache eviction can still make a rendered image fail after the preload.
// Both local files are genuine USD assets. Never loop on a missing static file.
export function accountLogoError({currentTarget: image}: SyntheticEvent<HTMLImageElement>) {
  const src = image.getAttribute('src');
  if (src === ORIGINAL) image.style.visibility = 'hidden';
  else image.src = src === EMBLEM ? ORIGINAL : EMBLEM;
}
