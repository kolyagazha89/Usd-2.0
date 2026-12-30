import {canPlanRegionalStaffActor} from '../admin/regional-staff-draft-model';
import {uiEnabled} from './review-model';
export function reviewUiAllowed(user:unknown,venue:boolean){return uiEnabled(import.meta.env?.VITE_USD_PARTNER_PROPOSAL_REVIEW_RELEASE,venue)&&canPlanRegionalStaffActor(user,venue)&&!(user as {customRoleId?:unknown}).customRoleId}
