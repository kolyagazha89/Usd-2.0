import {isVenueLan} from '../venue-runtime';
import {intakeEnabled} from './model';
export const countryIntakeUiAvailable=()=>intakeEnabled(import.meta.env?.VITE_USD_COUNTRY_NATIONAL_INTAKE_RELEASE,isVenueLan());
