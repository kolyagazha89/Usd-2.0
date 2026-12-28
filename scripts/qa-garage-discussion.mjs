// Production frontend bundle on localhost. All API replies use test data.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const tooling=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const engine=process.env.USD_DISCUSSION_BROWSER??'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const output=resolve(process.env.DEST||'candidate-browser-qa/garage-discussion');
const dist=resolve(process.env.DIST||'frontend/dist');
const files={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
await mkdir(output,{recursive:true});
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const disk=resolve(dist,'.'+(extname(path)?path:'/index.html'));
  if(!disk.startsWith(dist+sep))return void res.writeHead(404).end();
  const bytes=await readFile(disk);
  res.writeHead(200,{'Content-Type':files[extname(disk)]??'application/octet-stream'}).end(bytes);
 }catch{res.writeHead(404).end()}
});
const browser=await tooling[engine].launch(getBrowserLaunchOptions());
await new Promise(ready=>server.listen(0,'127.0.0.1',ready));
const origin='http://127.0.0.1:'+server.address().port;
const date='2026-12-20T12:00:00Z';
const car={id:'fixture-car',brand:'Lada',model:'2107',configurations:[]};
const story={id:'fixture-story',title:'Закрытый короб для 12″',body:'После замеров перенёс порт ближе к спинке сиденья.',publishedAt:date};
const user={id:'fixture-user',email:'fixture@example.invalid',role:'PARTICIPANT',participantId:'fixture-person'};
const garage='/garage-journal/cars/'+car.id;
const base=garage+'/articles/'+story.id;
const route='/cars/'+car.id+'?journal='+story.id;
const publishedBody='Да, попробую поставить распорку на следующей неделе.';
const makeComment=(id,author,body,more={})=>({id,author,authorParticipantId:'fixture-person-'+id,body,likes:0,liked:false,createdAt:date,updatedAt:date,...more});

