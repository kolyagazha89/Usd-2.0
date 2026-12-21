import {studioWorkRoute} from './studio-model.ts';

export function studioPublicScreen(path:string){
 const [route,query]=path.split('?',2);
 const params=new URLSearchParams(query);
 const inStudios=route==='/usd-pro'||route==='/partners'&&params.get('view')==='studios'||Boolean(studioWorkRoute(route));
 if(!inStudios)return route==='/partners'?'partners':null;
 if(params.get('cabinet')==='1')return 'cabinet';
 if(params.get('apply')==='1')return 'application';
 if(studioWorkRoute(route))return 'work';
 return params.get('studio')?'studio':'directory';
}
