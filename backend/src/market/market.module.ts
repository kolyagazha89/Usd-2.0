import {Module} from '@nestjs/common';
import {MarketCatalogService} from './market-catalog.service';
import {MarketSandboxService} from './market-sandbox.service';
import {MarketController} from './market.controller';
import {MarketReservationService} from './market-reservation.service';

@Module({controllers:[MarketController],providers:[MarketCatalogService,MarketReservationService,MarketSandboxService]})
export class MarketModule{}
