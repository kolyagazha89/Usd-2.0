import {realStockEnabled} from './market-stock-access';
import {MarketEventPickupService} from './market-event-pickup.service';
import {MarketEventPickupIssueDto,MarketEventPickupLookupDto,MarketEventPickupReadinessDto} from './market-event-pickup.dto';
import {eventPickupProofEnabled} from './market-event-pickup.policy';
import {MarketTransferDocumentService} from './market-transfer-document.service';
import {MarketTransferDocumentDto,MarketTransferOperationDto} from './market-transfer-document.dto';
import {MarketOrderBoardService} from './market-order-board.service';
import {MarketVariantCsvDto,MarketVariantCsvCommitDto} from './market-variant-import.dto';
import {MarketVariantImportService} from './market-variant-import.service';
import {MarketPreorderDto,MarketPreorderOfferDto} from './market-preorder.dto';
import {MarketPreorderService} from './market-preorder.service';
import {MarketCustodyDto,MarketCustodyCloseDto} from './market-custody.dto';
import {MarketCustodyService} from './market-custody.service';
import {MarketSettlementService} from './market-settlement.service';
import {MarketShipmentDto} from './market-shipment.dto';
import {MarketShipmentService} from './market-shipment.service';
import {MarketIssueGrantDto} from './market-desk.dto';
import {MarketDeskService} from './market-desk.service';
import {MarketCountDto} from './market-count.dto';
import {MarketCountService} from './market-count.service';
import {MarketLotDto,MarketReceiptDocumentDto,MarketSupplierDto} from './market-receiving.dto';
import {MarketReceivingService} from './market-receiving.service';
import {MarketReportService} from './market-report.service';
import {MarketTransferDto,MarketTransferDecisionDto} from './market-transfer.dto';
import {MarketTransferService} from './market-transfer.service';
import {MarketReturnDto,MarketReturnDecisionDto} from './market-return.dto';
import {MarketReturnService} from './market-return.service';
import {Body,Controller,Get,Header,HttpCode,Param,Patch,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Public} from '../auth/public.decorator';
import {Roles} from '../auth/roles.decorator';
import {MarketIssueService} from './market-issue.service';
import {MarketIssueDto} from './market-issue.dto';
import {MarketCatalogService} from './market-catalog.service';
import {MarketAdjustDto,MarketColorMediaDto,MarketCoverDto,MarketCreateSkuDto,MarketProductDto,MarketReserveDto,MarketSizeRunDto,MarketSizeRunCommitDto,MarketSkuDto,MarketWarehouseDto} from './market.dto';
import {MarketSandboxPlanDto,MarketSandboxPayDto} from './market-sandbox.dto';
import {isolatedOnboarding,marketSandboxEnabled} from './market-sandbox-policy';
import {MarketSandboxService} from './market-sandbox.service';
import {MarketReservationService} from './market-reservation.service';

@Controller('market')
export class MarketController{
 constructor(private readonly catalogService:MarketCatalogService,private readonly reservation:MarketReservationService,private readonly sandbox:MarketSandboxService,private readonly issue:MarketIssueService,private readonly returns:MarketReturnService,private readonly transfers:MarketTransferService,private readonly transferDocuments:MarketTransferDocumentService,private readonly reports:MarketReportService,private readonly receiving:MarketReceivingService,private readonly counts:MarketCountService,private readonly desk:MarketDeskService,private readonly shipments:MarketShipmentService,private readonly settlement:MarketSettlementService,private readonly custody:MarketCustodyService,private readonly preorders:MarketPreorderService,private readonly variantImport:MarketVariantImportService,private readonly board:MarketOrderBoardService,private readonly eventPickup:MarketEventPickupService){}

