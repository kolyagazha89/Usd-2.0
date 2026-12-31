import {ChevronRight,UsersRound} from 'lucide-react';
import type {User} from '../api';
import InternalLink from '../navigation/InternalLink';
import {canProbeRegionalCalendar} from '../regional-calendar/regional-calendar-model';
import {partnerJudgeRosterUiAvailable} from './country-judge-ui-gate';
import {readPartnerJudgeRosterEntry} from './country-judge-ui-api';
import {partnerJudgesPath,partnerJudgeScopeMatches} from './country-judge-ui-model';
import {useCountryJudgeRead} from './use-country-judge-read';

export default function PartnerJudgesEntry({user,scope,go}:{user:User;scope:{countryCode:string;seriesCode:string};go:(path:string)=>void}){
 const enabled=partnerJudgeRosterUiAvailable()&&canProbeRegionalCalendar(user);
 const result=useCountryJudgeRead(enabled,user.id+':'+scope.countryCode+':'+scope.seriesCode,readPartnerJudgeRosterEntry);
 if(!result.data||!partnerJudgeScopeMatches(result.data,scope))return null;
 return <section className="participant-section regional-calendar-entry" aria-label="Судьи своей страны"><div><span className="eyebrow"><UsersRound size={16} aria-hidden/> АДМИНИСТРИРОВАНИЕ СТРАНЫ</span><h2>Судейская команда</h2><p>Назначайте судей на свою страну или конкретный этап.</p></div><InternalLink href={partnerJudgesPath} go={go} className="primary-button">Открыть команду судей <ChevronRight size={16} aria-hidden/></InternalLink></section>;
}
