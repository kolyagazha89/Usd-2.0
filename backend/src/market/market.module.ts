import {Module} from '@nestjs/common';
import {MarketCatalogService} from './market-catalog.service';
import {MarketController} from './market.controller';
import {MarketReservationService} from './market-reservation.service';

@Module({controllers:[MarketController],providers:[MarketCatalogService,MarketReservationService]})
export class MarketModule{}
