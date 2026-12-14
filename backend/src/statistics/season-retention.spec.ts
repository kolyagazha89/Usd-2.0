import {measuredSeasonAthletes,summarizeSeasonRetention} from './season-retention';

const stage=(id:string,status:string)=>({id,status});
const choice=(verificationStatus:string,isHistorical=false)=>({results:[{verificationStatus,isHistorical}]});
const row=(participantId:string,stageId:string,classes:ReturnType<typeof choice>[],status='ACTIVE')=>({participantId,stageId,classes,status});

describe('retention by archived results',()=>{
 it('uses in-scope completed results and stable people, not registration numbers or profile age',()=>{
  const result=measuredSeasonAthletes([stage('selected','COMPLETED'),stage('live','PUBLISHED')],[
   row('prior','selected',[choice('NOT_REQUIRED'),choice('VERIFIED',true)]),
   row('prior','selected',[choice('VERIFIED')]),
   row('new','selected',[choice('NOT_REQUIRED')]),
   row('registration-only','selected',[]),
   row('stale-import','selected',[choice('NOT_REQUIRED',true)]),
   row('needs-review','selected',[choice('PENDING')]),
   row('live-result','live',[choice('NOT_REQUIRED')]),
   row('other-stage','omitted',[choice('NOT_REQUIRED')]),
   row('cancelled','selected',[choice('NOT_REQUIRED')],'CANCELLED'),
  ]);
  expect(result).toEqual(['prior','new']);
 });
 it('does not equate missing earlier results with all new arrivals',()=>{
  expect(summarizeSeasonRetention(3,{priorStageCount:4,priorStagesWithResults:0,returningAthletes:0})).toEqual({
   measuredAthletes:3,withPriorResult:null,withoutPriorResult:null,priorStageCount:4,priorStagesWithResults:0,
  });
 });
 it('keeps archive coverage separate from its observed repeat participants',()=>{
  expect(summarizeSeasonRetention(3,{priorStageCount:6,priorStagesWithResults:2,returningAthletes:1})).toEqual({
   measuredAthletes:3,withPriorResult:1,withoutPriorResult:2,priorStageCount:6,priorStagesWithResults:2,
  });
  expect(summarizeSeasonRetention(0,{priorStageCount:2,priorStagesWithResults:1,returningAthletes:0}).withoutPriorResult).toBeNull();
 });
});
