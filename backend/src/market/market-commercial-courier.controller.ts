import {
  BadRequestException, Body, Controller, Get, Header, HttpCode, Inject,
  Param, Post, Req, ServiceUnavailableException, StreamableFile,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Roles } from '../auth/roles.decorator';
import { commercialHistoryAllowed } from './market-commercial-config';
import { commercialOperatorId, commercialOperatorNotFound, parseOperatorCourierReturn, parseOperatorEmpty, type OperatorCourierReturnInput } from './market-commercial-operator-input';

type Actor = AuthenticatedRequest['user'];
type DocumentKind = 'waybill' | 'barcode';
type ShipmentSummary = {
  state:string;
  reviewCode:string|null;
  tracking:string|null;
  carrierState:string|null;
  carrierStatusAt:Date|null;
  carrierCheckedAt:Date|null;
  dispatchedAt:Date|null;
  confirmedRemoval:boolean;
  refusalRequested:boolean;
  clientReturnRequested:boolean;
  waybill:string;
  barcode:string;
};
type CourierActions = Record<'assemble'|'submit'|'reconcile'|'cancel'|'dispatch'|
  'requestWaybill'|'downloadWaybill'|'requestBarcode'|'downloadBarcode'|'returnIntake'|'returnRefusal'|
  'requestRefusal'|'requestFullCustomerReturn',boolean>;
type ReturnResult = {result:'RECORDED'|'NOT_OBSERVED'};
const noStore = 'private, no-store';

export const MARKET_COMMERCIAL_COURIER_OPERATOR = Symbol('MarketCommercialCourierOperator');
export const MARKET_COMMERCIAL_COURIER_RETURN = Symbol('MarketCommercialCourierReturn');
export type MarketCommercialCourierReturnPort = (actor:Actor,orderId:string,input:OperatorCourierReturnInput)=>Promise<unknown>;
export interface MarketCommercialCourierOperatorPort {
  operatorView(actor:Actor,orderId:string):Promise<{shipment:ShipmentSummary|null;actions:CourierActions}>;
  dispatchReadback(actor:Actor,orderId:string,requestKey:string):Promise<ReturnResult>;
  assemble(actor:Actor,orderId:string,input:unknown):Promise<ShipmentSummary|null>;
  submit(actor:Actor,orderId:string):Promise<ShipmentSummary|null>;
  reconcile(actor:Actor,orderId:string):Promise<ShipmentSummary|null>;
  cancel(actor:Actor,orderId:string):Promise<ShipmentSummary|null>;
  confirmDispatch(actor:Actor,orderId:string,input:unknown):Promise<ShipmentSummary|null>;
  requestRefusal(actor:Actor,orderId:string):Promise<ShipmentSummary|null>;
  requestFullCustomerReturn(actor:Actor,orderId:string):Promise<ShipmentSummary|null>;
  requestDocument(actor:Actor,orderId:string,kind:DocumentKind):Promise<ShipmentSummary|null>;
  document(actor:Actor,orderId:string,kind:DocumentKind):Promise<Buffer>;
}
function orderRef(raw:unknown) {
  if (!commercialHistoryAllowed()) throw commercialOperatorNotFound();
  return commercialOperatorId(raw);
}
function documentKind(raw:unknown):DocumentKind{
  if(raw!=='waybill'&&raw!=='barcode')throw new BadRequestException('Укажите накладную или этикетку.');
  return raw;
}

// Route layer cannot substitute an order/carrier UUID or address in provider
// commands. The commercial order ledger owns the carrier binding, writer
// gate, exact physical stock movement and permanent active ADMIN checks.
@Roles('ADMIN')
@Controller('market/admin/commercial/orders/:orderRef/delivery')
export class MarketCommercialCourierController {
  constructor(@Inject(MARKET_COMMERCIAL_COURIER_OPERATOR) private readonly courier:MarketCommercialCourierOperatorPort,
    @Inject(MARKET_COMMERCIAL_COURIER_RETURN) private readonly intake:MarketCommercialCourierReturnPort){}

  @Get() @Header('Cache-Control',noStore)
  view(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string){
    return this.courier.operatorView(req.user,orderRef(id));
  }
  @Get('requests/:requestKey') @Header('Cache-Control',noStore)
  readback(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Param('requestKey') key:string){
    return this.courier.dispatchReadback(req.user,orderRef(id),commercialOperatorId(key));
  }
  @Post('assemble') @HttpCode(200) @Header('Cache-Control',noStore)
  assemble(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){
    return this.courier.assemble(req.user,orderRef(id),input);
  }
  @Post('submit') @HttpCode(200) @Header('Cache-Control',noStore)
  submit(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){
    parseOperatorEmpty(input);return this.courier.submit(req.user,orderRef(id));
  }
  @Post('reconcile') @HttpCode(200) @Header('Cache-Control',noStore)
  reconcile(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){
    parseOperatorEmpty(input);return this.courier.reconcile(req.user,orderRef(id));
  }
  @Post('cancel') @HttpCode(200) @Header('Cache-Control',noStore)
  cancel(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){
    parseOperatorEmpty(input);return this.courier.cancel(req.user,orderRef(id));
  }
  @Post('dispatch') @HttpCode(200) @Header('Cache-Control',noStore)
  confirmDispatch(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){
    return this.courier.confirmDispatch(req.user,orderRef(id),input);
  }
  @Post('request-refusal') @HttpCode(200) @Header('Cache-Control',noStore)
  requestRefusal(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){
    parseOperatorEmpty(input);return this.courier.requestRefusal(req.user,orderRef(id));
  }
  @Post('request-customer-return') @HttpCode(200) @Header('Cache-Control',noStore)
  requestCustomerReturn(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){
    parseOperatorEmpty(input);return this.courier.requestFullCustomerReturn(req.user,orderRef(id));
  }
  @Post('return-intake') @HttpCode(200) @Header('Cache-Control',noStore)
  receiveReturn(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){
    return this.intake(req.user,orderRef(id),parseOperatorCourierReturn(input));
  }
  @Post('documents/:kind') @HttpCode(200) @Header('Cache-Control',noStore)
  requestDocument(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Param('kind') kind:unknown,@Body() input:unknown){
    parseOperatorEmpty(input);return this.courier.requestDocument(req.user,orderRef(id),documentKind(kind));
  }
  @Get('documents/:kind') @Header('Cache-Control',noStore) @Header('X-Content-Type-Options','nosniff')
  async download(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Param('kind') rawKind:unknown){
    const orderId=orderRef(id),kind=documentKind(rawKind);
    const bytes=await this.courier.document(req.user,orderId,kind);
    if(!Buffer.isBuffer(bytes)||bytes.length<6||bytes.subarray(0,5).toString('ascii')!=='%PDF-')
      throw new ServiceUnavailableException('Документ отправления пока недоступен.');
    return new StreamableFile(bytes,{type:'application/pdf',disposition:`attachment; filename="usd-cdek-${kind}.pdf"`,length:bytes.length});
  }
}
