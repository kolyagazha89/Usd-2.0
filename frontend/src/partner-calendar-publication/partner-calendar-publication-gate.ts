import {isVenueLan} from '../venue-runtime';
import {partnerNationalStageUiAvailable} from '../partner-national-stages/partner-national-stage-gate';
import {partnerCalendarPublishUiEnabled,partnerCalendarZonePolicyUiEnabled} from './partner-calendar-publication-model';
export function countryZonePolicyUiAvailable(){return partnerCalendarZonePolicyUiEnabled(import.meta.env?.VITE_USD_PARTNER_CALENDAR_ZONE_POLICY,isVenueLan());}
export function calendarPublicationUiAvailable(){return partnerCalendarPublishUiEnabled(import.meta.env?.VITE_USD_PARTNER_CALENDAR_PUBLISH,isVenueLan())&&partnerNationalStageUiAvailable();}
