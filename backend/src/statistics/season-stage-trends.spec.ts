import {summarizeStageTrends} from './season-stage-trends';

const stage=(n:number,status='COMPLETED')=>({id:'s'+n,name:'Этап '+n,stageNumber:n,status});
const entry=(n:number,person:string,status='ACTIVE',hasResult=true)=>({
 stageId:'s'+n,participantId:person,status,classes:[{results:hasResult?[{}]:[]},{results:hasResult?[{}]:[]}],
});
describe('season report stage trends',()=>{
 it('counts athletes once per completed stage and tracks 1, 2 and 3+ appearances',()=>{
  const data=summarizeStageTrends([stage(3),stage(1),stage(2),stage(4,'PUBLISHED')],[
   entry(1,'a'),entry(1,'a'),entry(2,'a'),entry(3,'a'),entry(1,'b'),entry(2,'b'),entry(3,'c'),entry(1,'cancelled','CANCELLED'),
   entry(2,'only registered','ACTIVE',false),entry(4,'not completed'),entry(9,'not selected'),
  ]);
  expect(data.frequency).toEqual({one:1,two:1,threePlus:1});
  expect(data.completedStages).toBe(3);
  expect(data.stagesWithResults).toBe(3);
  expect(data.appearances).toBe(6);
  expect(data.averagePerStage).toBe(2);
  expect(data.transitions.map(x=>[x.fromStageNumber,x.toStageNumber,x.returned,x.base,x.percent])).toEqual([[1,2,2,2,100],[2,3,1,2,50]]);
 });
 it('does not bridge a missing ordinal or interpret an archive without results as zero attendance',()=>{
  const data=summarizeStageTrends([stage(1),stage(3),stage(4),stage(5)],[
   entry(1,'a'),entry(3,'a'),entry(3,'b'),entry(5,'a'),
  ]);
  expect(data.averagePerStage).toBe(1.33);
  expect(data.completedStages).toBe(4);
  expect(data.stagesWithResults).toBe(3);
  expect(data.transitions.map(x=>[x.fromStageNumber,x.toStageNumber,x.percent])).toEqual([[3,4,null],[4,5,null]]);
  expect(data.stages.map(x=>[x.stageNumber,x.athletes])).toEqual([[1,1],[3,2],[4,null],[5,1]]);
  expect(summarizeStageTrends([stage(1)],[]).averagePerStage).toBeNull();
 });
 it('shows zero return only when both completed stages actually have results',()=>{
  expect(summarizeStageTrends([stage(1),stage(2)],[entry(1,'a'),entry(2,'b')]).transitions[0]).toMatchObject({returned:0,base:1,percent:0});
 });
});
