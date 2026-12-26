import assert from 'node:assert/strict';
import {join} from 'node:path';
import {isCandidateApiRequest} from '../candidate-browser-qa-config.mjs';

// Real retail UI against synthetic API only. Exercise a sold-out structured garment
// on every width and an ambiguous acknowledgement with the last open offer consumed.
export async function testSoldOutPreorders({browser,base,out,demo,user}){
 const widths=[320,375,390,430,768,1024,1440,1920];
 for(const width of widths){
  const guest=width===375,paused=width===430||width===1024;
  const single=width===768,unavailable=width===1920,paging=width===320,cancelled=width===1440;
  let received=null,requests=0,soldOut=false,retry=true,reservations=0,reads=0,revoked=false;
  const ctx=await browser.newContext({viewport:{width,height:width<600?812:900},serviceWorkers:'block',reducedMotion:'reduce'});
  const product={...demo,variants:demo.variants.map(item=>({...item,points:[]}))};
  const makeOffer=(id,skuId)=>({id,skuId,variant:'Устаревшее название',available:3,closesOn:'2027-01-02',plannedOn:'2027-02-02'});
  const offers=[makeOffer('interest-black','black-l'),makeOffer('interest-red','red-xl')];
  await ctx.route('**/*',async route=>{
   const request=route.request(),u=new URL(request.url()),path=u.pathname;
   if(u.origin===base)return route.continue();
   if(!isCandidateApiRequest(u))return route.abort();
   const send=json=>route.fulfill({json});
   if(path==='/auth/refresh')return guest?route.fulfill({status:401,json:{}}):send({user,accessToken:'fixture-token'});
   if(path==='/auth/me')return send(user);
   if(path==='/site-settings/public')return send({settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:!paused}}});
   if(path==='/market/status')return send({enabled:true,storefrontOpen:width!==430,sandbox:!paused});
   if(path==='/market/catalog/'+product.id)return send(product);
   if(path==='/market/sandbox/products/'+product.id+'/preorders'){
    reads++;
    if(unavailable&&retry){retry=false;return route.fulfill({status:503,json:{statusCode:503,message:'Unavailable'}})}
    if(paging&&!soldOut){
     const key=u.searchParams.get('after');assert.ok(key===null||key==='black-l');
     return send(key?{simulation:true,items:[offers[1]]}:{simulation:true,items:[offers[0]],nextAfter:'black-l'});
    }
    return send({simulation:true,items:soldOut?[]:single?[offers[1]]:offers});
   }
   if(path==='/market/sandbox/preorders'&&request.method()==='POST'){
    assert(!guest&&!paused);requests++;
    const data=request.postDataJSON();
    assert.equal(data.offerId,'interest-red');assert.equal(data.quantity,2);
    assert.match(data.requestKey,/^[a-f0-9-]{36}$/);
    if(!received){received=data;soldOut=true;return route.abort('failed')}
    assert.deepEqual(data,received);
    if(requests===2)return send({id:'wrong-offer',offerId:'other',state:'REQUESTED',quantity:data.quantity});
    return send({id:'interest-receipt',offerId:data.offerId,state:cancelled?'CANCELLED':'REQUESTED',quantity:data.quantity});
   }
   if(path==='/market/sandbox/preorders/me')return send({items:received?[{id:'interest-receipt',quantity:received.quantity,
    plannedOn:'2027-02-02',state:revoked?'CANCELLED':'REQUESTED',offer:{isActive:true,closesOn:'2027-01-02',sku:{variant:'Красный · XL',product:{title:product.title}}}}]:[],hasMore:false});
   if(path==='/market/sandbox/preorders/me/interest-receipt/cancel'){revoked=true;return send({state:'CANCELLED'})}
   if(request.method()==='POST')reservations++;
   return send({});
  });
  const a=await ctx.newPage();a.setDefaultTimeout(7500);
  try{
   await a.goto(base+'/market/product/'+product.id);
   await a.getByRole('button',{name:'Только необходимые',exact:true}).click();
   const panel=a.getByRole('region',{name:'Тестовый предзаказ',exact:true});
   const buy=a.getByRole('button',{name:'В корзину',exact:true});
   if(paused){
    if(width===430)await a.getByRole('heading',{name:'Витрина USD Market временно закрыта'}).waitFor();
    else await buy.waitFor();
    assert.equal(await panel.count(),0);assert.equal(reads,0);
    continue;
   }
   await buy.waitFor();assert(await buy.isDisabled());
   await a.getByText('Все варианты распроданы.',{exact:true}).waitFor();
   assert.equal(await a.getByText('Выберите цвет, чтобы увидеть остатки по размерам.').count(),0);
   assert(await a.getByRole('radio',{name:'Красный',exact:true}).isDisabled());
   if(unavailable){await panel.getByRole('button',{name:'Повторить'}).click()}
   if(paging){
    await panel.getByRole('button',{name:'Следующие варианты'}).click();
    await panel.getByText('Красный · XL',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Предыдущие варианты'}).click();
    await panel.getByText('Чёрный · L',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Следующие варианты'}).click();
    await panel.getByText('Красный · XL',{exact:true}).waitFor();
   }else if(!single){
    await panel.getByRole('group',{name:'Вариант для предзаказа'}).waitFor();
    assert.equal(await panel.getByRole('button',{name:'Записать тестовую заявку'}).count(),0);
    await panel.locator('label').filter({has:a.getByRole('radio',{name:'Красный · XL',exact:true})}).click();
   }
   if(guest){
    assert.equal(await panel.getByRole('link',{name:'Войти для предзаказа'}).getAttribute('href'),'/login?next=%2Fmarket%2Fproduct%2F'+product.id);
    assert.equal(await panel.getByRole('button',{name:'Записать тестовую заявку'}).count(),0);
    continue;
   }
   await panel.getByLabel('Количество').fill('2');
   assert(await a.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
   if(width===390||width===1440){
    await panel.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await a.screenshot({path:join(out,'preorder-sold-out-'+width+'.png')});
   }
   await panel.getByRole('button',{name:'Записать тестовую заявку'}).click();
   await panel.getByText(/Ответ не подтверждён/).waitFor();
   assert(await panel.getByLabel('Количество').isDisabled());
   if(!single&&!paging)assert(await panel.getByRole('radio',{name:'Чёрный · L'}).isDisabled());
   await panel.getByRole('button',{name:'Проверить заявку'}).click();
   await panel.getByText(/Ответ не подтверждён/).waitFor();
   assert.equal(await panel.getByText('Заявка записана.',{exact:false}).count(),0);
   await panel.getByRole('button',{name:'Проверить заявку'}).click();
   await panel.getByText(cancelled?'Эта заявка уже отменена.':'Заявка записана.',{exact:false}).waitFor();assert.equal(requests,3);
   if(cancelled){assert.equal(await panel.getByText('Заявка записана.',{exact:false}).count(),0);continue}
   await panel.getByRole('link',{name:'Мои предзаказы'}).click();
   const mine=a.getByRole('region',{name:'Мои тестовые предзаказы'});await mine.getByText('2 шт.',{exact:false}).waitFor();
   await mine.getByRole('button',{name:'Отозвать заявку'}).click();await mine.getByText('Заявка отменена.',{exact:true}).waitFor();
   assert(revoked);assert.equal(reservations,0);
  }finally{await ctx.close()}
 }
 console.log('Sold-out preorder: 8 widths, structured SKU and future batch independent; gated and guest paths, API retry, exact-key replay, history and cancellation.');
}
