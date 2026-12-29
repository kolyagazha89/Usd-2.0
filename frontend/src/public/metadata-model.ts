import {canonicalWikiPath} from '../wiki/wiki-route-model.ts';
// Reserved origin of the synthetic CI candidate (not a public site).
export const SYNTHETIC_CANDIDATE_ORIGIN = 'https://usd-staging.invalid';

export function environmentTitle(title:string,origin:string):string{
 return origin===SYNTHETIC_CANDIDATE_ORIGIN?'[TEST] '+title:title;
}

export function robotsDirective(indexable:boolean,origin:string):string{
 if(origin===SYNTHETIC_CANDIDATE_ORIGIN)return 'noindex, nofollow, noarchive';
 return indexable?'index, follow':'noindex, nofollow';
}

/** Canonical URLs are route-specific. A site-wide CMS canonical override is only
 * applied to the homepage; otherwise it would mark every public page as a duplicate.
 * The connected primary domain is canonical; never trust cross-origin CMS overrides or query tokens.
 */
function localUrl(value:unknown,origin:string):URL|null{
 if(typeof value!=='string'||!value.trim())return null;
 try{
  const base=new URL(origin);
  if(base.protocol!=='https:'&&base.protocol!=='http:')return null;
  const url=new URL(value.trim(),base.origin);
  if(url.origin!==base.origin||!['https:','http:'].includes(url.protocol)||url.username||url.password)return null;
  url.search='';url.hash='';
  return url;
 }catch{return null}
}

export function canonicalForRoute(path:string,configured:unknown,origin:string):string{
 const route=typeof path==='string'&&path.startsWith('/')&&!path.startsWith('//')?path:'/';
 const routeUrl=localUrl(canonicalWikiPath(route),origin)??new URL('/',origin);
 if(route==='/'){
  const override=localUrl(configured,origin);
  if(override)return override.href;
 }
 return routeUrl.href;
}

/** A site-wide OG title describes the homepage, not every participant or stage. */
export function socialTitleForRoute(path:string,pageTitle:string,configured:unknown):string{
 return path==='/'&&typeof configured==='string'&&configured.trim()?configured.trim():pageTitle;
}

/** Public image assets (branding and social previews) must be fetchable over
 * the page's transport. Reject mixed-content HTTP on HTTPS, credentials and
 * executable/opaque schemes; preserve external HTTPS CDNs and local uploads.
 */
export function publicImageAssetUrl(value:unknown,origin:string,fallbackPath:string):string{
 const fallback=new URL(fallbackPath,origin).href;
 if(typeof value!=='string'||!value.trim())return fallback;
 const candidate=value.trim();
 if(candidate.startsWith('//')||candidate.includes('\\')||/[\u0000-\u001f\u007f]/.test(candidate))return fallback;
 try{
  const base=new URL(origin),url=new URL(candidate,base.origin);
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password)return fallback;
  if(base.protocol==='https:'&&url.protocol!=='https:')return fallback;
  return url.href;
 }catch{return fallback}
}

/** Legacy CMS branding paths identify metadata, not image bytes. Keep static
 * and CDN artwork intact, and use the configured API prefix for USD media. */
export function publicBrandingAssetUrl(value:unknown,origin:string,fallbackPath:string,apiBase:string):string{
 const safe=publicImageAssetUrl(value,origin,fallbackPath);
 const image=new URL(safe),api=new URL(apiBase.replace(/\/+$/,'')+'/',origin);
 const target=/^\/media\/public\/SITE_ASSET\/(branding-(?:logoUrl|mobileLogoUrl|faviconUrl))$/.exec(image.pathname);
 if(!target||![new URL(origin).origin,api.origin].includes(image.origin))return safe;
 const bytes=new URL('media/public-file/SITE_ASSET/'+target[1],api);
 bytes.search=image.search;
 return publicImageAssetUrl(bytes.href,origin,fallbackPath);
}

/** Shared default for server-rendered and client-side social metadata. */
export const DEFAULT_SOCIAL_IMAGE = {
 path:'/usd/usd-social-preview-v1.png', width:1200, height:630,
 alt:'USD — Ultimate Sound Destruction. Чемпионат России по автозвуку.',
} as const;

/** OG images must resolve to HTTP(S) URLs, not mailto:, tel: or unsafe schemes. */
export function openGraphImageUrl(value:unknown,origin:string):string{
 const image=publicImageAssetUrl(value,origin,DEFAULT_SOCIAL_IMAGE.path);
 const url=new URL(image);
 // The previous built-in background is not a custom social banner.
 if(url.pathname==='/usd/usd-show-hero.webp'&&[new URL(origin).origin,'https://usd-russia.ru','https://app.usd-russia.ru'].includes(url.origin)){
  return new URL(DEFAULT_SOCIAL_IMAGE.path,origin).href;
 }
 return image;
}
