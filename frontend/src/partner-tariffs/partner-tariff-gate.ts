import {isVenueLan} from '../venue-runtime';
import {regionalCalendarUiAvailable} from '../regional-calendar/regional-calendar-gate';
import {partnerTariffUiEnabled} from './partner-tariff-model';
export function partnerTariffUiAvailable(){return partnerTariffUiEnabled(import.meta.env?.VITE_USD_PARTNER_COUNTRY_TARIFF_ADMIN_RELEASE,isVenueLan())&&regionalCalendarUiAvailable();}
