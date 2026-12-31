import {CalendarDays,ChevronRight} from 'lucide-react';
import type {User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {canProbeRegionalCalendar} from '../regional-calendar/regional-calendar-model';
import {judgeAssignmentUiAvailable} from './country-judge-ui-gate';
import {readJudgeAssignments} from './country-judge-ui-api';
import {judgeAssignmentsPath} from './country-judge-ui-model';
import {useCountryJudgeRead} from './use-country-judge-read';

export default function JudgeAssignmentsEntry({user,go}:{user:User;go:(path:string)=>void}){
 const result=useCountryJudgeRead(judgeAssignmentUiAvailable()&&canProbeRegionalCalendar(user),user.id,readJudgeAssignments);
 if(!result.data?.length)return null;
 const count=new Set(result.data.map(row=>row.countryCode)).size;
 return <section className="participant-section regional-calendar-entry" aria-label="Назначения судьи"><div><span className="eyebrow"><CalendarDays size={16} aria-hidden/> СУДЕЙСКИЙ ДОСТУП</span><h2>Календарь судьи</h2><p>Назначенных стран: {count} · полномочий: {result.data.length} · только просмотр.</p></div><InternalLink href={judgeAssignmentsPath} go={go} className="primary-button">Открыть календарь судьи <ChevronRight size={16} aria-hidden/></InternalLink></section>;
}
