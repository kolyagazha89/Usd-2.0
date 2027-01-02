import {jest} from '@jest/globals';
import {ImportsService} from './imports.service';
import {NameNormalizerService} from '../common/names/name-normalizer.service';
function fixture(action:'KEEP_EXISTING'|'REPLACE',lockFailure=false){
 const job={id:'job',stageId:'ru-stage',status:'DRAFT',rows:[{id:'row',rowNumber:1,type:'RESULT',status:'RESOLVED',rawData:{},resolution:{registration:{action:'USE_EXISTING',registrationId:'reg'},classId:'cls',value:110,existingResultAction:action}}],metadata:{historicalResults:true,carMetadataPolicy:'REGISTRATION_NAME_REQUIRED_V1'}};
 const tx:any={
  $executeRaw:jest.fn<any>().mockImplementation(async (strings:TemplateStringsArray)=>{if(lockFailure&&String(strings).includes('LOCK TABLE'))throw {code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'55P03'}}}};return 0}),
  $queryRaw:jest.fn<any>().mockImplementation(async (strings:TemplateStringsArray)=>String(strings).includes('usd_ru_import_scope')?[{safe:false}]:[]),
  importJob:{findUnique:jest.fn<any>().mockResolvedValue(job),update:jest.fn()},
  importRow:{update:jest.fn()},registration:{findUnique:jest.fn<any>().mockResolvedValue({id:'reg',participantId:'person',stageId:'ru-stage',status:'ACTIVE',participantNumber:1}),update:jest.fn()},
  entryFeeParticipationCycle:{findFirst:jest.fn<any>().mockResolvedValue(null)},stage:{update:jest.fn()},
  stageClass:{findUnique:jest.fn<any>().mockResolvedValue({id:'sc',isActive:true,class:{id:'cls',isActive:true,unit:'DB',name:'Scope'}})},
  result:{update:jest.fn()},registrationClass:{update:jest.fn()},auditLog:{create:jest.fn()},
 };
 const service=new ImportsService({$transaction:async(fn:any)=>fn(tx)} as any,new NameNormalizerService());
 return {service,tx};
}
for(const action of ['KEEP_EXISTING','REPLACE'] as const)it('blocks '+action+' before any import row or graph mutation on a conflicting source',async()=>{
 const {service,tx}=fixture(action);
 await expect(service.commitImport('job')).rejects.toMatchObject({status:409,response:{code:'RU_IMPORT_GRAPH_UNPROVEN'}});
 for(const key of ['importJob','importRow','registration','result','registrationClass','stage'])expect(tx[key].update).not.toHaveBeenCalled();
 expect(tx.auditLog.create).not.toHaveBeenCalled();
});
it('fails closed immediately on concurrent raw graph writer',async()=>{
 const {service,tx}=fixture('REPLACE',true);
 await expect(service.commitImport('job')).rejects.toMatchObject({status:409,response:{code:'RU_IMPORT_GRAPH_UNPROVEN'}});
 expect(tx.importJob.update).not.toHaveBeenCalled();expect(tx.result.update).not.toHaveBeenCalled();
});
