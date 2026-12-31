import {isVenueLan} from '../venue-runtime';
import {setupEnabled} from './model';
export const stageSetupUiAvailable=()=>setupEnabled(import.meta.env?.VITE_USD_COUNTRY_STAGE_REGISTRATION,isVenueLan());