 @Public() @Header('Cache-Control','no-store') @Get('status')
 async status(){const sandbox=marketSandboxEnabled(),enabled=await this.catalogService.enabled(),commercial=await this.catalogService.commercialMode();return {enabled,...(commercial?{commercial:true}:{}),...(realStockEnabled()?{stockOperations:true}:{}),storefrontOpen:!commercial&&await this.catalogService.storefrontOpen(),sandbox,
  ...(enabled&&isolatedOnboarding()?{providerSetup:true}:{}),
  ...(enabled&&eventPickupProofEnabled()?{eventPickupProof:true}:{}),
  ...(sandbox&&process.env.USD_MARKET_SYNTHETIC_OFFLINE_ENABLED==='true'?{offline:true}:{})};}
 @Public() @Header('Cache-Control','no-store') @Get('catalog')
 catalog(@Query('page') page?:string,@Query('category') category?:string,@Query('q') q?:string,
  @Query('point') point?:string,@Query('inStock') inStock?:string){
  return this.catalogService.catalog(page,category,q,point,inStock);
 }
 @Public() @Header('Cache-Control','no-store') @Get('catalog/:id')
 product(@Param('id') id:string){return this.catalogService.product(id);}
 @Public() @Header('Cache-Control','no-store') @Get('points')
 points(){return this.catalogService.points();}

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sku-lookup')
 lookupSku(@Req() req:AuthenticatedRequest,@Query('kind') kind?:string,@Query('value') value?:string){
  return this.catalogService.lookupSku(req.user,kind,value);
 }

 @Public() @Header('Cache-Control','no-store') @Get('receiving-options')
 receivingOptions(@Query('basket') basket?:string){return this.reservation.receivingOptions(basket);}

