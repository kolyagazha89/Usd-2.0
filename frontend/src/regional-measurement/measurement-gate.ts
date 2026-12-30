import {isVenueLan} from '../venue-runtime';
import {measurementUiEnabled} from './measurement-authority-model';
export const measurementGrantUiAvailable=()=>measurementUiEnabled(import.meta.env?.VITE_USD_REGIONAL_JUDGE_MEASUREMENT_RELEASE,isVenueLan());
