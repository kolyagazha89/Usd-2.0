import {MarketDeliveryPreviewService} from './market-delivery-preview.service';
import {MarketProviderPreviewService} from './market-provider-preview.service';
import {MarketCommercialPaymentService} from './market-commercial-payment.service';
import {MarketOrderBoardService} from './market-order-board.service';
import {MarketVariantImportService} from './market-variant-import.service';
import {MarketPreorderService} from './market-preorder.service';
import {MarketCustodyService} from './market-custody.service';
import {MarketSettlementService} from './market-settlement.service';
import {MarketShipmentService} from './market-shipment.service';
import {MarketDeskService} from './market-desk.service';
import {MarketCountService} from './market-count.service';
import {MarketReceivingService} from './market-receiving.service';
import {MarketReportService} from './market-report.service';
import {MarketTransferService} from './market-transfer.service';
import {MarketReturnService} from './market-return.service';
import {Module} from '@nestjs/common';
import {MarketIssueService} from './market-issue.service';
import {MarketCatalogService} from './market-catalog.service';
import {MarketSandboxService} from './market-sandbox.service';
import {MarketController} from './market.controller';
import {MarketReservationService} from './market-reservation.service';

@Module({controllers:[MarketController],providers:[MarketCatalogService,MarketReservationService,MarketSandboxService,MarketIssueService,MarketReturnService,MarketTransferService,MarketReportService,MarketReceivingService,MarketCountService,MarketDeskService,MarketShipmentService,MarketSettlementService,MarketCustodyService,MarketPreorderService,MarketVariantImportService,MarketOrderBoardService,MarketCommercialPaymentService,MarketProviderPreviewService,MarketDeliveryPreviewService]})
export class MarketModule{}
