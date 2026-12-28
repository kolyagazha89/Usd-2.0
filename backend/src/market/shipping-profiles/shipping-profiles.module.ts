import {
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Put,
  Req,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../../auth/authenticated-request';
import { Roles } from '../../auth/roles.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { warehouseAdmin } from '../market-stock-access';
import { originInput, packageInput, parentId } from './profile-input';

type Actor = AuthenticatedRequest['user'];
function gone(): never {
  throw new NotFoundException('Вариант товара или склад не найден.');
}
function stale(): never {
  throw new ConflictException(
    'Настройки изменились. Обновите данные перед сохранением.',
  );
}
async function write<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e) {
      if (e.code === 'P2002' || e.code === 'P2025') return stale();
      if (e.code === 'P2003') return gone();
    }
    throw e;
  }
}
@Injectable()
export class ShippingProfilesService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async readSku(actor: Actor, rawId: string) {
    warehouseAdmin(actor, 'stock');
    const row = await this.db.marketSku.findUnique({
      where: { id: parentId(rawId) },
      select: { shippingProfile: true },
    });
    return row ? { profile: row.shippingProfile } : gone();
  }
  async setSku(actor: Actor, rawId: string, value: unknown) {
    warehouseAdmin(actor, 'stock');
    const skuId = parentId(rawId),
      { expected, data } = packageInput(value);
    return {
      profile: await write(() =>
        expected === 0
          ? this.db.marketSkuShippingProfile.create({
              data: { skuId, ...data },
            })
          : this.db.marketSkuShippingProfile.update({
              where: { skuId, revision: expected },
              data: { ...data, revision: { increment: 1 } },
            }),
      ),
    };
  }
  async readOrigin(actor: Actor, rawId: string) {
    warehouseAdmin(actor, 'stock');
    const row = await this.db.marketWarehouse.findUnique({
      where: { id: parentId(rawId) },
      select: { shippingOrigin: true },
    });
    return row ? { origin: row.shippingOrigin } : gone();
  }
  async setOrigin(actor: Actor, rawId: string, value: unknown) {
    warehouseAdmin(actor, 'stock');
    const warehouseId = parentId(rawId),
      { expected, data } = originInput(value);
    return {
      origin: await write(() =>
        expected === 0
          ? this.db.marketWarehouseShippingOrigin.create({
              data: { warehouseId, ...data },
            })
          : this.db.marketWarehouseShippingOrigin.update({
              where: { warehouseId, revision: expected },
              data: { ...data, revision: { increment: 1 } },
            }),
      ),
    };
  }
}

@Controller('market/admin/stock/shipping')
@Roles('ADMIN')
export class ShippingProfilesController {
  constructor(
    @Inject(ShippingProfilesService)
    private readonly service: ShippingProfilesService,
  ) {}
  @Header('Cache-Control', 'private, no-store')
  @Get('skus/:id')
  readSku(@Req() r: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.readSku(r.user, id);
  }
  @Header('Cache-Control', 'private, no-store')
  @Put('skus/:id')
  setSku(
    @Req() r: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.setSku(r.user, id, body);
  }
  @Header('Cache-Control', 'private, no-store')
  @Get('warehouses/:id')
  readOrigin(@Req() r: AuthenticatedRequest, @Param('id') id: string) {
    return this.service.readOrigin(r.user, id);
  }
  @Header('Cache-Control', 'private, no-store')
  @Put('warehouses/:id')
  setOrigin(
    @Req() r: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.setOrigin(r.user, id, body);
  }
}

@Module({
  controllers: [ShippingProfilesController],
  providers: [ShippingProfilesService],
})
export class MarketShippingProfilesModule {}
