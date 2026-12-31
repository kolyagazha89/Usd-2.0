import {isVenueLan} from '../venue-runtime';
import {regionalCalendarUiAvailable} from '../regional-calendar/regional-calendar-gate';
import {partnerSeasonUiEnabled} from './partner-season-model';
export function partnerSeasonUiAvailable(){return partnerSeasonUiEnabled(import.meta.env?.VITE_USD_PARTNER_NATIONAL_SEASON_ADMIN,isVenueLan())&&regionalCalendarUiAvailable();}
