import {Controller,ForbiddenException,Get,Header,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {commercialCdekDraftConfigured} from './delivery/commercial-delivery-draft';
import {commercialConfigurationReport} from './market-commercial-config';
import {hasCommercialOperatorAcceptance} from './market-commercial-launch-authority';
import {externalRefundLedgerState} from './market-external-refund-config';
import {MarketCommercialCatalogService} from './market-commercial-catalog.service';
import {warehouseAdmin} from './market-stock-access';

/** Redacted preparation state, not an external merchant/courier attestation. */
@Roles('ADMIN') @Controller('market/admin/commercial/readiness')
export class MarketCommercialReadinessController{
 constructor(private readonly db:PrismaService,private readonly catalog:MarketCommercialCatalogService){}
 @Header('Cache-Control','private, no-store') @Get()
 async status(@Req() req:AuthenticatedRequest){
  const actor=req.user;warehouseAdmin(actor,'stock');
  if(!actor?.sub||!await this.db.user.findFirst({where:{id:actor.sub,role:'ADMIN',isActive:true,emailVerifiedAt:{not:null}},select:{id:true}}))throw new ForbiddenException();
  const report=commercialConfigurationReport();
  return {merchantConfigured:report.merchantConfigured&&report.paymentSnapshotKeyConfigured&&report.deliveryVatConfigured,
   deliveryConfigured:report.deliveryConfigured&&report.deliveryEnabled&&commercialCdekDraftConfigured(process.env)&&process.env.USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED==='true',
   fulfillmentConfigured:process.env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED==='true'&&process.env.USD_MARKET_COMMERCIAL_REFUND_ENABLED==='true'&&process.env.USD_MARKET_COMMERCIAL_RECOVERY_ENABLED==='true',
   externalRefundLedgerState:externalRefundLedgerState(process.env),
   acceptedContract:hasCommercialOperatorAcceptance(process.env),storefrontOpen:(await this.catalog.status()).storefrontOpen,externalVerified:false as const};
 }
}
