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
  ServiceUnavailableException,
} from '@nestjs/common';
import { Equals, IsInt, IsOptional, IsUUID, Min, Max } from 'class-validator';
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
class ReconcileShipmentDto {
  @IsOptional() @IsUUID() candidate?: string;
}
async function result<T>(fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (e) {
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
    return result(() => readCdekSandboxShipment(this.db, id));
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
}
@Module({ controllers: [CdekSandboxShipmentController] })
export class MarketCdekSandboxShipmentModule {}
