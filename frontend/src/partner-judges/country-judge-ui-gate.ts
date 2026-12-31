import {isVenueLan} from '../venue-runtime';
import {countryJudgeUiEnabled} from './country-judge-ui-model';
import {partnerNationalStageUiAvailable} from '../partner-national-stages/partner-national-stage-gate';
export const judgeAssignmentUiAvailable=()=>countryJudgeUiEnabled(import.meta.env?.VITE_USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE,isVenueLan());
export const partnerJudgeRosterUiAvailable=()=>judgeAssignmentUiAvailable()&&partnerNationalStageUiAvailable();
