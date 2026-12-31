import {ForbiddenException,ServiceUnavailableException} from '@nestjs/common';
import {readReleaseInfo} from '../release-info';
export const COUNTRY_JUDGE_V2_GATE='USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE';
export const COUNTRY_JUDGE_V2_GATE_VALUE='country-judge-assignments-v2';
export const COUNTRY_JUDGE_V2_RELEASE_SHA='USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE_SHA';
export function countryJudgeV2ModeSelected(){return process.env[COUNTRY_JUDGE_V2_GATE]===COUNTRY_JUDGE_V2_GATE_VALUE;}
export function enabledCountryJudgeV2Revision(){
 const r=readReleaseInfo().revision;
 return process.env.USD_VENUE_LAN_MODE!=='true'&&countryJudgeV2ModeSelected()&&/^[a-f0-9]{40}$/.test(r)&&process.env[COUNTRY_JUDGE_V2_RELEASE_SHA]===r?r:null;
}
export function requireCountryJudgeV2Release(){
 if(process.env.USD_VENUE_LAN_MODE==='true')throw new ForbiddenException('Региональные назначения судей недоступны');
 const r=enabledCountryJudgeV2Revision();
 if(!r)throw new ServiceUnavailableException({code:'COUNTRY_JUDGE_ASSIGNMENT_V2_DISABLED',message:'Новые назначения судей отключены'});
 return r;
}
