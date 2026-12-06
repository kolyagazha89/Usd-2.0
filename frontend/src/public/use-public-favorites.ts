import {useEffect,useState} from 'react';
const key=(kind:string)=>'usd:public-favorites:'+kind;
const read=(kind:string):string[]=>{try{const data=JSON.parse(localStorage.getItem(key(kind))??'[]');return Array.isArray(data)?data.filter(x=>typeof x==='string').slice(0,200):[]}catch{return[]}};
export function usePublicFavorites(kind:'athletes'|'teams'|'stages'){
 const [ids,S]=useState(()=>read(kind));
 useEffect(()=>{const sync=()=>S(read(kind));window.addEventListener('storage',sync);window.addEventListener('usd-favorites-changed',sync);return()=>{window.removeEventListener('storage',sync);window.removeEventListener('usd-favorites-changed',sync)}},[kind]);
 const toggle=(id:string)=>{const before=read(kind),next=before.includes(id)?before.filter(x=>x!==id):[...before,id].slice(-200);S(next);try{localStorage.setItem(key(kind),JSON.stringify(next));window.dispatchEvent(new Event('usd-favorites-changed'))}catch{}};
 return {ids,toggle};
}
