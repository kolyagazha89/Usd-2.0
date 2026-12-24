import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {renderSeoDocument,staticSeoRoutes} from '../scripts/generate-seo-pages.mjs';

const html='<html lang="ru"><head><meta name="description" content="Generic"><meta property="og:title" content="Generic"><meta property="og:description" content="Generic"><title>Generic</title></head><body><div id="root"></div></body></html>';

test('static public routes are rendered with distinctive server-visible metadata',()=>{
 const stages=renderSeoDocument(html,'/stages');
 const news=renderSeoDocument(html,'/news');
 assert.match(stages,/<title>Этапы соревнований по автозвуку/);
 assert.match(stages,/rel="canonical" href="https:\/\/app\.usd-russia\.ru\/stages"/);
 assert.match(news,/<title>Новости соревнований по автозвуку/);
 assert.notEqual(stages,news);
 assert.ok(staticSeoRoutes.length>=12);
});

test('prerender keeps the React mount point and includes structured organization data on home',()=>{
 const home=renderSeoDocument(html,'/');
 assert.match(home,/<div id="root"><\/div>/);
 assert.match(home,/type="application\/ld\+json"/);
 assert.match(home,/"@type":"Organization"/);
 assert.match(home,/property="og:url"/);
 assert.throws(()=>renderSeoDocument(html,'/admin'));
});

test('nginx uses static route HTML and still falls back to React for dynamic stage URLs',async()=>{
 const nginx=await readFile(new URL('../nginx.conf',import.meta.url),'utf8');
 assert.match(nginx,/try_files \$uri \$uri\/ \$uri\.html @spa/);
 assert.match(nginx,/rewrite \^ \/index\.html last/);
 assert.ok(nginx.includes("~^/hall-of-fame/?$ 1;"),"Hall of Fame accepts the trailing slash without accepting nested paths");
});

test('primary-domain SEO build generates canonical and sitemap on the approved origin',async()=>{
 const {mkdtemp,rm,readFile,writeFile}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {generateStaticSeoPages}=await import('../scripts/generate-seo-pages.mjs');
 const tmp=await mkdtemp(join(tmpdir(),'usd-domain-'));
 try{
  await writeFile(join(tmp,'index.html'),html);
  await writeFile(join(tmp,'robots.txt'),'User-agent: *\nDisallow: /admin\nSitemap: https://app.usd-russia.ru/sitemap.xml\n');
  await generateStaticSeoPages(tmp,'https://usd-russia.ru');
  const stages=await readFile(join(tmp,'stages.html'),'utf8');
  const robots=await readFile(join(tmp,'robots.txt'),'utf8');
  assert.match(stages,/rel="canonical" href="https:\/\/usd-russia\.ru\/stages"/);
  assert.match(stages,/property="og:image" content="https:\/\/usd-russia\.ru\//);
  assert.match(robots,/Sitemap: https:\/\/usd-russia\.ru\/sitemap\.xml/);
  assert.match(robots,/Disallow: \/admin/);
 }finally{await rm(tmp,{recursive:true,force:true});}
});

test('SEO export rejects unexpected canonical origins',async()=>{
 const {generateStaticSeoPages}=await import('../scripts/generate-seo-pages.mjs');
 for(const bad of ['https://evil.example','http://usd-russia.ru','https://usd-russia.ru.evil.example','https://user@usd-russia.ru']){
  await assert.rejects(()=>generateStaticSeoPages('/tmp/never-exists',bad),/origin|domain|canonical/i);
 }
});

test('all public static pages include the real social banner and its exact dimensions without requiring JS',async()=>{
 for(const route of staticSeoRoutes){
  const page=renderSeoDocument(html,route,'https://usd-russia.ru');
  assert.equal((page.match(/property="og:image"/g)||[]).length,1);
  assert.ok(page.includes('property="og:image" content="https://usd-russia.ru/usd/usd-social-preview-v1.png"'));
  assert.ok(page.includes('property="og:image:width" content="1200"'));
  assert.ok(page.includes('property="og:image:height" content="630"'));
  assert.ok(page.includes('name="twitter:card" content="summary_large_image"'));
  assert.ok(!page.includes('/usd/usd-show-hero.webp'));
 }
 const png=await readFile(new URL('../public/usd/usd-social-preview-v1.png',import.meta.url));
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.equal(png.readUInt32BE(16),1200);
 assert.equal(png.readUInt32BE(20),630);
 assert.ok(png.length<1024*1024,'preview must be lightweight');
});

test('synthetic staging never advertises indexing or the public sitemap', async () => {
 const {mkdtemp,rm,writeFile}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {generateStaticSeoPages}=await import('../scripts/generate-seo-pages.mjs');
 const tmp=await mkdtemp(join(tmpdir(),'usd-candidate-seo-'));
 const origin='https://usd-staging.invalid';
 try{
  await writeFile(join(tmp,'index.html'),html);
  await writeFile(join(tmp,'robots.txt'),'User-agent: *\nSitemap: https://app.usd-russia.ru/sitemap.xml\n');
  await generateStaticSeoPages(tmp,origin);
  for(const path of staticSeoRoutes){
   const page=await readFile(join(tmp,path==='/'?'index.html':path.slice(1)+'.html'),'utf8');
   assert.match(page,/<meta name="robots" content="noindex, nofollow, noarchive">/);
   assert.ok(page.includes('rel="canonical" href="'+origin+path+'"'));
   assert.doesNotMatch(page,/https:\/\/(?:app\.)?usd-russia\.ru/);
  }
  assert.equal(await readFile(join(tmp,'robots.txt'),'utf8'),'User-agent: *\nDisallow: /\n');
 }finally{await rm(tmp,{recursive:true,force:true});}
});

test('staging origin is exact and cannot be widened to a public or deceptive hostname', ()=>{
 for(const bad of ['https://test.usd-russia.ru','http://usd-staging.invalid',
                   'https://usd-staging.invalid.evil.example','https://usd-staging.invalid/',
                   'https://usd-staging.invalid:8443','https://name@usd-staging.invalid']){
  assert.throws(()=>renderSeoDocument(html,'/',bad),/origin/i);
 }
});

test('the staging watermark is visible before hydration, outside the app root, and never present in public builds', () => {
 const candidate=renderSeoDocument(html,'/stages','https://usd-staging.invalid');
 assert.match(candidate,/<title>\[TEST\] /);
 assert.match(candidate,/<aside id="usd-candidate-banner"[^>]*>.*Тестовый стенд USD.*Данные вымышлены.*<\/aside><div id="root">/);
 for(const origin of ['https://usd-russia.ru','https://app.usd-russia.ru']){
  const production=renderSeoDocument(html,'/stages',origin);
  assert.doesNotMatch(production,/usd-candidate-banner|\[TEST\]|Тестовый стенд USD/);
 }
});
