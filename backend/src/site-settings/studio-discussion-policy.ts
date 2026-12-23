import {BadRequestException,NotFoundException} from '@nestjs/common';
import {featureEnabled,featureControlsFromNavigation} from './feature-controls';
import {publicPartner} from './studio-placement';
import {asStudioObject} from './studio-photo-registry';
import {readStudioWorks} from './studio-profile';
import {publicationVersion} from '../participants/publication-consent';

const routeId=/^[a-zA-Z0-9_-]{1,128}$/;
export function publicWorkScope(settings:{navigation:unknown;partners:unknown;legal:unknown}|null,studioId:string,routeKey:string){
 const missing=()=>new NotFoundException('Работа недоступна');
 if(!routeId.test(studioId)||!routeId.test(routeKey)||!featureEnabled('usdPro',featureControlsFromNavigation(settings?.navigation)))throw missing();
 const rows=Array.isArray(settings?.partners)?settings.partners:[];
 const row=rows.map(asStudioObject).find(row=>row.id===studioId);
 const published=row&&publicPartner(row,true)?.studioProfile?.works;
 const matches=published?.flatMap((work,i)=>(work.id??'project-'+(i+1))===routeKey?[i]:[]);
 const work=row&&matches?.length===1&&readStudioWorks(asStudioObject(row.studioProfile).works)?.[matches[0]];
 if(!work||!work.id)throw missing();
 // Public aliases follow the stable persisted work ID. An unconverted archive entry has
 // no immutable identity: never key comments by its displayed position, title or photo.
 return {topic:studioId+':'+work.id,consent:publicationVersion(settings?.legal)};
}

export function discussionPage(page?:string){
 if(page!==undefined&&!/^(0|[1-9]\d?)$/.test(page))throw new BadRequestException('Некорректная страница');
 return Number(page??0);
}
export function discussionText(value:unknown,limit:number,optional=false){
 if(value==null&&optional)return '';
 if(typeof value!=='string')throw new BadRequestException('Введите текст');
 const text=value.trim();
 if((!optional&&!text)||text.length>limit||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text))throw new BadRequestException('Проверьте текст');
 return text;
}

export function moderationWork(settings:{partners:unknown;navigation:unknown;legal:unknown}|null,topic:string){
 const i=topic.lastIndexOf(':');if(i<1)return null;
 const studioId=topic.slice(0,i),wanted=topic.slice(i+1);
 if(!featureEnabled('usdPro',featureControlsFromNavigation(settings?.navigation)))return null;
 const rows=Array.isArray(settings?.partners)?settings.partners:[];
 const row=rows.map(asStudioObject).find(r=>r.id===studioId);if(!row)return null;
 const published=publicPartner(row,true)?.studioProfile?.works;
 const canonical=readStudioWorks(asStudioObject(row.studioProfile).works);
 const index=canonical?.findIndex(w=>w.id===wanted)??-1,work=published?.[index];
 if(index<0||!work)return null;
 const routeKey=work.id??'project-'+(index+1);
 if(published?.filter((item,i)=>(item.id??'project-'+(i+1))===routeKey).length!==1)return null;
 return {studio:typeof row.name==='string'?row.name:'Студия',title:work.title,
  href:'/usd-pro/'+encodeURIComponent(studioId)+'/works/'+encodeURIComponent(routeKey)};
}
