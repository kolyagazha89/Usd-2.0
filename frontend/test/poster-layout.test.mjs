import test from 'node:test';
import assert from 'node:assert/strict';
import {drawPoster,fitPosterLines} from '../src/public/poster-layout.ts';
test('long Cyrillic names keep all letters in the safe width',()=>{
 const text='Синтетический-Длиннофамильский Участник';
 const layout=fitPosterLines(text,910,96,23,2,(s,size)=>s.length*size*.6);
 assert.equal(layout.lines.join(' ').replaceAll(' ',''),text.replaceAll(' ',''));
 assert.ok(layout.lines.every(line=>line.length*layout.size*.6<=910));
});

test('fails explicitly instead of silently cutting a long title or an important number',()=>{
 assert.throws(()=>fitPosterLines('А'.repeat(160),900,56,22,1,(s,size)=>s.length*size*.6),/poster-overflow/);
});
test('a word that fits a new line must not be split to fill the previous one',()=>{
 const {lines}=fitPosterLines('Чемпион 2026',100,10,9,2,s=>s.length*10);
 assert.deepEqual(lines,['Чемпион','2026']);
});

for(const height of [1080,1920])test('poster text is inside the safe area, including QR label and a two-line athlete name: '+height,()=>{
 const rows=[];
 const ctx={
  canvas:{height},fillRect(){},drawImage(){},font:'',
  measureText(s){return {width:Number(this.font.match(/(\d+)px/)[1])*s.length*.55}},
  fillText(s,x,y){rows.push([s,x,y,this.measureText(s).width])}
 };
 const name='Синтетический-Длиннофамильский Участник';
 drawPoster(ctx,name,{id:'result',title:'Победа на этапе',measure:'158,12 дБ',
  detail:['SPL · Limited 2.0','Этап в Тюмени · 2026','1-е место']},{},{},null,'');
 assert.ok(rows.some(([s])=>s==='158,12 дБ'));
 assert.ok(rows.some(([s])=>s==='1-е место'));
 assert.ok(rows.some(([s])=>s==='Открыть профиль USD'));
 assert.ok(rows.every(([s])=>!s.includes('usd-russia.ru')&&!s.includes('/participants/')),'the actual URL lives in the QR only');
 assert.ok(rows.every(([,x,y,width])=>x>=72&&x+width<=1008&&y>=(height===1920?170:40)&&y<=height-(height===1920?205:32)));
});
