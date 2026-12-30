import {canPlanRegionalStaffActor} from '../admin/regional-staff-draft-model';
import {uiEnabled} from './intake-model';
export function intakeUiAllowed(user:unknown,venue:boolean){return uiEnabled(import.meta.env?.VITE_USD_NATIONAL_INTAKE_PREVIEW,venue)&&canPlanRegionalStaffActor(user,venue)&&!(user as {customRoleId?:unknown}).customRoleId}
