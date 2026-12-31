import {isVenueLan} from '../venue-runtime';
import {regionalCalendarUiAvailable} from '../regional-calendar/regional-calendar-gate';
import {partnerStageUiEnabled} from './partner-national-stage-model';
/** The build switch only exposes the separately authorized API. */
export function partnerNationalStageUiAvailable(){
 return partnerStageUiEnabled(import.meta.env?.VITE_USD_PARTNER_NATIONAL_STAGE_ADMIN,isVenueLan())&&regionalCalendarUiAvailable();
}
