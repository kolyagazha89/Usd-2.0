import {jest} from "@jest/globals";
import {BadRequestException} from '@nestjs/common';
import {PATH_METADATA,METHOD_METADATA,HTTP_CODE_METADATA} from '@nestjs/common/constants';
import {RequestMethod} from '@nestjs/common';
import {Test} from '@nestjs/testing';
import {ROLES_KEY} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {MarketCommercialModule} from './market-commercial.module';
import {MarketCommercialFulfillmentService} from './market-commercial-fulfillment.service';
import {MarketPartialIssuePlanController} from './market-partial-issue-plan.controller';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
const order='102ac071-774a-44bb-8e88-40d51197a912',line='2762bc17-13db-4c70-8d55-807b9f1f1009';
const input={warehouseId:'warehouse',stageId:null,proof:'x'.repeat(43),lines:[{lineId:line,quantity:1}]};
const req={user:{sub:'fixture-admin',role:'ADMIN'}} as AuthenticatedRequest;

test('registered private admin planner has only a POST diagnostic and no provider injection',async()=>{
 const module=await Test.createTestingModule({imports:[MarketCommercialModule]}).overrideProvider(PrismaService).useValue({}).compile();
 try{
  const controller=module.get(MarketPartialIssuePlanController);
  expect(controller).toBeInstanceOf(MarketPartialIssuePlanController);
  expect(Reflect.getMetadata(ROLES_KEY,MarketPartialIssuePlanController)).toEqual(['ADMIN']);
  expect(Reflect.getMetadata(PATH_METADATA,MarketPartialIssuePlanController)).toEqual('market/admin/commercial/orders/:orderRef/partial-issue-plan');
  expect(Reflect.getMetadata(METHOD_METADATA,controller.plan)).toEqual(RequestMethod.POST);
  expect(Reflect.getMetadata(HTTP_CODE_METADATA,controller.plan)).toEqual(200);
  expect(Object.getOwnPropertyNames(MarketPartialIssuePlanController.prototype)).toEqual(['constructor','plan']);
 }finally{await module.close();}
});
test('controller cannot accept physical confirmation, monetary/fiscal evidence, idempotency dispatch key or arbitrary fields',async()=>{
 const planPartialIssue=jest.fn();const controller=new MarketPartialIssuePlanController({planPartialIssue} as unknown as MarketCommercialFulfillmentService);
 for(const field of ['requestKey','physicalHandoverConfirmed','amountMinor','providerReceiptId','paymentId','canIssue','vatCode'])
  expect(()=>controller.plan(req,order,{...input,[field]:'provided'})).toThrow(BadRequestException);
 expect(()=>controller.plan(req,order,{...input,lines:[{...input.lines[0],amountMinor:1}]})).toThrow(BadRequestException);
 expect(planPartialIssue).not.toHaveBeenCalled();
 await controller.plan(req,order,input);
 expect(planPartialIssue).toHaveBeenCalledWith(req.user,order,{warehouseId:'warehouse',stageId:null},
  {proof:input.proof,sportsToken:undefined,lines:input.lines});
});
