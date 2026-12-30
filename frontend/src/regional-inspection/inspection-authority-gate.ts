import {isVenueLan} from '../venue-runtime';
import {judgeInspectionUiEnabled} from './inspection-authority-model';
export const judgeInspectionGrantUiAvailable=()=>judgeInspectionUiEnabled(import.meta.env?.VITE_USD_REGIONAL_JUDGE_INSPECTION_CREATE_RELEASE,isVenueLan());
