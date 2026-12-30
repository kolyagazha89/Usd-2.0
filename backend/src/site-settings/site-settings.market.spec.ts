import {jest} from '@jest/globals';
import {BadRequestException,ConflictException} from '@nestjs/common';
import {SiteSettingsService} from './site-settings.service';
import {withSettingsTransaction} from './test-transaction';

function fixture(){
 let row:any={market:{},branding:{siteName:'USD'}};
 const audit=jest.fn<any>().mockResolvedValue({});
 const stage=jest.fn<any>().mockResolvedValue({id:'stage'}),warehouse=jest.fn<any>().mockResolvedValue({id:'warehouse'});
 const db=withSettingsTransaction({stage:{findFirst:stage},marketWarehouse:{findFirst:warehouse},siteSettings:{
  findUnique:jest.fn<any>().mockImplementation(async()=>row),
  upsert:jest.fn<any>().mockImplementation(async({update})=>row={...row,...update}),
 },auditLog:{create:audit}});
 return {service:new SiteSettingsService(db as any),audit,stage,warehouse};
}
test('admin can publish storefront copy and change only future reserve duration without redeployment',async()=>{
 const {service,audit}=fixture();
 const fresh=(await service.getAdmin()).settings as any;
 expect(fresh.market).toEqual({catalogTitle:'Собственный мерч USD',catalogIntro:'',reserveMinutes:15,storefrontPaused:false,paymentProvider:'NONE'});
 const change={catalogTitle:'  Новая коллекция USD  ',catalogIntro:'Описание витрины',reserveMinutes:25,storefrontPaused:true,paymentProvider:'YOOKASSA'};
 const updated=(await service.update({market:change,_marketRevision:fresh._marketRevision} as any,'admin')).settings as any;
 expect(updated.market).toEqual({...change,catalogTitle:'Новая коллекция USD'});
 expect(updated._marketRevision).not.toEqual(fresh._marketRevision);
 const publicRead=(await service.getPublic('site')).settings as any;
 expect(publicRead.market).toEqual({catalogTitle:'Новая коллекция USD',catalogIntro:'Описание витрины',storefrontPaused:true});
 expect(publicRead._marketRevision).toBeUndefined();
 expect(publicRead.features.marketSandbox).toBe(false);
 expect(audit).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({userId:'admin',metadata:{sections:['market']}})}));
 await service.update({contacts:{phone:'test'}} as any,'other-admin');
 expect((await service.getAdmin()).settings).toMatchObject({market:updated.market});
 await expect(service.update({market:change,_marketRevision:fresh._marketRevision} as any,'admin')).rejects.toBeInstanceOf(ConflictException);
});
test.each([0,61,15.5,'25',null])('rejects invalid reserve setting %p without updating or auditing',async(reserveMinutes)=>{
 const {service,audit}=fixture();
 const s=(await service.getAdmin()).settings as any;
 await expect(service.update({market:{...s.market,reserveMinutes},_marketRevision:s._marketRevision} as any,'admin')).rejects.toBeInstanceOf(BadRequestException);
 expect(audit).not.toHaveBeenCalled();
});
test('CMS cannot enable checkout or persist infrastructure keys',async()=>{
 const {service}=fixture();
 const s=(await service.getAdmin()).settings as any;
 await expect(service.update({market:{...s.market,sandbox:true},_marketRevision:s._marketRevision} as any,'admin')).rejects.toBeInstanceOf(BadRequestException);
});

test.each([null, 'OTHER', {toString:null}])('cannot store an unsupported provider %p',async(paymentProvider)=>{
 const {service,audit}=fixture();
 const s=(await service.getAdmin()).settings as any;
 await expect(service.update({market:{...s.market,paymentProvider},_marketRevision:s._marketRevision} as any,'admin')).rejects.toBeInstanceOf(BadRequestException);
 expect(audit).not.toHaveBeenCalled();
});


test('admin can configure or switch off event pickup without making the setting public',async()=>{
 const {service,stage,warehouse}=fixture();
 const fresh=(await service.getAdmin()).settings as any;
 const eventPickup={stageId:'stage',warehouseId:'warehouse'};
 const later=(await service.update({market:{...fresh.market,eventPickup},_marketRevision:fresh._marketRevision} as any,'admin')).settings as any;
 expect(later.market.eventPickup).toEqual(eventPickup);
 expect(stage).toHaveBeenCalledWith(expect.objectContaining({where:{id:'stage',season:{OR:[{seriesCode:'RU'},{seriesCode:null}]},isDeleted:false,status:{in:['PUBLISHED']}}}));
 expect(warehouse).toHaveBeenCalledWith(expect.objectContaining({where:{id:'warehouse',isActive:true}}));
 expect((await service.getPublic('site')).settings.market).not.toHaveProperty('eventPickup');
 const off=(await service.update({market:{...later.market,eventPickup:null},_marketRevision:later._marketRevision} as any,'admin')).settings as any;
 expect(off.market.eventPickup).toBeNull();
});

test('inactive pickup point blocks save without any write',async()=>{
 const {service,warehouse,audit}=fixture();
 warehouse.mockResolvedValueOnce(null);
 const fresh=(await service.getAdmin()).settings as any;
 await expect(service.update({market:{...fresh.market,eventPickup:{stageId:'stage',warehouseId:'warehouse'}},_marketRevision:fresh._marketRevision} as any,'admin')).rejects.toBeInstanceOf(BadRequestException);
 expect(audit).not.toHaveBeenCalled();
});

test.each(['KZ','INT'])('foreign series %s cannot become a new pickup assignment',async(series)=>{
 const {service,stage,audit}=fixture();
 stage.mockImplementation(async({where})=>where.season?.OR?.some((part:any)=>part.seriesCode===series)||!where.season?{id:'stage'}:null);
 const fresh=(await service.getAdmin()).settings as any;
 const eventPickup={stageId:'stage',warehouseId:'warehouse'};
 await expect(service.update({market:{...fresh.market,eventPickup},_marketRevision:fresh._marketRevision} as any,'admin')).rejects.toBeInstanceOf(BadRequestException);
 expect(audit).not.toHaveBeenCalled();
 expect((await service.getAdmin()).settings.market).not.toHaveProperty('eventPickup');
});

test('historical pickup assignment is not rewritten or revalidated on unrelated maintenance',async()=>{
 const {service,stage}=fixture();
 const fresh=(await service.getAdmin()).settings as any;
 const eventPickup={stageId:'stage',warehouseId:'warehouse'};
 const later=(await service.update({market:{...fresh.market,eventPickup},_marketRevision:fresh._marketRevision} as any,'admin')).settings as any;
 stage.mockClear();stage.mockResolvedValue(null);
 const updated=(await service.update({market:{...later.market,storefrontPaused:true},_marketRevision:later._marketRevision} as any,'admin')).settings as any;
 expect(updated.market.eventPickup).toEqual(eventPickup);
 expect(stage).not.toHaveBeenCalled();
});
