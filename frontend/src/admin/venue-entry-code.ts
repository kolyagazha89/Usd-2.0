import {parseInspectionQr} from '../participant/usd-id.ts';
import {readCommercialPickupQr,readMarketPickupProof} from '../market/market-pickup-proof-model.ts';

export type VenueEntryCode={sportsToken?:string;proof?:string;commercialProof?:string};
/** A printed passport locates an athlete. It never authorizes handing over a product. */
export function venueEntryCode(raw:string,origin:string):VenueEntryCode|null{
 const value=raw.trim(),proof=readMarketPickupProof(value,origin),live=readCommercialPickupQr(value,origin);
 if(live)return {...(live.sportsToken?{sportsToken:live.sportsToken}:{}),commercialProof:live.proof};
 if(value.startsWith('USD-MARKET-PICKUP:'))return proof?{proof}:null;
 try{
  const result=parseInspectionQr(value,origin);
  if(result.kind==='usd-id')return {sportsToken:result.token,...(proof?{proof}:{})};
 }catch{/* Leave unknown and legacy tickets to the existing sports scanner. */}
 return null;
}
