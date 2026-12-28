import {ServiceUnavailableException} from '@nestjs/common';
import type {PrismaService} from '../prisma/prisma.service';
import {commercialCdekDraftConfigured} from './delivery/commercial-delivery-draft';
import {commercialCdekContract,commercialCdekReturnTariff} from './delivery/commercial-cdek-contact';
import {marketPilotEnabled} from './market-reservation.service';
import {readMarketStorefront,type MarketStorefront} from './market-storefront-policy';
import {commercialAdmissionAllowed,commercialConfigurationReport,readLiveMerchantConfig,readLiveDeliveryVatCode} from './market-commercial-config';
import {externalFullRefundLedgerConfigured} from './market-external-refund-config';
import type {CommercialLaunchAuthority} from './market-commercial-checkout.service';

// A protocol-version pin, separate from the signed exact SHA release gate. Change when
// payment/fiscal/delivery/marking acceptance semantics change, not on unrelated UI releases.
export const commercialAcceptanceContract='usd-commercial-v2';
type Env=Readonly<Record<string,string|undefined>>;
const paused=()=>new ServiceUnavailableException('Коммерческий магазин пока закрыт.');
/** The operator-provisioned acceptance values can be installed only after real merchant,
 * carrier/fiscal/marking/returns and deployment checks are approved. Static checks do not
 * attest an external merchant. All per-order quote, marking and receipt proof remains mandatory. */
export function hasCommercialOperatorAcceptance(env:Env){
 const config=readLiveMerchantConfig(env),report=commercialConfigurationReport(env),carrier= commercialCdekContract(env);
 return !!config&&report.admissionFlags&&report.merchantConfigured&&report.paymentSnapshotKeyConfigured&&report.deliveryConfigured&&report.deliveryEnabled&&readLiveDeliveryVatCode(env)!==null&&commercialCdekDraftConfigured(env)&&!!carrier&&env.USD_MARKET_ACCEPTED_CDEK_CONTRACT===carrier.revision&&
  env.USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION===config.policyVersion&&env.USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION===config.policyVersion&&env.USD_CDEK_LIVE_CLIENT_RETURN_POLICY_VERSION===config.policyVersion&&commercialCdekReturnTariff(env)!==null&&env.USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED==='true'&&
  env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED==='true'&&env.USD_MARKET_COMMERCIAL_REFUND_ENABLED==='true'&&env.USD_MARKET_COMMERCIAL_RECOVERY_ENABLED==='true'&&
  externalFullRefundLedgerConfigured(env)&&
  env.USD_MARKET_ACCEPTED_CONTRACT===commercialAcceptanceContract&&env.USD_MARKET_ACCEPTED_MERCHANT_POLICY===config.policyVersion;
}
// A menu hint only; never authorizes checkout. The exact same predicate is rechecked
// with locked, current server settings inside each admitted storefront request.
export function commercialStorefrontNavigationOpen(pilot:boolean|undefined,storefront:Pick<MarketStorefront,'storefrontPaused'|'paymentProvider'>,env:Env=process.env){
 return pilot===true&&hasCommercialOperatorAcceptance(env)&&!storefront.storefrontPaused&&storefront.paymentProvider==='YOOKASSA';
}
export class MarketCommercialLaunchAuthority implements CommercialLaunchAuthority {
 constructor(private readonly db:PrismaService,private readonly env:Env=process.env){}
 async assertAcceptedForNewSales(){
  if(!commercialAdmissionAllowed(this.env)||!hasCommercialOperatorAcceptance(this.env))throw paused();
  await this.db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))`;
   const pilot=await marketPilotEnabled(tx);
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{market:true}});
   // Read the approved raw CMS pause. Legacy preparation-only storefront API remains closed.
   if(!commercialStorefrontNavigationOpen(pilot,readMarketStorefront(settings?.market),this.env))throw paused();
  });
 }
}
