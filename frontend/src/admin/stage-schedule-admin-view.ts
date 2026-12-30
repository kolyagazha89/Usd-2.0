import {stageScheduleView,scheduleUtcOffsetLabel,type StageScheduleFields} from '../public/stage-schedule-view.ts';

// Admin readback must never use browser-local timezone or infer one from a city.
export function stageScheduleAdminView(stage:StageScheduleFields){
 const value=stageScheduleView(stage);
 if(value.kind==='absent')return {title:'Расписание не подтверждено',date:null,time:null,zone:null,instant:null,description:'Сервер не вернул расписание. Обновите контекст этапа.'};
 const date=value.calendarDate?.split('-').reverse().join('.')??null;
 if(value.kind==='unavailable')return {title:'Местное время не подтверждено',date,time:null,zone:null,instant:null,description:'Не подставляем московское или системное время при отсутствии корректного часового пояса.'};
 const offset=scheduleUtcOffsetLabel(value.calendarDate,value.localTime,value.timestamp);
 if(!offset)return {title:'Местное время не подтверждено',date,time:null,zone:null,instant:null,description:'Не удалось подтвердить смещение времени этапа.'};
 return {title:value.kind==='legacy'?'Время по действующему формату МСК':'Местное время этапа',date,time:`${value.localTime} · ${offset}`,zone:value.timeZone,instant:value.startsAt,description:value.kind==='legacy'?'Часовой пояс проведения отдельно не задан.':'Часовой пояс и время подтверждены сервером.'};
}
