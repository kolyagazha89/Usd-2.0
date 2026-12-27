import {Body,Controller,Get,Header,Param,Patch,Post,Query,Req} from '@nestjs/common';
import {MarketTransferDocumentService} from './market-transfer-document.service';
import {MarketTransferDocumentDto,MarketTransferOperationDto} from './market-transfer-document.dto';
import {MarketVariantCsvDto,MarketVariantCsvCommitDto} from './market-variant-import.dto';
import {MarketVariantImportService} from './market-variant-import.service';
import {MarketWriteoffDto} from './market-writeoff.dto';
import {MarketWriteoffService} from './market-writeoff.service';
import {MarketCountDto} from './market-count.dto';
import {MarketCountService} from './market-count.service';
import {MarketReceiptDocumentDto,MarketSupplierDto} from './market-receiving.dto';
import {MarketReceivingService} from './market-receiving.service';
import {MarketReportService} from './market-report.service';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';

// An explicit allowlist, not a second alias of all sandbox handlers. Checkout and orders have no real-stock routes.
@Roles('ADMIN')
@Controller('market/admin/stock')
export class MarketStockAdminController{
 constructor(private readonly receiving:MarketReceivingService,private readonly counts:MarketCountService,private readonly transferDocuments:MarketTransferDocumentService,private readonly reports:MarketReportService,private readonly variantImport:MarketVariantImportService,private readonly writeoffs:MarketWriteoffService){}
 @Header('Cache-Control','private, no-store') @Get('counts/skus')
 countSkus(@Req() req:AuthenticatedRequest,@Query('warehouse') warehouse:string,@Query('q') q?:string){return this.counts.skus(req.user,warehouse,q,'stock');}
 @Header('Cache-Control','private, no-store') @Get('counts/:warehouseId/:skuId')
 countSheet(@Req() req:AuthenticatedRequest,@Param('warehouseId') warehouseId:string,@Param('skuId') skuId:string,@Query('page') page?:string){
  return this.counts.load(req.user,skuId,warehouseId,page,'stock');
 }
 @Post('counts')
 recordCount(@Req() req:AuthenticatedRequest,@Body() dto:MarketCountDto){return this.counts.record(req.user,dto,'stock');}
 @Header('Cache-Control','private, no-store') @Get('receiving')
 receiptQueue(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.receiving.queue(req.user,page,'stock');}
 @Header('Cache-Control','private, no-store') @Get('receiving/skus')
 receiptSkus(@Req() req:AuthenticatedRequest,@Query('q') q?:string){return this.receiving.skus(req.user,q,'stock');}
 @Header('Cache-Control','private, no-store') @Get('receiving/documents')
 receiptDocuments(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.receiving.documents(req.user,page,'stock');}
 @Header('Cache-Control','private, no-store') @Get('receiving/documents/submitted/:key')
 submittedReceiptDocument(@Req() req:AuthenticatedRequest,@Param('key') key:string){return this.receiving.submittedDocument(req.user,key,'stock');}
 @Post('receiving/documents')
 postReceiptDocument(@Req() req:AuthenticatedRequest,@Body() dto:MarketReceiptDocumentDto){return this.receiving.receiveDocument(req.user,dto,'stock');}
 @Post('suppliers')
 createSupplier(@Req() req:AuthenticatedRequest,@Body() dto:MarketSupplierDto){return this.receiving.supplier(req.user,dto,undefined,'stock');}
 @Patch('suppliers/:id')
 editSupplier(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSupplierDto){return this.receiving.supplier(req.user,dto,id,'stock');}
 @Header('Cache-Control','private, no-store') @Get('writeoffs')
 writeoffQueue(@Req() req:AuthenticatedRequest,@Query('page') page?:string,@Query('warehouse') warehouse?:string){
  return this.writeoffs.queue(req.user,page,warehouse);
 }
 @Header('Cache-Control','private, no-store') @Get('writeoffs/skus')
 writeoffSkus(@Req() req:AuthenticatedRequest,@Query('warehouse') warehouse:string,@Query('q') q?:string){
  return this.writeoffs.skus(req.user,warehouse,q);
 }
 @Header('Cache-Control','private, no-store') @Get('writeoffs/submitted/:key')
 submittedWriteoff(@Req() req:AuthenticatedRequest,@Param('key') key:string){return this.writeoffs.submitted(req.user,key);}
 @Header('Cache-Control','private, no-store') @Get('writeoffs/:id')
 writeoffDetail(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.writeoffs.detail(req.user,id);}
 @Header('Cache-Control','private, no-store') @Post('writeoffs')
 postWriteoff(@Req() req:AuthenticatedRequest,@Body() dto:MarketWriteoffDto){return this.writeoffs.post(req.user,dto);}
 @Header('Cache-Control','private, no-store') @Get('stock-report')
 stockReport(@Req() req:AuthenticatedRequest,@Query('warehouse') warehouse?:string,@Query('lowAt') lowAt?:string,@Query('page') page?:string){
  return this.reports.report(req.user,warehouse,lowAt,page,'stock');
 }
 @Header('Cache-Control','private, no-store') @Get('stock-report/export')
 stockReportExport(@Req() req:AuthenticatedRequest,@Query('warehouse') warehouse?:string,@Query('lowAt') lowAt?:string){
  return this.reports.export(req.user,warehouse,lowAt,'stock');
 }
 @Header('Cache-Control','private, no-store') @Get('stock-journal')
 stockJournal(@Req() req:AuthenticatedRequest,@Query('from') from?:string,@Query('to') to?:string,
  @Query('warehouse') warehouse?:string,@Query('sku') sku?:string,@Query('kind') kind?:string,@Query('page') page?:string){
  return this.reports.journal(req.user,{from,to,warehouse,sku,kind,page},'stock');
 }
 @Header('Cache-Control','private, no-store') @Get('stock-journal/export')
 stockJournalExport(@Req() req:AuthenticatedRequest,@Query('from') from?:string,@Query('to') to?:string,
  @Query('warehouse') warehouse?:string,@Query('sku') sku?:string,@Query('kind') kind?:string){
  return this.reports.journalExport(req.user,{from,to,warehouse,sku,kind},'stock');
 }
 @Header('Cache-Control','private, no-store') @Get('transfer-documents')
 transferDocumentQueue(@Req() req:AuthenticatedRequest,@Query('page') page?:string,@Query('open') open?:string){return this.transferDocuments.queue(req.user,page,open,'stock');}
 @Header('Cache-Control','private, no-store') @Get('transfer-documents/:id')
 transferDocumentDetail(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query('page') page?:string){return this.transferDocuments.detail(req.user,id,page,'stock');}
 @Post('transfer-documents')
 dispatchTransferDocument(@Req() req:AuthenticatedRequest,@Body() dto:MarketTransferDocumentDto){return this.transferDocuments.dispatch(req.user,dto,'stock');}
 @Post('transfer-documents/:id/operations')
 postTransferDocumentOperation(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketTransferOperationDto){
  return this.transferDocuments.postOperation(req.user,id,dto,'stock');
 }
 @Header('Cache-Control','private, no-store') @Get('products/:productId/variants.csv')
 exportVariantCsv(@Req() req:AuthenticatedRequest,@Param('productId') productId:string){return this.variantImport.export(req.user,productId,'stock');}
 @Post('products/:productId/variants.csv/preview')
 previewVariantCsv(@Req() req:AuthenticatedRequest,@Param('productId') productId:string,@Body() dto:MarketVariantCsvDto){
  return this.variantImport.preview(req.user,productId,dto.csv,'stock');
 }
 @Post('products/:productId/variants.csv/import')
 commitVariantCsv(@Req() req:AuthenticatedRequest,@Param('productId') productId:string,@Body() dto:MarketVariantCsvCommitDto){
  return this.variantImport.commit(req.user,productId,dto.csv,dto.revision,dto.appendOnly===true,'stock');
 }
}
