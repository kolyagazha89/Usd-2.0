import {jest} from '@jest/globals';
import {ConflictException,ForbiddenException,NotFoundException} from '@nestjs/common';
import type {PrismaService} from '../prisma/prisma.service';
import {issuePinDigest} from './market-issue-policy';
import {MarketIssueService} from './market-issue.service';

const id='149a95c0-1462-4cba-961b-12b280bd17da',pin='0123456789',salt='synthetic-code';
const clerk={sub:'admin',role:'ADMIN'} as const,buyer={sub:'buyer',role:'PARTICIPANT'} as const;
const env=['USD_MARKET_PILOT_ENABLED','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_SYNTHETIC_CANDIDATE','USD_VENUE_LAN_MODE'];
const saved=Object.fromEntries(env.map(key=>[key,process.env[key]]));
beforeEach(()=>{for(const key of env)process.env[key]=key==='USD_VENUE_LAN_MODE'?'false':'true';});
afterEach(()=>{for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});

function scenario(overrides:Partial<{attempts:number;expiresAt:Date;issuedAt:Date|null;consumedAt:Date|null}>={}){
 const proof={pinDigest:issuePinDigest(id,salt,pin),salt,attempts:0,expiresAt:new Date(Date.now()+45000),issuedAt:null,consumedAt:null,...overrides};
 const order={id,state:'TEST_PAID',warehouseId:'point',checkout:{warehouseId:'point',method:'PICKUP',eventId:null,locationLabel:'Тестовая точка'},
  sandboxIssue:proof,lines:[{id:'one',issuedQuantity:0,inventoryId:'z',title:'Товар A',variant:'S',quantity:1,inventory:{skuId:'a'}},
   {id:'two',issuedQuantity:0,inventoryId:'a',title:'Товар B',variant:'L',quantity:2,inventory:{skuId:'b'}}]};
 const tx={
  $queryRaw:jest.fn<(arg:Record<string,Record<string,unknown>>)=>Promise<unknown>>().mockResolvedValue([{id}]),
  marketOrder:{findFirst:jest.fn<(arg:Record<string,Record<string,unknown>>)=>Promise<unknown>>().mockResolvedValue(order)},
  marketSandboxIssue:{update:jest.fn<(arg:Record<string,Record<string,unknown>>)=>Promise<unknown>>().mockResolvedValue({}),upsert:jest.fn<(arg:Record<string,Record<string,unknown>>)=>Promise<unknown>>().mockResolvedValue({})},
  marketInventory:{updateMany:jest.fn<(arg:Record<string,Record<string,unknown>>)=>Promise<unknown>>().mockResolvedValue({count:1}),findUniqueOrThrow:jest.fn<(arg:Record<string,Record<string,unknown>>)=>Promise<unknown>>().mockResolvedValue({onHand:8,reserved:0})},
  marketOrderLine:{update:jest.fn<(arg:Record<string,Record<string,unknown>>)=>Promise<unknown>>().mockResolvedValue({})},
  marketStockMovement:{create:jest.fn<(arg:Record<string,Record<string,unknown>>)=>Promise<unknown>>().mockResolvedValue({})},
 };
 const committed=jest.fn(),rolledBack=jest.fn();
 const db={...tx,$transaction:async(fn:(arg:typeof tx)=>Promise<unknown>)=>{
  try{const response=await fn(tx);committed();return response}catch(e){rolledBack();throw e}
 }};
 return {service:new MarketIssueService(db as unknown as PrismaService),order,tx,committed,rolledBack};
}
test('wrong PIN commits an attempt; no stock is touched and exhausted codes cannot be refreshed early',async()=>{
 const {service,committed,tx}=scenario({attempts:4});
 await expect(service.redeem(clerk,id,{pin:'9999999999',confirmed:true})).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketSandboxIssue.update).toHaveBeenCalledWith({where:{orderId:id},data:{attempts:{increment:1}}});
 expect(committed).toHaveBeenCalledTimes(1);
 expect(tx.marketInventory.updateMany).not.toHaveBeenCalled();
 const exhausted=scenario({attempts:5});
 await expect(exhausted.service.issueCode(buyer,id)).rejects.toBeInstanceOf(ConflictException);
 expect(exhausted.tx.marketSandboxIssue.upsert).not.toHaveBeenCalled();
});
test('successful redemption matches reserve lock order, records both movements and consumes the secret',async()=>{
 const {service,tx}=scenario();
 await expect(service.redeem(clerk,id,{pin,confirmed:true})).resolves.toMatchObject({simulation:true,issuedAt:expect.any(Date)});
 expect(tx.marketInventory.updateMany.mock.calls.map(([arg])=>arg.where.id)).toEqual(['z','a']);
 expect(tx.marketStockMovement.create.mock.calls.map(([arg])=>[arg.data.kind,arg.data.onHandDelta,arg.data.reservedDelta])).toEqual([['ISSUE',-1,-1],['ISSUE',-2,-2]]);
 expect(tx.marketSandboxIssue.update).toHaveBeenCalledWith({where:{orderId:id},data:{issuedAt:expect.any(Date),consumedAt:expect.any(Date),issuedById:'admin',pinDigest:'',salt:''}});
});
test('stock inconsistency aborts the transaction and leaves the code usable; consumed codes cannot charge again',async()=>{
 const {service,tx,rolledBack}=scenario();
 tx.marketInventory.updateMany.mockResolvedValueOnce({count:1}).mockResolvedValueOnce({count:0});
 await expect(service.redeem(clerk,id,{pin,confirmed:true})).rejects.toBeInstanceOf(ConflictException);
 expect(rolledBack).toHaveBeenCalledTimes(1);
 expect(tx.marketSandboxIssue.update).not.toHaveBeenCalled();
 const consumed=scenario({issuedAt:new Date()});
 await expect(consumed.service.redeem(clerk,id,{pin,confirmed:true})).rejects.toBeInstanceOf(ConflictException);
 expect(consumed.tx.marketInventory.updateMany).not.toHaveBeenCalled();
});
test('participant cannot redeem and all operations are disabled outside the isolated candidate',async()=>{
 const {service,tx}=scenario();
 await expect(service.redeem(buyer,id,{pin,confirmed:true})).rejects.toBeInstanceOf(ForbiddenException);
 process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='false';
 await expect(service.issueCode(buyer,id)).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.$queryRaw).not.toHaveBeenCalled();
});

test('partial checkout consumes the code but leaves the remainder reserved',async()=>{
 const {service,tx}=scenario();
 await expect(service.redeem(clerk,id,{pin,confirmed:true,items:[{lineId:'two',quantity:1}]}))
  .resolves.toEqual({issuedAt:null,partial:true,simulation:true});
 expect(tx.marketInventory.updateMany).toHaveBeenCalledTimes(1);
 expect(tx.marketOrderLine.update).toHaveBeenCalledWith({where:{id:'two'},data:{issuedQuantity:{increment:1}}});
 expect(tx.marketSandboxIssue.update).toHaveBeenCalledWith({where:{orderId:id},data:{
  issuedAt:null,consumedAt:expect.any(Date),issuedById:'admin',pinDigest:'',salt:'',
 }});
 const consumed=scenario({consumedAt:new Date()});
 await expect(consumed.service.redeem(clerk,id,{pin,confirmed:true})).rejects.toBeInstanceOf(ConflictException);
 expect(consumed.tx.marketInventory.updateMany).not.toHaveBeenCalled();
});
