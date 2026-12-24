export type FeatureCardState='pending-on'|'pending-off'|'closed'|'paused'|'direct'|'public';
export function featureCardState(saved:boolean,draft:boolean,paused:boolean,inMenu:boolean):FeatureCardState{
 if(saved!==draft)return draft?'pending-on':'pending-off';
 if(!saved)return 'closed';
 if(paused)return 'paused';
 return inMenu?'public':'direct';
}
export const featureStateLabels:Record<FeatureCardState,string>={
 'pending-on':'Будет открыт после сохранения','pending-off':'Будет скрыт после сохранения',
 closed:'Посетители не видят раздел',paused:'Витрина на паузе',
 direct:'Доступен по ссылке, не в шапке',public:'Доступен посетителям',
};
