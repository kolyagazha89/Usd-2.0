import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { IsIn, IsString, MaxLength, ValidateIf } from 'class-validator';
import type { AuthenticatedRequest } from '../../auth/authenticated-request';
import { Roles } from '../../auth/roles.decorator';
import { DeliveryError, integer } from './delivery-contract';
import {
  OrderDeliveryPreview,
  PreviewError,
  type Selection,
} from './order-preview';

export class PreviewChoiceDto {
  @IsIn(['COURIER', 'PICKUP_POINT']) kind!: 'COURIER' | 'PICKUP_POINT';
  @ValidateIf((o, v) => o.kind === 'PICKUP_POINT' || v !== undefined)
  @IsString()
  @MaxLength(50)
  pointCode?: string;
}
async function safely<T>(op: () => Promise<T>) {
  try {
    return await op();
  } catch (e) {
    if (e instanceof PreviewError) {
      if (e.reason === 'HIDDEN')
        throw new NotFoundException('Тестовый расчёт недоступен');
      if (e.reason === 'PAUSED')
        throw new ConflictException(
          'USD Market временно закрыт. Расчёт доставки приостановлен.',
        );
      if (e.reason === 'MISSING_PACKING')
        throw new ConflictException(
          'Для этого заказа не настроены упаковка или склад отправления',
        );
      if (e.reason === 'BUSY')
        throw new ServiceUnavailableException(
          'Расчёт уже выполняется. Попробуйте чуть позже',
        );
      throw new ConflictException(
        'Заказ или срок расчёта изменился. Обновите расчёт',
      );
    }
    if (e instanceof DeliveryError) {
      if (e.reason === 'INPUT')
        throw new BadRequestException('Проверьте выбранный способ доставки');
      if (e.reason === 'BINDING' || e.reason === 'STALE_QUOTE')
        throw new ConflictException('Заказ или расчёт изменился');
      if (e.reason === 'POINT_UNAVAILABLE')
        throw new ConflictException('Выберите другой пункт выдачи');
      throw new ServiceUnavailableException(
        'СДЭК не подтвердил расчёт. Попробуйте позже',
      );
    }
    throw e;
  }
}
/** Authentication guards are global. Every lookup also checks owned real MarketOrder id. No order or payments writes. */
@Controller('market/sandbox/delivery/orders')
@Roles('PARTICIPANT')
export class MarketDeliveryPreviewController {
  constructor(
    @Inject(OrderDeliveryPreview)
    private readonly preview: OrderDeliveryPreview,
  ) {}
  @Header('Cache-Control', 'private, no-store')
  @Get(':orderId/availability')
  availability(@Req() req: AuthenticatedRequest, @Param('orderId') id: string) {
    return safely(() => this.preview.availability(req.user.sub, id));
  }
  @Header('Cache-Control', 'private, no-store')
  @Get(':orderId/points')
  points(
    @Req() req: AuthenticatedRequest,
    @Param('orderId') id: string,
    @Query('page') page = '0',
  ) {
    if (!/^\d{1,4}$/.test(page) || !integer(Number(page), 0, 1000))
      throw new BadRequestException('Некорректная страница');
    return safely(() => this.preview.points(req.user.sub, id, Number(page)));
  }
  @Header('Cache-Control', 'private, no-store')
  @Post(':orderId/quotes')
  quote(
    @Req() req: AuthenticatedRequest,
    @Param('orderId') id: string,
    @Body() dto: PreviewChoiceDto,
  ) {
    const selection: Selection =
      dto.kind === 'COURIER'
        ? { kind: 'COURIER' }
        : { kind: 'PICKUP_POINT', pointCode: dto.pointCode ?? '' };
    if (dto.kind === 'COURIER' && dto.pointCode !== undefined)
      throw new BadRequestException(
        'Пункт выдачи применяется только для самовывоза',
      );
    return safely(() => this.preview.create(req.user.sub, id, selection));
  }
  @Header('Cache-Control', 'private, no-store')
  @Get(':orderId/quotes/:quoteId')
  review(
    @Req() req: AuthenticatedRequest,
    @Param('orderId') id: string,
    @Param('quoteId') key: string,
  ) {
    return safely(() => this.preview.review(req.user.sub, id, key));
  }
}