try{
 for(const width of getCandidateQaOptions().widths){
  const modes=width===390?['member','guest','legacy','private']:width===1440?['member','guest','private']:['member','guest'];
  for(const mode of modes){
   const member=mode!=='guest',legacy=mode==='legacy',privateProfile=mode==='private';
   const context=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,
    reducedMotion:'reduce',serviceWorkers:'block'});
   const original=makeComment('root-one','Денис','Короб интересно развернули. На какой частоте настроили порт?',{likes:2});
   const initialReply=makeComment('reply-one','Роман','После замера получилось 35 Гц.');
   const olderReplies=Array.from({length:20},(_,i)=>makeComment('older-'+i,'Антон','Замер № '+(i+1)));
   const second=makeComment('root-two','Илья','Интересно, что будет с результатом после обкатки.');
   let replies=[initialReply,...olderReplies],articleLikes=8,articleLiked=false,replyReads=0,failReply=true,hiddenReplies=false;
   const replyWrites=[],reactionWrites=[],reports=[];
   let releaseFailure;
   const pendingFailure=new Promise(done=>{releaseFailure=done});
   try{
    await context.addInitScript(()=>localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2'));
    await context.route('**/*',async handler=>{
     const url=new URL(handler.request().url()),path=url.pathname,method=handler.request().method();
     if(url.origin===origin)return ['GET','HEAD'].includes(method)?handler.continue():handler.abort();
     if(!isCandidateApiRequest(url))return handler.abort();
     if(method==='OPTIONS')return handler.fulfill({status:204});
     const send=(json,status=200)=>handler.fulfill({json,status});
     const page=(items,hasMore=false)=>({enabled:true,items,hasMore});
     if(path==='/auth/refresh')return member?send({accessToken:'synthetic-fixture',user}):send({message:'Нет сессии'},401);
     if(path==='/auth/me')return member?send(user):send({message:'Нет сессии'},401);
     if(path==='/cars/'+car.id)return send(car);
     if(path===garage+'/public/'+story.id)return send(page([story]));
     if(path===base+'/discussion'+(member?'/me':'')&&method==='GET'){
      const comments=legacy?[(({likes,liked,...comment})=>({...comment,mine:true,version:1}))(original)]:
       [{...original,replyCount:replies.length},second];
      return send({...page(comments),likes:articleLikes,liked:articleLiked,...(member&&!legacy?{canComment:!privateProfile}:{})});
     }
     if(path===base+'/comments/'+original.id+'/replies'+(member?'/me':'')&&method==='GET'){
      replyReads++;
      if(hiddenReplies)return send({message:'Ответы не доступны'},404);
      const offset=Number(url.searchParams.get('page'))*20;
      return send(page(replies.slice(offset,offset+20),replies.length>offset+20));
     }
     if(member&&path===base+'/reaction'&&['PUT','DELETE'].includes(method)){
      articleLiked=method==='PUT';articleLikes=articleLiked?9:8;
      return send({likes:articleLikes,liked:articleLiked});
     }
     if(member&&path===base+'/comments/'+initialReply.id+'/reaction'&&['PUT','DELETE'].includes(method)){
      reactionWrites.push(method);
      initialReply.liked=method==='PUT';initialReply.likes=initialReply.liked?1:0;
      return send({likes:initialReply.likes,liked:initialReply.liked});
     }
     if(member&&path===base+'/comments'&&method==='POST'){
      const data=handler.request().postDataJSON();replyWrites.push(data);
      if(failReply){failReply=false;await pendingFailure;return send({message:'Потеряно соединение. Повторите отправку.'},503)}
      assert.equal(data.replyToId,initialReply.id);
      replies=[...replies,makeComment('new-reply','Николай',data.body,{replyToAuthor:initialReply.author,mine:true,version:1})];
      return send({id:'new-reply',version:1},201);
     }
     if(member&&path===base+'/reports'&&method==='POST'){
      reports.push(handler.request().postDataJSON());return send({received:true},201);
     }
     if(method!=='GET')return handler.abort();
     if(path==='/site-settings/public')return send({settings:{features:{communityFollows:false},homepage:{blocks:[]},branding:{},legal:{}}});
     return send([]);
    });
    const page=await context.newPage();
    await page.goto(origin+route);
    await page.getByRole('heading',{name:story.title}).waitFor();
    const area=page.getByRole('region',{name:'Обсуждение'});
    const button=(name,scope=area)=>scope.getByRole('button',{name,exact:true});
    const thread=area.locator('.garage-comment-thread').filter({hasText:original.body});
    if(legacy){
     await button('Изменить комментарий',thread).waitFor();
     await area.getByText('Проверка доступа к комментариям недоступна.',{exact:false}).waitFor();
     assert.equal(await area.getByRole('form',{name:'Новый комментарий'}).count(),0);
     assert.equal(await button('Ответить',thread).count(),0);
     assert.equal(await button('Нравится комментарий',thread).count(),0);
     assert.equal(await button('Отметка «Нравится», 8').count(),0);
     console.log(`${engine} ${width}px legacy API: OK`);
     continue;
    }
    if(privateProfile){
     await area.getByRole('link',{name:'Настройки профиля'}).waitFor();
     const profileLinks=area.locator('.garage-discussion-profile-links');
     for(const [name,href] of [['Настройки профиля','/participant?tab=profile&section=personal'],['Согласия на публикацию','/participant?tab=profile&section=consents']]){
      const link=profileLinks.getByRole('link',{name,exact:true});
      assert.equal(await link.getAttribute('href'),href);
      assert.ok(await link.evaluate(el=>el.getBoundingClientRect().height>=44&&getComputedStyle(el).textDecorationLine.includes('underline')));
      await page.keyboard.press('Tab');await link.focus();
      assert.equal(await link.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
     }
     await page.evaluate(()=>document.activeElement?.blur());
     await area.evaluate(node=>{const header=document.querySelector('.p-public-header').getBoundingClientRect().bottom; window.scrollBy({top:node.getBoundingClientRect().top-header-20,behavior:'instant'})});
     await page.screenshot({path:resolve(output,`${engine}-${width}-private-profile.png`)});
     assert.equal(await area.getByRole('form',{name:'Новый комментарий'}).count(),0);
     assert.equal(await button('Ответить',thread).count(),0);
     assert.equal(await button('Отметка «Нравится», 8').count(),0);
     assert.equal(await button('Нравится комментарий',thread).count(),0);
     await button('21 ответ',thread).click();
     await thread.getByText(initialReply.body,{exact:true}).waitFor();
     assert.equal(await button('Ответить',thread).count(),0);
     console.log(`${engine} ${width}px private profile: OK`);
     continue;
    }
    await button('21 ответ',thread).waitFor();
    assert.equal(replyReads,0,'collapsed threads must not request replies');
    await button('21 ответ',thread).click();
    await thread.getByText(initialReply.body,{exact:true}).waitFor();
    assert.equal(await thread.getByText('Замер № 20',{exact:true}).count(),0);
    await button('Ещё ответы',thread).click();
    await thread.getByText('Замер № 20',{exact:true}).waitFor();
    const row=thread.locator('.garage-reply-list>li').filter({hasText:initialReply.body});
    if(!member){
     assert.equal(await button('Ответить',thread).count(),0);
     assert.equal(await button('Нравится комментарий',row).count(),0);
     assert.equal(await area.getByRole('link',{name:/Войти и оценить/}).count(),1);
    }else{
     await button('Отметка «Нравится», 8').click();
     await button('Отметка «Нравится», 9').waitFor();
     const heart=button('Нравится комментарий',row);
     await heart.click();
     await heart.and(row.getByRole('button',{pressed:true})).waitFor();
     assert.equal(await button('Отметка «Нравится», 9').getAttribute('aria-pressed'),'true');
     await heart.click();
     await heart.and(row.getByRole('button',{pressed:false})).waitFor();
     assert.deepEqual(reactionWrites,['PUT','DELETE']);

     await button('Ответить',row).click();
     const replyForm=row.getByRole('form',{name:'Новый ответ'});
     const replyBox=replyForm.getByRole('textbox',{name:'В ответ: Роман'});
     await replyBox.fill(publishedBody);
     assert.equal(await replyBox.evaluate(element=>element===document.activeElement),true);
     await page.screenshot({path:resolve(output,`${engine}-${width}-compose-reply.png`)});
     await button('Отправить ответ',replyForm).click();
     // A second reply target cannot replace the active composer during a write.
     assert.equal(await button('Ответить',thread.locator(':scope > .garage-comment-line')).isDisabled(),true);
     releaseFailure();
     await replyForm.locator('textarea').evaluate(element=>element.scrollIntoView({block:'center'}));
     await thread.getByRole('alert').filter({hasText:/Потеряно соединение/}).waitFor();
     assert.equal(await replyBox.inputValue(),publishedBody);
     await button('Отправить ответ',replyForm).click();
     await thread.getByText('Ответ опубликован.',{exact:true}).waitFor();
     await thread.getByText('В ответ: Роман',{exact:true}).waitFor();
     assert.equal(await thread.getByText(publishedBody,{exact:true}).count(),1);
     assert.equal(replyWrites.length,2);
     assert.equal(replyWrites[0].requestKey,replyWrites[1].requestKey);
     const widthFits=await area.evaluate(element=>element.scrollWidth<=element.clientWidth+1);
     assert.equal(widthFits,true,'discussion must fit the viewport');
     await row.scrollIntoViewIfNeeded();
     await page.screenshot({path:resolve(output,`${engine}-${width}-discussion.png`)});
     await button('Пожаловаться на комментарий',row).click();
     await button('Отправить жалобу').click();
     await area.getByText('Жалоба отправлена модератору.',{exact:true}).waitFor();
     assert.equal(reports[0].commentId,initialReply.id);
    }
    await button('Скрыть ответы',thread).click();
    hiddenReplies=true;
    await button(member?'22 ответа':'21 ответ',thread).click();
    await thread.getByText('Ответы больше недоступны.',{exact:true}).waitFor();
    assert.equal(await thread.getByText(initialReply.body,{exact:true}).count(),0);
    console.log(`${engine} ${width}px ${member?'участник':'гость'}: OK`);
   }finally{await context.close()}
  }
 }
}finally{await browser.close();await new Promise(done=>server.close(done))}
