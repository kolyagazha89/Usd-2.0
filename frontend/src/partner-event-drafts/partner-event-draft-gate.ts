import {isVenueLan} from '../venue-runtime';
import {regionalCalendarUiAvailable} from '../regional-calendar/regional-calendar-gate';
import {partnerEventDraftUiEnabled} from './partner-event-draft-model';
/** The independent proposal build switch is not a calendar permission or a
 * backend grant. Read existing admin receipts/revoke even when this is off. */
export function partnerEventDraftUiAvailable(){return partnerEventDraftUiEnabled(import.meta.env?.VITE_USD_PARTNER_EVENT_DRAFT_RELEASE,isVenueLan())&&regionalCalendarUiAvailable();}
