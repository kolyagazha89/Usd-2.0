import {isVenueLan} from '../venue-runtime';
import {regionalCalendarUiEnabled} from './regional-calendar-model';
/** Build gate controls new activation UI and recipient workspace ONLY.
 * Existing central receipts and terminal revocation remain reachable. */
export function regionalCalendarUiAvailable(){
 return regionalCalendarUiEnabled(import.meta.env?.VITE_USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE,isVenueLan());
}