 @Roles('PARTICIPANT') @Post('orders')
 reserve(@Req() req:AuthenticatedRequest,@Body() dto:MarketReserveDto){return this.reservation.reserve(req.user,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('orders/me')
 orders(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.reservation.list(req.user,page);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('orders/me/:id')
 order(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.reservation.detail(req.user,id);}
 @Roles('PARTICIPANT') @Patch('orders/me/:id/cancel')
 cancel(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.reservation.cancel(req.user,id);}

 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/orders/:id')
 sandboxChoices(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.sandbox.choices(req.user,id);}
 @Roles('PARTICIPANT') @Post('sandbox/orders/:id/plan')
 sandboxPlan(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSandboxPlanDto){return this.sandbox.plan(req.user,id,dto);}
 @Roles('PARTICIPANT') @Post('sandbox/orders/:id/simulate')
 sandboxPay(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSandboxPayDto){return this.sandbox.simulate(req.user,id,dto);}

 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/orders/:id/issue')
 issueStatus(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.issue.status(req.user,id);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('sandbox/orders/:id/issue-code')
 issueCode(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.issue.issueCode(req.user,id);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/orders/:id/returns')
 returnStatus(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.returns.list(req.user,id);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('sandbox/orders/:id/returns')
 returnRequest(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketReturnDto){return this.returns.request(req.user,id,dto);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/counts/skus')
 countSkus(@Req() req:AuthenticatedRequest,@Query('warehouse') warehouse:string,@Query('q') q?:string){return this.counts.skus(req.user,warehouse,q);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/counts/:warehouseId/:skuId')
 countSheet(@Req() req:AuthenticatedRequest,@Param('warehouseId') warehouseId:string,@Param('skuId') skuId:string,@Query('page') page?:string){
  return this.counts.load(req.user,skuId,warehouseId,page);
 }
 @Roles('ADMIN') @Post('admin/sandbox/counts')
 recordCount(@Req() req:AuthenticatedRequest,@Body() dto:MarketCountDto){return this.counts.record(req.user,dto);}

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/receiving')
 receiptQueue(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.receiving.queue(req.user,page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/receiving/skus')
 receiptSkus(@Req() req:AuthenticatedRequest,@Query('q') q?:string){return this.receiving.skus(req.user,q);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/receiving/documents')
 receiptDocuments(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.receiving.documents(req.user,page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/receiving/documents/submitted/:key')
 submittedReceiptDocument(@Req() req:AuthenticatedRequest,@Param('key') key:string){return this.receiving.submittedDocument(req.user,key);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Post('admin/sandbox/receiving/documents')
 postReceiptDocument(@Req() req:AuthenticatedRequest,@Body() dto:MarketReceiptDocumentDto){return this.receiving.receiveDocument(req.user,dto);}
 @Roles('ADMIN') @Post('admin/sandbox/receiving')
 receiveLot(@Req() req:AuthenticatedRequest,@Body() dto:MarketLotDto){return this.receiving.receive(req.user,dto);}
 @Roles('ADMIN') @Post('admin/sandbox/suppliers')
 createSupplier(@Req() req:AuthenticatedRequest,@Body() dto:MarketSupplierDto){return this.receiving.supplier(req.user,dto);}
 @Roles('ADMIN') @Patch('admin/sandbox/suppliers/:id')
 editSupplier(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSupplierDto){return this.receiving.supplier(req.user,dto,id);}

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/stock-report')
 stockReport(@Req() req:AuthenticatedRequest,@Query('warehouse') warehouse?:string,@Query('lowAt') lowAt?:string,@Query('page') page?:string){
  return this.reports.report(req.user,warehouse,lowAt,page);
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/stock-report/export')
 stockReportExport(@Req() req:AuthenticatedRequest,@Query('warehouse') warehouse?:string,@Query('lowAt') lowAt?:string){
  return this.reports.export(req.user,warehouse,lowAt);
 }

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/stock-journal')
 stockJournal(@Req() req:AuthenticatedRequest,@Query('from') from?:string,@Query('to') to?:string,
  @Query('warehouse') warehouse?:string,@Query('sku') sku?:string,@Query('kind') kind?:string,@Query('page') page?:string){
  return this.reports.journal(req.user,{from,to,warehouse,sku,kind,page});
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/stock-journal/export')
 stockJournalExport(@Req() req:AuthenticatedRequest,@Query('from') from?:string,@Query('to') to?:string,
  @Query('warehouse') warehouse?:string,@Query('sku') sku?:string,@Query('kind') kind?:string){
  return this.reports.journalExport(req.user,{from,to,warehouse,sku,kind});
 }

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/transfer-documents')
 transferDocumentQueue(@Req() req:AuthenticatedRequest,@Query('page') page?:string,@Query('open') open?:string){return this.transferDocuments.queue(req.user,page,open);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/transfer-documents/:id')
 transferDocumentDetail(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query('page') page?:string){return this.transferDocuments.detail(req.user,id,page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Post('admin/sandbox/transfer-documents')
 dispatchTransferDocument(@Req() req:AuthenticatedRequest,@Body() dto:MarketTransferDocumentDto){return this.transferDocuments.dispatch(req.user,dto);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Post('admin/sandbox/transfer-documents/:id/operations')
 postTransferDocumentOperation(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketTransferOperationDto){
  return this.transferDocuments.postOperation(req.user,id,dto);
 }

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/transfers')
 transferQueue(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.transfers.queue(req.user,page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Post('admin/sandbox/transfers')
 dispatchTransfer(@Req() req:AuthenticatedRequest,@Body() dto:MarketTransferDto){return this.transfers.dispatch(req.user,dto);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Patch('admin/sandbox/transfers/:id')
 closeTransfer(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketTransferDecisionDto){
  return this.transfers.close(req.user,id,dto);
 }

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/returns')
 returnQueue(@Req() req:AuthenticatedRequest,@Query('state') state?:string,@Query('page') page?:string,@Query('orderId') orderId?:string){
  return this.returns.queue(req.user,state,page,orderId);
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Patch('admin/sandbox/returns/:id')
 returnDecision(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketReturnDecisionDto){
  return this.returns.decide(req.user,id,dto);
 }

 @Public() @Header('Cache-Control','no-store') @Get('sandbox/products/:id/preorders')
 preorderOffers(@Param('id') id:string,@Query('after') after?:string){return this.preorders.publicOffers(id,after);}
 @Roles('PARTICIPANT') @Post('sandbox/preorders')
 requestPreorder(@Req() req:AuthenticatedRequest,@Body() dto:MarketPreorderDto){return this.preorders.request(req.user,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/preorders/me')
 myPreorders(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.preorders.mine(req.user,page);}
 @Roles('PARTICIPANT') @Patch('sandbox/preorders/me/:id/cancel')
 cancelPreorder(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.preorders.cancel(req.user,id);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/products/:productId/variants.csv')
 exportVariantCsv(@Req() req:AuthenticatedRequest,@Param('productId') productId:string){return this.variantImport.export(req.user,productId);}
 @Roles('ADMIN') @Post('admin/sandbox/products/:productId/variants.csv/preview')
 previewVariantCsv(@Req() req:AuthenticatedRequest,@Param('productId') productId:string,@Body() dto:MarketVariantCsvDto){
  return this.variantImport.preview(req.user,productId,dto.csv);
 }
 @Roles('ADMIN') @Post('admin/sandbox/products/:productId/variants.csv/import')
 commitVariantCsv(@Req() req:AuthenticatedRequest,@Param('productId') productId:string,@Body() dto:MarketVariantCsvCommitDto){
  return this.variantImport.commit(req.user,productId,dto.csv,dto.revision,dto.appendOnly===true);
 }

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/order-board')
 listSandboxOrders(@Req() req:AuthenticatedRequest,@Query('q') q?:string,@Query('state') state?:string,
  @Query('method') method?:string,@Query('warehouse') warehouse?:string,@Query('event') event?:string,
  @Query('unissued') unissued?:string,@Query('page') page?:string){
  return this.board.list(req.user,{q,state,method,warehouse,event,unissued,page});
 }

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/preorders')
 preorderQueue(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.preorders.queue(req.user,page);}
 @Roles('ADMIN') @Post('admin/sandbox/preorders')
 configurePreorder(@Req() req:AuthenticatedRequest,@Body() dto:MarketPreorderOfferDto){return this.preorders.terms(req.user,dto);}
 @Roles('ADMIN') @Patch('admin/sandbox/preorders/:id/stop')
 stopPreorder(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.preorders.stop(req.user,id);}

 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/orders/:id/offline-claim')
 ownerOfflineClaim(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.custody.ownerClaim(req.user,id);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/offline-custody')
 offlineBatches(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.custody.list(req.user,page);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/offline-custody/options')
 offlineOptions(@Req() req:AuthenticatedRequest,@Query('warehouse') warehouse?:string){return this.custody.options(req.user,warehouse);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/offline-custody/:id/package')
 savedOfflinePackage(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.custody.package(req.user,id);}
 @Roles('ADMIN') @Post('admin/sandbox/offline-custody')
 allocateOffline(@Req() req:AuthenticatedRequest,@Body() dto:MarketCustodyDto){return this.custody.allocate(req.user,dto);}
 @Roles('ADMIN') @Patch('admin/sandbox/offline-custody/:id/close')
 reconcileOffline(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketCustodyCloseDto){
  return this.custody.close(req.user,id,dto);
 }

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/settlement')
 testSettlement(@Req() req:AuthenticatedRequest,@Query('from') from?:string,@Query('to') to?:string){
  return this.settlement.report(req.user,from,to);
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/settlement/demand')
 testDemand(@Req() req:AuthenticatedRequest,@Query('from') from?:string,@Query('to') to?:string){
  return this.settlement.demand(req.user,from,to);
 }
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/settlement/export')
 exportTestSettlement(@Req() req:AuthenticatedRequest,@Query('from') from?:string,@Query('to') to?:string){
  return this.settlement.export(req.user,from,to);
 }

 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/orders/:id/shipment')
 ownerShipment(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.shipments.mine(req.user,id);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/shipments')
 shipmentQueue(@Req() req:AuthenticatedRequest,@Query('state') state?:string,@Query('page') page?:string,@Query('orderId') orderId?:string){
  return this.shipments.queue(req.user,state,page,orderId);
 }
 @Roles('ADMIN') @Patch('admin/sandbox/shipments/:id')
 shipmentState(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketShipmentDto){
  return this.shipments.change(req.user,id,dto);
 }

 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/pickup-proof/status')
 buyerEventPickupAvailability(@Req() req:AuthenticatedRequest){return this.eventPickup.status(req.user);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('sandbox/pickup-proof')
 mintEventPickupProof(@Req() req:AuthenticatedRequest){return this.eventPickup.mint(req.user);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/desk/pickup-proof/context')
 eventPickupContext(@Req() req:AuthenticatedRequest){return this.eventPickup.deskContext(req.user);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('sandbox/desk/pickup-proof/preview')
 previewEventPickupProof(@Req() req:AuthenticatedRequest,@Body() dto:MarketEventPickupLookupDto){return this.eventPickup.preview(req.user,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('sandbox/desk/pickup-proof/issue')
 issueByEventPickupProof(@Req() req:AuthenticatedRequest,@Body() dto:MarketEventPickupIssueDto){return this.eventPickup.redeem(req.user,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('sandbox/desk/pickup-proof/orders/:id/ready')
 markEventPickupReady(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketEventPickupReadinessDto){
  return this.eventPickup.markReady(req.user,id,dto);
 }

 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/desk')
 deskAvailability(@Req() req:AuthenticatedRequest){return this.desk.eligibility(req.user);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/desk/:id')
 deskPreview(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.issue.status(req.user,id,'operator');}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Post('sandbox/desk/:id')
 deskIssue(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketIssueDto){return this.issue.redeem(req.user,id,dto,'operator');}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/issue-grants')
 issueGrants(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.desk.list(req.user,page);}
 @Roles('ADMIN') @Post('admin/sandbox/issue-grants')
 issueGrant(@Req() req:AuthenticatedRequest,@Body() dto:MarketIssueGrantDto){return this.desk.grant(req.user,dto);}
 @Roles('ADMIN') @Patch('admin/sandbox/issue-grants/:id/revoke')
 revokeIssueGrant(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.desk.revoke(req.user,id);}

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/sandbox/issue/:id')
 issuePreview(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.issue.status(req.user,id,true);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Post('admin/sandbox/issue/:id')
 issueOrder(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketIssueDto){return this.issue.redeem(req.user,id,dto);}

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/event-pickup-options')
 eventPickupOptions(){return this.sandbox.pickupSettingsOptions();}

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin')
 manage(@Req() req:AuthenticatedRequest,@Query('page') page?:string,@Query('product') product?:string){return this.catalogService.manage(req.user,page,product);}
 @Roles('ADMIN') @Post('admin/products')
 addProduct(@Req() req:AuthenticatedRequest,@Body() dto:MarketProductDto){return this.catalogService.addProduct(req.user,dto);}
 @Roles('ADMIN') @Patch('admin/products/:id')
 editProduct(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketProductDto){return this.catalogService.editProduct(req.user,id,dto);}
 @Roles('ADMIN') @Patch('admin/products/:id/cover')
 updateCover(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketCoverDto){return this.catalogService.cover(req.user,id,dto.assetKey);}
 @Roles('ADMIN') @Patch('admin/products/:id/color-media')
 updateColorMedia(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketColorMediaDto){return this.catalogService.colorMedia(req.user,id,dto);}
 @Roles('ADMIN') @Post('admin/products/:id/size-run/preview')
 previewSizeRun(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSizeRunDto){return this.catalogService.previewSizeRun(req.user,id,dto);}
 @Roles('ADMIN') @Post('admin/products/:id/size-run')
 addSizeRun(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSizeRunCommitDto){return this.catalogService.addSizeRun(req.user,id,dto);}
 @Roles('ADMIN') @Post('admin/products/:id/variants')
 addSku(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketCreateSkuDto){return this.catalogService.addSku(req.user,id,dto);}
 @Roles('ADMIN') @Patch('admin/variants/:id')
 editSku(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSkuDto){return this.catalogService.editSku(req.user,id,dto);}
 @Roles('ADMIN') @Post('admin/points')
 addPoint(@Req() req:AuthenticatedRequest,@Body() dto:MarketWarehouseDto){return this.catalogService.addWarehouse(req.user,dto);}
 @Roles('ADMIN') @Patch('admin/points/:id')
 editPoint(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketWarehouseDto){return this.catalogService.editWarehouse(req.user,id,dto);}
 @Roles('ADMIN') @Post('admin/adjust')
 adjust(@Req() req:AuthenticatedRequest,@Body() dto:MarketAdjustDto){return this.catalogService.adjust(req.user,dto);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/inventory/:id')
 movements(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query('page') page?:string){
  return this.catalogService.movements(req.user,id,page);
 }
}
