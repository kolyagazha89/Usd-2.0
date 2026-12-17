import {calendarNumbers} from './stage-calendar-number';
const stage=(id:string,day:number,time=12,stageNumber=99,extra:Record<string,unknown>={})=>({
 id,date:new Date(Date.UTC(2027,6,day,time)),seasonId:'ru-season',stageNumber,status:'PUBLISHED',stageKind:'REGULAR',...extra,
});
it('ranks dates within a season, preserves stable IDs and technical numbers and ignores unpublished stages',()=>{
 const rows=[
  stage('final',19,12,4,{status:'COMPLETED',stageKind:'FINAL'}),
  stage('opening',2,12,11,{stageKind:'OPENING'}),
  stage('draft',3,12,22,{status:'DRAFT'}),
  stage('winter',1,12,33,{stageKind:'WINTER_CUP'}),
  stage('cancelled',4,12,44,{status:'CANCELLED'}),
  stage('deleted',5,12,55,{isDeleted:true}),
  stage('kz-1',4,12,66,{seasonId:'kz-season'}),
  stage('kz-2',5,12,77,{seasonId:'kz-season'}),
  stage('round',7,12,85),
 ];
 const projected=calendarNumbers(rows);
 expect(projected.get('opening')).toBe(1);
 expect(projected.get('round')).toBe(2);
 expect(projected.get('final')).toBe(3);
 expect(projected.get('kz-1')).toBe(1);
 expect(projected.get('kz-2')).toBe(2);
 for(const id of ['winter','draft','cancelled','deleted']) expect(projected.has(id)).toBe(false);
 expect(calendarNumbers(rows.map(row=>row.id==='round'?{...row,status:'CANCELLED'}:row)).get('final')).toBe(2);
 expect(calendarNumbers([...rows,stage('late-added',1,12,100)]).get('final')).toBe(4);
 expect(calendarNumbers(rows.filter(row=>row.id!=='round')).get('final')).toBe(2);
 expect(rows[0]).toMatchObject({id:'final',stageNumber:4});
});
it('uses the technical tiebreaker only when dates coincide',()=>{
 expect([...calendarNumbers([stage('right',1,12,11),stage('left',1,12,2)])]).toEqual([['left',1],['right',2]]);
});
