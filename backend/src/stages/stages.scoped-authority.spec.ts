import {jest} from '@jest/globals';
import {StagesController} from './stages.controller';
import {StagesService} from './stages.service';

const id='stage-ru',actorId='scoped-judge';
const actor:any={user:{sub:actorId,role:'PARTICIPANT',sportAuthorityMode:'SCOPED'}};
const row={id,seasonId:'season',season:{id:'season',seriesCode:'RU'},status:'DRAFT'};
function setup(){
 const tx:any={
  stage:{findUnique:jest.fn().mockResolvedValue(row),findFirst:jest.fn().mockResolvedValue(row)},
  user:{findUnique:jest.fn().mockResolvedValue({
    id:actorId,role:'PARTICIPANT',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:new Date(),
    stageRoleGrants:[{userId:actorId,stageId:id,roleId:'judge',role:{id:'judge',permissions:{stages:['view']}},stage:{id,season:{seriesCode:'RU'}}}],
  })},
 };
 const db:any={...tx,$transaction:jest.fn().mockImplementation(async(fn:any)=>fn(tx))};
 const svc=new StagesService(db,{} as never);
 return {tx,db,svc,controller:new StagesController(svc,{} as never,{} as never,{} as never,{} as never)};
}
describe('first scoped stage detail boundary',()=>{
 it('permits a scoped judge only after exact grant and fresh object proof on one snapshot',async()=>{
   const {tx,db,controller}=setup();
   await expect(controller.findOne(id,actor,{})).resolves.toMatchObject({id});
   expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function),{isolationLevel:'RepeatableRead'});
   expect(tx.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({where:{id:actorId}}));
   expect(tx.stage.findFirst).toHaveBeenCalledTimes(1);
 });
 it('denies revoked and adjacent stage permissions before loading private stage details',async()=>{
   const {tx,controller}=setup();
   tx.user.findUnique.mockResolvedValue({id:actorId,role:'PARTICIPANT',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:new Date(),stageRoleGrants:[]});
   await expect(controller.findOne(id,actor,{})).rejects.toMatchObject({status:403});
   expect(tx.stage.findFirst).not.toHaveBeenCalled();
 });
 it('keeps new scoped staff reads disabled on signed v1 offline deployments',async()=>{
   const old=process.env.USD_VENUE_LAN_MODE;
   process.env.USD_VENUE_LAN_MODE='true';
   try{
    const {db,controller}=setup();
    await expect(controller.findOne(id,actor,{})).rejects.toMatchObject({status:404});
    expect(db.$transaction).not.toHaveBeenCalled();
   }finally{if(old===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=old}
 });
 it('rejects ordinary participants from the administrative route and duplicate scope',async()=>{
   const {tx,controller}=setup();
   await expect(controller.findOne(id,{user:{sub:'ordinary',role:'PARTICIPANT',sportAuthorityMode:'LEGACY_RU'}} as any,{})).rejects.toMatchObject({status:403});
   await expect(controller.findOne(id,actor,{scope:['RU','RU']})).rejects.toMatchObject({status:400});
   expect(tx.stage.findFirst).not.toHaveBeenCalled();
 });
});
