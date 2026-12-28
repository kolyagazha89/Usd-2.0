import {handoverEnabled,readHandover,registerHandover} from './cdek-test-handover';
import {CdekActionNotSent,actionEnabled,actionTransport,readActions,startAction,downloadWaybill,bindWaybill,reconcileRemoval} from './cdek-shipment-actions';
import {
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
  ServiceUnavailableException, StreamableFile,
} from '@nestjs/common';
import { Equals, IsInt, IsOptional, IsUUID, Matches, Min, Max } from 'class-validator';
import type { AuthenticatedRequest } from '../../auth/authenticated-request';
import { Roles } from '../../auth/roles.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import {
  createCdekSandboxShipment,
  dispatchFromEnv,
  readCdekSandboxShipment,
  reconcileCdekSandboxShipment,
} from './cdek-shipment';
import { PreviewError } from './order-preview';
import { DeliveryError } from './delivery-contract';

class CreateShipmentDto {
  @Equals(true) confirmed!: boolean;
  @IsInt() @Min(1) @Max(2147483647) version!: number;
}
class HandoverDto {
 @Equals(true) confirmed!:true;
 @IsInt() @Min(1) @Max(2147483647) version!:number;
 @IsUUID('4') requestKey!:string;
 @IsUUID() documentId!:string;
 @Matches(/^\d{5,24}$/) trackingNumber!:string;
}
class CarrierActionDto { @Equals(true) confirmed!: boolean; }
class BindWaybillDto { @IsUUID() candidate!: string; }
class ReconcileShipmentDto {
  // Compatibility assertion only; never used as a carrier lookup key.
  @IsOptional() @IsUUID() candidate?: string;
}
async function result<T>(fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof CdekActionNotSent)
      throw new ConflictException({code:'CDEK_ACTION_NOT_SENT',message:'Сверка отправления не пройдена. Запрос не отправлен.'});
    if (e instanceof PreviewError && e.reason === 'HIDDEN')
      throw new NotFoundException('Тестовое отправление недоступно');
    if (e instanceof PreviewError && e.reason === 'PAUSED')
      throw new ConflictException(
        'Магазин закрыт. Новые отправления временно недоступны',
      );
    if (e instanceof PreviewError)
      throw new ConflictException('Заказ или подтверждение изменились');
    if (e instanceof DeliveryError)
      throw new ServiceUnavailableException(
        'Ответ СДЭК не подтверждён. Не создавайте отправление повторно.',
      );
    throw e;
  }
}
@Roles('ADMIN')
@Controller('market/admin/sandbox/cdek')
export class CdekSandboxShipmentController {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}
  @Header('Cache-Control', 'private, no-store')
  @Get(':orderId')
  show(@Param('orderId') id: string) {
    return result(async () => ({...await readCdekSandboxShipment(this.db,id),documentsEnabled:actionEnabled(process.env),handoverEnabled:handoverEnabled(process.env)}));
  }
  @Header('Cache-Control', 'private, no-store')
  @Post(':orderId')
  create(
    @Req() req: AuthenticatedRequest,
    @Param('orderId') id: string,
    @Body() dto: CreateShipmentDto,
  ) {
    return result(() =>
      createCdekSandboxShipment(
        this.db,
        dispatchFromEnv(),
        req.user.sub,
        id,
        dto.version,
        dto.confirmed,
      ),
    );
  }
  @Header('Cache-Control', 'private, no-store')
  @Post(':orderId/reconcile')
  reconcile(@Req() req: AuthenticatedRequest, @Param('orderId') id: string, @Body() dto: ReconcileShipmentDto) {
    return result(() =>
      reconcileCdekSandboxShipment(
        this.db,
        dispatchFromEnv(),
        id,
        dto.candidate,
        process.env,
        req.user.sub,
      ),
    );
  }
  @Header('Cache-Control', 'private, no-store') @Get(':orderId/actions')
  actions(@Req() req: AuthenticatedRequest,@Param('orderId') id:string){return result(()=>readActions(this.db,req.user.sub,id));}

  @Header('Cache-Control', 'private, no-store') @Post(':orderId/waybill')
  waybill(@Req() req: AuthenticatedRequest,@Param('orderId') id:string,@Body() dto:CarrierActionDto){
    return result(()=>startAction(this.db,actionTransport(),req.user.sub,id,'WAYBILL',dto.confirmed));
  }
  @Header('Cache-Control', 'private, no-store') @Post(':orderId/waybill/reconcile')
  bind(@Req() req: AuthenticatedRequest,@Param('orderId') id:string,@Body() dto:BindWaybillDto){
    return result(()=>bindWaybill(this.db,actionTransport(),req.user.sub,id,dto.candidate));
  }
  @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options','nosniff')
  @Header('Content-Security-Policy',"sandbox; default-src 'none'") @Get(':orderId/waybill/pdf')
  pdf(@Req() req: AuthenticatedRequest,@Param('orderId') id:string){
    return result(async()=>new StreamableFile(await downloadWaybill(this.db,actionTransport(),req.user.sub,id),
     {type:'application/pdf',disposition:'attachment; filename="USD-CDEK-test.pdf"'}));
  }
  @Header('Cache-Control','private, no-store') @Get(':orderId/handover')
  handover(@Req() req:AuthenticatedRequest,@Param('orderId') id:string){return result(()=>readHandover(this.db,req.user.sub,id));}
  @Header('Cache-Control','private, no-store') @Post(':orderId/handover')
  register(@Req() req:AuthenticatedRequest,@Param('orderId') id:string,@Body() dto:HandoverDto){
   return result(()=>registerHandover(this.db,actionTransport(),req.user.sub,id,dto));
  }
  @Header('Cache-Control', 'private, no-store') @Post(':orderId/cancel')
  cancel(@Req() req: AuthenticatedRequest,@Param('orderId') id:string,@Body() dto:CarrierActionDto){
   return result(()=>startAction(this.db,actionTransport(),req.user.sub,id,'CANCEL',dto.confirmed));
  }
  @Header('Cache-Control', 'private, no-store') @Post(':orderId/cancel/reconcile')
  checkCancellation(@Req() req: AuthenticatedRequest,@Param('orderId') id:string){
   return result(()=>reconcileRemoval(this.db,actionTransport(),req.user.sub,id));
  }
}
@Module({ controllers: [CdekSandboxShipmentController] })
export class MarketCdekSandboxShipmentModule {}
