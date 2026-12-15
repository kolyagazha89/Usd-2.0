export type StudioProfile={city:string;verifiedOn:string;services:string[];contactUrl:string;portfolioUrl?:string|null};
export const studioPath='/partners?view=studios';
export const studioCardPath=(id:string)=>studioPath+'&studio='+encodeURIComponent(id);
export function studioBrowsePath(city:string,search:string){
 const params=new URLSearchParams({view:'studios'});
 if(city.trim())params.set('city',city.trim());
 if(search.trim())params.set('q',search.trim());
 return '/partners?'+params.toString();
}
export function studioContact(value?:string|null){
 if(!value)return '';
 try{const parsed=new URL(value);return parsed.protocol==='https:'&&!parsed.username&&!parsed.password?parsed.href:''}
 catch{return ''}
}

export function freshStudioProfile():StudioProfile{return {city:'',verifiedOn:'',services:[],contactUrl:'',portfolioUrl:''}}
export function studioFilter<T extends {name?:string;studioProfile?:StudioProfile}>(rows:readonly T[],city:string,search:string){
 const key=search.trim().toLocaleLowerCase('ru').replaceAll('ё','е');
 return rows.filter(row=>row.studioProfile&&(!city||row.studioProfile.city===city)&&
  (!key||[row.name,...row.studioProfile.services].some(value=>value?.toLocaleLowerCase('ru').replaceAll('ё','е').includes(key))));
}
