// Same ISO 3166-1 defensive display snapshot as the backend country registry.
// The authoritative country and its name always come from the API.
const iso=new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
export type AthleteCountry={code:string;name:string};
export function athleteCountryLabel(raw:unknown):AthleteCountry|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const value=raw as Record<string,unknown>;
 if(typeof value.code!=='string'||!iso.has(value.code)||typeof value.name!=='string'||
   !value.name.trim()||value.name.length>120||/[\p{Cc}\p{Bidi_Control}]/u.test(value.name))return null;
 return {code:value.code,name:value.name};
}
export function athleteCountryFlag(code:unknown):string{
 if(typeof code!=='string'||!iso.has(code))return '';
 return [...code].map(char=>String.fromCodePoint(0x1f1e6+char.charCodeAt(0)-65)).join('');
}
export function passportCountryDetail(raw:unknown):string|null{
 const country=athleteCountryLabel(raw);
 return country?'Представляет: '+country.name:null;
}
export function countryChangePayload(code:string,publish:boolean,revision:string|null,version:string|null){
 const countryCode=code||null;
 const share=!!countryCode&&publish;
 return {countryCode,publish:share,expectedRevision:revision,publicationVersion:share?version:null};
}
