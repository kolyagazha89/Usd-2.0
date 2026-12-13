export type StudioProfile={city:string;verifiedOn:string;services:string[];contactUrl:string;portfolioUrl?:string|null};
export const studioPath='/partners?view=studios';
export function freshStudioProfile():StudioProfile{return {city:'',verifiedOn:'',services:[],contactUrl:'',portfolioUrl:''}}
export function studioFilter<T extends {name?:string;studioProfile?:StudioProfile}>(rows:readonly T[],city:string,search:string){
 const key=search.trim().toLocaleLowerCase('ru').replaceAll('ё','е');
 return rows.filter(row=>row.studioProfile&&(!city||row.studioProfile.city===city)&&
  (!key||[row.name,...row.studioProfile.services].some(value=>value?.toLocaleLowerCase('ru').replaceAll('ё','е').includes(key))));
}
