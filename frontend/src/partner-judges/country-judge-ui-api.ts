import {apiGet} from '../api';
import {appendJudgeRosterPage,judgeAssignmentsRead,judgeCalendarPath,parseJudgeAssignments,parseJudgeCalendar,parsePartnerJudgeRoster,partnerJudgeAssignments,type JudgeAssignment} from './country-judge-ui-model';
/** No unbounded paging or mutation on an incomplete roster. Each subsequent
 * page re-proves authority, scope, release and stage list. */
export async function readPartnerJudgeRosterEntry(){
 const result=parsePartnerJudgeRoster(await apiGet<unknown>(partnerJudgeAssignments));
 if(!result)throw Error('Invalid roster');return result;
}
export async function readPartnerJudgeRoster(){
 let roster=await readPartnerJudgeRosterEntry();
 const seen=new Set<string>();
 while(roster.nextCursor){
  const cursor=roster.nextCursor;if(seen.has(cursor)||seen.size>=15)throw Error('Roster limit');
  seen.add(cursor);
  const next=parsePartnerJudgeRoster(await apiGet<unknown>(partnerJudgeAssignments+'?cursor='+encodeURIComponent(cursor)));
  if(!next)throw Error('Invalid roster page');
  const merged=appendJudgeRosterPage(roster,next);
  if(!merged)throw Error('Inconsistent roster');roster=merged;
 }
 return roster;
}
export async function readJudgeAssignments(){
 const result=parseJudgeAssignments(await apiGet<unknown>(judgeAssignmentsRead));
 if(!result)throw Error('Invalid assignments');
 return result;
}
export async function readSelectedJudgeCalendar(assignment:JudgeAssignment){
 let raw:unknown;try{raw=await apiGet<unknown>(judgeCalendarPath(assignment.assignmentId))}catch(error){if((error as {status?:number}|null)?.status===404)throw {status:403};throw error}
 const result=parseJudgeCalendar(raw,assignment);
 if(!result)throw Error('Invalid assigned calendar');
 return result;
}
