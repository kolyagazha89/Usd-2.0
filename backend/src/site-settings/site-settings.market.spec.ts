import {jest} from '@jest/globals';
import {BadRequestException,ConflictException} from '@nestjs/common';
import {SiteSettingsService} from './site-settings.service';
import {withSettingsTransaction} from './test-transaction';

function fixture(){
 let row:any={market:{},branding:{siteName:'USD'}};
 const audit=jest.fn<any>().mockResolvedValue({});
 const db=withSettingsTransaction({siteSettings:{
  findUnique:jest.fn<any>().mockImplementation(async()=>row),
  upsert:jest.fn<any>().mockImplementation(async({update})=>row={...row,...update}),
 },auditLog:{create:audit}});
 return {service:new SiteSettingsService(db as any),audit};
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
