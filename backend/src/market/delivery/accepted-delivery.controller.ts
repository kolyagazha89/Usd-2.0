import {
  Body,
  Inject,
  Controller,
  Post,
  Get,
  Header,
  Param,
  Req,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { IsInt, IsUUID, Min, Max } from 'class-validator';
import type { AuthenticatedRequest } from '../../auth/authenticated-request';
import { Roles } from '../../auth/roles.decorator';
import { MarketAcceptedDeliveryService } from './accepted-delivery';
import { PreviewError } from './order-preview';
import { DeliveryError } from './delivery-contract';
class AcceptedDeliveryDto {
  @IsUUID('4') quoteId!: string;
  @IsInt() @Min(0) @Max(2147483646) expectedVersion!: number;
  @IsInt() @Min(1) @Max(100100000) expectedTotalMinor!: number;
}
@Controller('market/sandbox/delivery/orders')
@Roles('PARTICIPANT')
export class MarketAcceptedDeliveryController {
  constructor(
    @Inject(MarketAcceptedDeliveryService)
    private readonly delivery: MarketAcceptedDeliveryService,
  ) {}
  @Header('Cache-Control', 'private, no-store')
  @Get(':orderId/accepted')
  async read(@Req() req: AuthenticatedRequest, @Param('orderId') id: string) {
    try {
      return await this.delivery.read(req.user.sub, id);
    } catch (e) {
      if (e instanceof PreviewError)
        throw new NotFoundException('Действующий расчёт недоступен');
      throw e;
    }
  }
  @Header('Cache-Control', 'private, no-store')
  @Post(':orderId/accept')
  async accept(
    @Req() req: AuthenticatedRequest,
    @Param('orderId') id: string,
    @Body() dto: AcceptedDeliveryDto,
  ) {
    try {
      return await this.delivery.accept(req.user.sub, id, dto);
    } catch (e) {
      if (e instanceof PreviewError && e.reason === 'HIDDEN')
        throw new NotFoundException('Тестовый расчёт недоступен');
      if (e instanceof PreviewError && e.reason === 'PAUSED')
        throw new ConflictException(
          'USD Market временно закрыт. Расчёт доставки приостановлен.',
        );
      if (e instanceof PreviewError || e instanceof DeliveryError)
        throw new ConflictException(
          'Расчёт или заказ изменился. Обновите способ получения и сумму.',
        );
      throw e;
    }
  }
}
