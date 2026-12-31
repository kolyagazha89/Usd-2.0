import {isVenueLan} from '../venue-runtime';
export const countryJudgeOperationsEnabled=(gate:unknown,venue:boolean)=>gate==='country-judge-operations-v2'&&!venue;
export const countryJudgeOperationsUiAvailable=()=>countryJudgeOperationsEnabled(import.meta.env?.VITE_USD_COUNTRY_JUDGE_OPERATIONS_RELEASE,isVenueLan());
