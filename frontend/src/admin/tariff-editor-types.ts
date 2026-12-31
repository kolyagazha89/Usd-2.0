export type Tariff={id:string;revision:number;currencyCode:string;currencyExponent:number;enabled:boolean;baseMinor:string;additionalClassMinor:string;createdAt:string};
export type PriceCountry={code:string;name:string;isEnabled:boolean;currencyCode:string;currencyExponent:number|null;expectedCurrencyExponent:number|null;current:Tariff|null};
export type PriceStage={id:string;name:string;stageNumber:number;status:string;isDeleted:boolean;date?:unknown;schedule?:unknown;season:{id:string;name:string;year:number;seriesCode:string|null};hostCountryCode:string|null;country:PriceCountry|null;override:Tariff|null;inheritedCountryTariff:Tariff|null;effective:Tariff|null};
export type FeeHistory={items:Tariff[];nextBeforeRevision:number|null};
export type CountryDetail={country:PriceCountry;current:Tariff|null;history:FeeHistory};
export type StageDetail={stage:PriceStage;history:FeeHistory};
export type StageList={items:PriceStage[];pagination:{page:number;limit:number;total:number;pages:number}};
export type Receipt={operationId:string;mode:'SET'|'INHERIT';originalVersionId:string|null;resultVersionId:string|null;version:Tariff|null;createdAt:string};
