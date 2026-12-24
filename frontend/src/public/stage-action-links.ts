import {stageRegistrationPath} from './premium-model.ts';
type Input={stageId:string;phase:'upcoming'|'live'|'waiting'|'completed'|'published';canRegister:boolean;stream:string|null;published:boolean};
type Action={to:string;label:string;external:boolean};
// Keep every available destination. The first is the current stage's main action.
export function stageActionLinks({stageId,phase,canRegister,stream,published}:Input):Action[]{
 const registration=canRegister&&phase!=='completed'?{to:stageRegistrationPath(stageId),label:'Зарегистрироваться на этап',external:false}:null;
 const results=published?{to:'/results?stageId='+encodeURIComponent(stageId),label:'Результаты этапа',external:false}:null;
 const broadcast=phase==='live'&&stream?{to:stream,label:'Смотреть трансляцию',external:true}:null;
 const order=phase==='live'||phase==='published'?[broadcast,results,registration]:[registration,results];
 return order.filter((action):action is Action=>action!==null);
}
