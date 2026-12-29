import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalForRoute,openGraphImageUrl,publicImageAssetUrl,publicBrandingAssetUrl,socialTitleForRoute} from '../src/public/metadata-model.ts';

const origin='https://app.usd-russia.ru';

test('canonical tags use the actual public route instead of repeating the CMS homepage canonical',()=>{
 assert.equal(canonicalForRoute('/stages/123','https://app.usd-russia.ru/',origin),origin+'/stages/123');
 assert.equal(canonicalForRoute('/participants/abc?ref=private#history','/',origin),origin+'/participants/abc');
 assert.equal(canonicalForRoute('/records',undefined,origin),origin+'/records');
 assert.equal(canonicalForRoute('/','https://app.usd-russia.ru/landing?campaign=x#top',origin),origin+'/landing');
});

test('canonical metadata never crosses from the prerelease site to the primary domain',()=>{
 assert.equal(canonicalForRoute('/','https://usd-russia.ru/',origin),origin+'/');
 assert.equal(canonicalForRoute('//evil.example/steal','https://usd-russia.ru/',origin),origin+'/');
 assert.equal(canonicalForRoute('/results','javascript:alert(1)',origin),origin+'/results');
});

test('Open Graph images accept web URLs but reject non-image schemes',()=>{
 assert.equal(openGraphImageUrl('/uploads/hero.webp',origin),origin+'/uploads/hero.webp');
 assert.equal(openGraphImageUrl('https://cdn.example.com/hero.webp',origin),'https://cdn.example.com/hero.webp');
 for(const bad of ['mailto:person@example.com','tel:+70000000000','javascript:alert(1)','//evil.example/a.png','\\\\evil.example\\a.png']){
  assert.equal(openGraphImageUrl(bad,origin),origin+'/usd/usd-social-preview-v1.png');
 }
});

test('CMS homepage social title does not override individual stage and participant previews',()=>{
 assert.equal(socialTitleForRoute('/','USD — Главная','Официальный USD'),'Официальный USD');
 assert.equal(socialTitleForRoute('/stages/123','Этап в Тюмени — USD','Официальный USD'),'Этап в Тюмени — USD');
 assert.equal(socialTitleForRoute('/participants/abc','Участник — USD','Официальный USD'),'Участник — USD');
 assert.equal(socialTitleForRoute('/','USD — Главная','  '),'USD — Главная');
});

test('HTTPS pages never embed mixed-content images or credentials from CMS',()=>{
 const fallback=origin+'/usd/usd-social-preview-v1.png';
 for(const value of [
  'http://cdn.example.com/hero.webp',
  'https://user:password@cdn.example.com/hero.webp',
  'javascript:alert(1)',
  'data:image/svg+xml,<svg/>',
  '/uploads/hero\\\\broken.webp',
  'https://cdn.example.com/hero.webp\\\\broken',
  'https://cdn.example.com/hero.webp\nX-Injected: yes',
 ])assert.equal(openGraphImageUrl(value,origin),fallback,value);
 assert.equal(openGraphImageUrl('https://cdn.example.com/hero.webp',origin),'https://cdn.example.com/hero.webp');
 assert.equal(publicImageAssetUrl('/uploads/logo.svg',origin,'/fallback.svg'),origin+'/uploads/logo.svg');
 assert.equal(publicImageAssetUrl('http://cdn.example.com/logo.svg',origin,'/fallback.svg'),origin+'/fallback.svg');
 assert.equal(publicImageAssetUrl('mailto:admin@example.com',origin,'/fallback.svg'),origin+'/fallback.svg');
 assert.equal(publicImageAssetUrl('',origin,'/fallback.svg'),origin+'/fallback.svg');
 assert.equal(openGraphImageUrl('http://cdn.example.com/hero.webp','http://localhost:3000'),'http://cdn.example.com/hero.webp');
});

test('canonical override rejects embedded credentials on the same hostname',()=>{
 assert.equal(canonicalForRoute('/','https://user:secret@app.usd-russia.ru/private',origin),origin+'/');
});

test('public metadata clears stale CMS keywords and uses per-route social titles',async()=>{
 const {readFile}=await import('node:fs/promises');
 const shell=await readFile(new URL('../src/public/PremiumShell.tsx',import.meta.url),'utf8');
 assert.match(shell,/socialTitleForRoute\(path,text,settings\.seo\?\.ogTitle\)/);
 assert.match(shell,/set\('keywords',home\?\(settings\.seo\?\.keywords\|\|''\):''\)/);
 assert.match(shell,/set\('robots',robotsDirective\(meta.indexable,location.origin\)\)/);
 assert.match(shell,/publicBrandingAssetUrl\(settings\.branding\?\.faviconUrl/);
});

test('default share image is the branded social banner; custom CMS images still work',()=>{
 assert.equal(openGraphImageUrl(undefined,origin),origin+'/usd/usd-social-preview-v1.png');
 assert.equal(openGraphImageUrl('/usd/usd-show-hero.webp',origin),origin+'/usd/usd-social-preview-v1.png');
 assert.equal(openGraphImageUrl('/uploads/custom-banner.png',origin),origin+'/uploads/custom-banner.png');
});

test('branding resolves CMS media metadata to image bytes on the configured API',()=>{
 const fallback='/usd/usd-emblem-192.webp';
 const stored='/media/public/SITE_ASSET/branding-logoUrl';
 assert.equal(publicBrandingAssetUrl(stored,origin,fallback,'https://api.usd-russia.ru'),
  'https://api.usd-russia.ru/media/public-file/SITE_ASSET/branding-logoUrl');
 assert.equal(publicBrandingAssetUrl(origin+stored,origin,fallback,'/venue-api'),
  origin+'/venue-api/media/public-file/SITE_ASSET/branding-logoUrl');
 assert.equal(publicBrandingAssetUrl('https://cdn.example.com/logo.webp',origin,fallback,'/venue-api'),
  'https://cdn.example.com/logo.webp');
 assert.equal(publicBrandingAssetUrl('',origin,fallback,'/venue-api'),origin+fallback);
 assert.equal(publicBrandingAssetUrl('http://cdn.example.com/logo.webp',origin,fallback,'/venue-api'),origin+fallback);
 assert.equal(publicBrandingAssetUrl('https://cdn.example.com'+stored,origin,fallback,'/venue-api'),
  'https://cdn.example.com'+stored);
});

test('hydrated staging metadata stays noindex for otherwise indexable routes', async () => {
 const {robotsDirective} = await import('../src/public/metadata-model.ts');
 assert.equal(robotsDirective(true, 'https://usd-staging.invalid'), 'noindex, nofollow, noarchive');
 assert.equal(robotsDirective(false, 'https://usd-staging.invalid'), 'noindex, nofollow, noarchive');
 assert.equal(robotsDirective(true, 'https://usd-russia.ru'), 'index, follow');
 assert.equal(robotsDirective(false, 'https://usd-russia.ru'), 'noindex, nofollow');
});


test('knowledge library aliases resolve to its standalone canonical route',()=>{
 const origin='https://usd-russia.ru';
 for(const path of ['/news?feed=wiki','/news?feed=wiki&view=forum','/news?feed=wiki&view=write'])assert.equal(canonicalForRoute(path,undefined,origin),origin+'/wiki');
 const article='/news/wiki-f0000001-aaaa-4bbb-8ccc-ddddeeeeeeee';assert.equal(canonicalForRoute(article,undefined,origin),origin+article.replace('/news','/wiki'));
});
