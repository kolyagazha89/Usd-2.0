import { BadRequestException } from '@nestjs/common';

export type CommercialCdekContact = Readonly<{ name: string; phone: string }>;
type Env = Readonly<Record<string, string | undefined>>;

export function commercialCdekContact(value: unknown): CommercialCdekContact {
  const fail = () => new BadRequestException('Проверьте имя и телефон получателя.');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail();
  const raw = value as Record<string, unknown>, {name,phone}=raw;
  if (Object.keys(raw).length !== 2 || typeof name!=='string' || name.length>250 ||
      !/\p{L}/u.test(name) || /[\p{Cc}\p{Cf}<>/]/u.test(name) ||
      typeof phone!=='string' || /[\p{Cc}\p{Cf}]/u.test(phone) || !/^\+[0-9 ()-]{9,24}$/.test(phone.trim())) throw fail();
  const normalized=phone.trim().replace(/[ ()-]/g,'');
  if (!/^\+[1-9]\d{8,14}$/.test(normalized)) throw fail();
  return {name:name.trim(),phone:normalized};
}

/** Explicit, contract-verified common conservative limits for the enabled drop-off tariffs. */
export function commercialCdekContract(env:Env){
  const revision=env.USD_CDEK_LIVE_CONTRACT_REVISION;
  const divisor=env.USD_CDEK_LIVE_DIVISOR_CM3_PER_KG??'',max=env.USD_CDEK_LIVE_MAX_CHARGEABLE_GRAMS??'';
  if(!revision||!/^[A-Za-z0-9_-]{1,128}$/.test(revision)||!/^\d{3,6}$/.test(divisor)||
   Number(divisor)<100||Number(divisor)>100_000||!/^\d{1,9}$/.test(max)||Number(max)<1||Number(max)>100_000_000)return null;
  try{
   return {revision,sender:commercialCdekContact({name:env.USD_CDEK_LIVE_SENDER_NAME,phone:env.USD_CDEK_LIVE_SENDER_PHONE}),
    divisorCm3PerKg:Number(divisor),maxChargeableGrams:Number(max)};
  }catch{return null;}
}

/** Explicit CDEK reverse tariff, reviewed against the carrier contract. */
export function commercialCdekReturnTariff(env:Env){
 const raw=env.USD_CDEK_LIVE_CLIENT_RETURN_TARIFF;
 return raw&&/^[1-9]\d{0,9}$/.test(raw)&&Number.isSafeInteger(Number(raw))&&Number(raw)<=2147483647?Number(raw):null;
}
