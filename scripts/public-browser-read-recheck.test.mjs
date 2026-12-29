import test from 'node:test';
import assert from 'node:assert/strict';
import {recheckFailedPublicReads} from './public-browser-read-recheck.mjs';

const media='https://api.usd-russia.ru/media/public-file/SITE_ASSET/stage-poster-test';
const records='https://api.usd-russia.ru/records/current';
const request=(url,reason='read failed')=>({method:'GET',url,reason});
const image=()=>new Response(new Uint8Array([137,80,78,71]),{
  headers:{'content-type':'image/png'},
});

test('one network-cancelled image is recovered by a fresh safe GET',async()=>{
 let calls=0,options;
 const result=await recheckFailedPublicReads([request(media)],async (_url,opts)=>{
   calls++;options=opts;return image();
 });
 assert.equal(calls,1);
 assert.equal(options.method,'GET');
 assert.equal(options.redirect,'manual');
 assert.deepEqual(result.unresolved,[]);
 assert.equal(result.recovered.length,1);
});

test('isolated read retries transient 503, then verifies JSON list',async()=>{
 let calls=0;
 const result=await recheckFailedPublicReads([request(records)],async()=>{
   calls++;
   return calls===1?new Response('',{status:503}):
     new Response('[]',{headers:{'content-type':'application/json'}});
 });
 assert.equal(calls,2);
 assert.deepEqual(result.unresolved,[]);
 assert.equal(result.recovered[0].attempts,2);
});

test('repeated read failure remains release-blocking',async()=>{
 let attempts=0;
 const result=await recheckFailedPublicReads([request(media)],async()=>{
   attempts++;throw new Error('socket closed');
 });
 assert.equal(attempts,2);
 assert.equal(result.unresolved.length,1);
 assert.deepEqual(result.recovered,[]);
});

test('never follows 302, never accepts 404, never treats HTML as JSON',async()=>{
 for(const response of [
   new Response('',{status:302,headers:{location:'https://usd-russia.ru/'}}),
   new Response('',{status:404}),
   new Response('<html>wrong</html>',{headers:{'content-type':'text/html'}}),
 ]){
   let calls=0;
   const result=await recheckFailedPublicReads([request(records)],async(_url,opts)=>{
     assert.equal(opts.redirect,'manual');calls++;return response;
   });
   assert.equal(calls,1);
   assert.equal(result.unresolved.length,1);
 }
});

test('does not issue any request for old host, foreign host, insecure URL or mutation',async()=>{
 const input=[
   request('https://app.usd-russia.ru/records/current'),
   request('https://usd-russia.ru.evil.example/robots.txt'),
   {method:'POST',url:records,reason:'read failed'},
   request('http://api.usd-russia.ru/records/current'),
 ];
 let calls=0;
 const result=await recheckFailedPublicReads(input,async()=>{calls++;return image()});
 assert.equal(calls,0);
 assert.equal(result.unresolved.length,4);
});

test('rechecks an approved root-domain public document over HTTPS GET only',async()=>{
 let calls=0;
 const result=await recheckFailedPublicReads([
   request('https://usd-russia.ru/robots.txt'),
 ],async(url,options)=>{
   calls++;
   assert.equal(url,'https://usd-russia.ru/robots.txt');
   assert.equal(options.method,'GET');
   assert.equal(options.redirect,'manual');
   return new Response('User-agent: *\\nDisallow: /admin\\n',{headers:{'content-type':'text/plain'}});
 });
 assert.equal(calls,1);
 assert.deepEqual(result.unresolved,[]);
 assert.equal(result.recovered.length,1);
});

test('deduplicates repeated cancelled subrequests, keeps literal redirects fatal',async()=>{
 let calls=0;
 const result=await recheckFailedPublicReads([
   request(media),request(media),
   {method:'GET',url:records,reason:'redirect'},
 ],async()=>{calls++;return image()});
 assert.equal(calls,1);
 assert.equal(result.recovered.length,1);
 assert.deepEqual(result.unresolved,[]);
});

test('empty successful response is not treated as a healthy image',async()=>{
 const result=await recheckFailedPublicReads([request(media)],async()=>
   new Response('',{headers:{'content-type':'image/webp'}}));
 assert.equal(result.recovered.length,0);
 assert.equal(result.unresolved.length,1);
});

test('only canonical idle and readiness endpoints recover an intentional 204',async()=>{
 for(const route of ['/usd-maintenance-status','/usd-maintenance-ready']){
   const url='https://usd-russia.ru'+route;
   let calls=0;
   const result=await recheckFailedPublicReads([request(url)],async(u,opts)=>{
     assert.equal(u,url);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'manual');
     calls++;return new Response(null,{status:204});
   });
   assert.equal(calls,1);
   assert.deepEqual(result.unresolved,[]);
   assert.deepEqual(result.recovered,[{url,attempts:1}]);
 }
});

test('204 on other paths, API host, noncanonical maintenance URL remains blocking',async()=>{
 for(const url of [
   records, media,'https://usd-russia.ru/robots.txt',
   'https://api.usd-russia.ru/usd-maintenance-status',
   'https://usd-russia.ru:444/usd-maintenance-status',
   'https://usd-russia.ru/usd-maintenance-status?other=1',
   'https://usd-russia.ru/usd-maintenance-ready/',
 ]){
   const result=await recheckFailedPublicReads([request(url)],async()=>new Response(null,{status:204}));
   assert.deepEqual(result.recovered,[],url);
   assert.equal(result.unresolved.length,1,url);
 }
});

test('maintenance probes never accept active 503, redirects or a 200 impostor',async()=>{
 for(const route of ['/usd-maintenance-status','/usd-maintenance-ready']){
   for(const [status,body,headers,callsExpected] of [
     [503,'{"state":"updating"}',{'content-type':'application/json'},2],
     [302,null,{location:'https://usd-russia.ru/'},1],
     [200,'healthy-looking',{'content-type':'text/plain'},1],
   ]){
     let calls=0;
     const result=await recheckFailedPublicReads([request('https://usd-russia.ru'+route)],async()=>{
       calls++;return new Response(body,{status,headers});
     });
     assert.equal(calls,callsExpected);
     assert.deepEqual(result.recovered,[]);
     assert.equal(result.unresolved.length,1);
   }
 }
});
