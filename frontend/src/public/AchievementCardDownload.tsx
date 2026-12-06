import {useState} from 'react';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import type {Point} from './athlete-model';
export default function AchievementCardDownload({name,point}:{name:string;point:Point}){
 const [error,E]=useState('');
 const save=()=>{try{E('');const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1080;const ctx=canvas.getContext('2d');if(!ctx)throw Error('canvas');
  ctx.fillStyle='#10141d';ctx.fillRect(0,0,1080,1080);ctx.fillStyle='#c52d48';ctx.fillRect(0,0,1080,24);
  ctx.textAlign='left';ctx.fillStyle='#ffffff';ctx.font='bold 76px sans-serif';ctx.fillText('USD',64,130);ctx.font='30px sans-serif';ctx.fillStyle='#aab4c2';ctx.fillText('ULTIMATE SOUND DESTRUCTION',64,188,950);
  ctx.fillStyle='#fff';ctx.font='bold 48px sans-serif';ctx.fillText(name,64,320,950);
  ctx.fillStyle='#e64e69';ctx.font='bold 142px sans-serif';ctx.fillText(publicResultValue(point.value),64,565,950);
  ctx.font='44px sans-serif';ctx.fillStyle='#fff';ctx.fillText(publicResultUnit(point.unit,{name:point.className,direction:{name:point.direction}}),64,640,950);
  ctx.font='bold 40px sans-serif';ctx.fillText(point.direction+' · '+point.className,64,755,950);
  ctx.font='32px sans-serif';ctx.fillStyle='#b9c3cf';ctx.fillText(point.stage,64,825,950);ctx.fillText(point.date.slice(0,10),64,875,950);ctx.fillText('Опубликованное личное измерение · USD',64,1000,950);
  canvas.toBlob(blob=>{if(!blob){E('Не удалось создать изображение');return}const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='USD-achievement.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000)},'image/png');
 }catch{E('Не удалось создать карточку достижения')}};
 return <><button type="button" className="u-btn u-quiet" onClick={save}>Скачать карточку результата</button>{error&&<p role="alert">{error}</p>}</>;
}
