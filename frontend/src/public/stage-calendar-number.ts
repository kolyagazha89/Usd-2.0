export const stageKindLabels={OPENING:'Открытие',REGULAR:'Обычный',FINAL:'Финал',WINTER_CUP:'Зимний кубок'} as const;
export type StageKind=keyof typeof stageKindLabels;

export function stageCalendarCaption(stage:{stageKind?:string;calendarNumber?:number|null;stageNumber?:number}) {
 const kind=stage.stageKind;
 if(kind==='WINTER_CUP') return stageKindLabels.WINTER_CUP;
 const number=stage.calendarNumber===undefined?stage.stageNumber:stage.calendarNumber;
 const label=number?'Этап №'+number:'Этап';
 if(kind==='FINAL'||kind==='OPENING')return label+' · '+stageKindLabels[kind];
 return label;
}
