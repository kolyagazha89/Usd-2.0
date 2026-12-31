import {isVenueLan} from '../venue-runtime';
import {partnerNationalStageUiAvailable} from '../partner-national-stages/partner-national-stage-gate';
import {partnerCalendarWithdrawUiEnabled} from './partner-calendar-withdrawal-model';
export function calendarWithdrawalUiAvailable(){return partnerCalendarWithdrawUiEnabled(import.meta.env?.VITE_USD_PARTNER_CALENDAR_WITHDRAW,isVenueLan())&&partnerNationalStageUiAvailable();}
