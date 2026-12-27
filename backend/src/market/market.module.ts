import {MarketCommercialModule} from './market-commercial.module';
import {MarketProviderOperationsModule} from './provider-sandbox/provider-operations.module';
import {MarketCdekSandboxShipmentModule} from './delivery/cdek-shipment.module';
import {MarketShippingProfilesModule} from './shipping-profiles/shipping-profiles.module';
import {MarketStockAdminController} from './market-stock-admin.controller';
import {MarketDeliverySandboxPreviewModule} from './delivery/order-preview.module';
import {MarketProviderTestModule} from './provider-sandbox/provider-test.module';
import {MarketEventPickupService} from './market-event-pickup.service';
import {MarketTransferDocumentService} from './market-transfer-document.service';
import {MarketOrderBoardService} from './market-order-board.service';
import {MarketVariantImportService} from './market-variant-import.service';
import {MarketPreorderService} from './market-preorder.service';
import {MarketCustodyService} from './market-custody.service';
import {MarketSettlementService} from './market-settlement.service';
import {MarketShipmentService} from './market-shipment.service';
import {MarketDeskService} from './market-desk.service';
import {MarketWriteoffService} from './market-writeoff.service';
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

@Module({imports:[MarketCommercialModule,MarketProviderTestModule,MarketDeliverySandboxPreviewModule,MarketShippingProfilesModule,MarketCdekSandboxShipmentModule,MarketProviderOperationsModule],controllers:[MarketController,MarketStockAdminController],providers:[MarketCatalogService,MarketReservationService,MarketSandboxService,MarketIssueService,MarketReturnService,MarketTransferService,MarketTransferDocumentService,MarketReportService,MarketReceivingService,MarketCountService,MarketDeskService,MarketShipmentService,MarketSettlementService,MarketCustodyService,MarketPreorderService,MarketVariantImportService,MarketOrderBoardService,MarketEventPickupService,MarketWriteoffService]})
export class MarketModule{}
