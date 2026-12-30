import {jest} from '@jest/globals';
import {sandboxPickupEvent} from './market-sandbox-event';
import {activeEventPickupScope} from './market-event-pickup.policy';
import {MarketSandboxService} from './market-sandbox.service';
import {MarketDeskService} from './market-desk.service';
import {MarketCustodyService} from './market-custody.service';
import {readMarketStorefront} from './market-storefront-policy';

const scope={stageId:'fixture',warehouseId:'point'};
const envKeys=['USD_MARKET_STOCK_OPERATIONS_ENABLED','USD_MARKET_PILOT_ENABLED','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID','USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_VENUE_LAN_MODE'] as const;
const envBefore=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
beforeEach(()=>{Object.assign(process.env,{USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true',USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'true',USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID:scope.stageId,USD_MARKET_SYNTHETIC_OFFLINE_ENABLED:'true'});delete process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED;delete process.env.USD_VENUE_LAN_MODE});
afterEach(()=>{for(const key of envKeys){if(envBefore[key]===undefined)delete process.env[key];else process.env[key]=envBefore[key]}});
const stage={id:scope.stageId,name:'Synthetic event'};
const admin={sub:'admin',role:'ADMIN'} as const;
const actor={sub:'buyer',role:'PARTICIPANT'} as const;
const storefront=readMarketStorefront({eventPickup:scope});
const policy={OR:[{seriesCode:'RU'},{seriesCode:null}]};
function fixture(seriesCode:string|null){
 const allowed=seriesCode===null||seriesCode==='RU';
 const accepts=(where:any)=>!where?.season||allowed;
 const tx:any={
  stage:{findFirst:jest.fn<any>(async({where})=>accepts(where)?stage:null),
    findMany:jest.fn<any>(async({where})=>accepts(where)?[stage]:[])},
  marketIssueGrant:{findMany:jest.fn<any>(async()=>[]),
    findFirst:jest.fn<any>(async({where})=>where.OR.some((r:any)=>r.method==='EVENT')?{id:'grant'}:null)},
  marketWarehouse:{findFirst:jest.fn<any>(async()=>({id:scope.warehouseId,name:'Point'})),
    findMany:jest.fn<any>(async()=>[])},
  siteSettings:{findUnique:jest.fn<any>(async()=>({features:{marketPilot:true},market:{eventPickup:scope}}))},
  marketCommercialOrder:{findFirst:jest.fn<any>(async()=>null)},
  $executeRaw:jest.fn<any>(async()=>0),
  $queryRaw:jest.fn<any>(async (parts:TemplateStringsArray)=>{
    const sql=parts.join('?');
    if(sql.includes('FROM "Stage"')){
      const scoped=sql.includes('JOIN "Season"')&&sql.includes('"seriesCode" IS NULL')&&sql.includes('"seriesCode"=\'RU\'');
      return !scoped||allowed?[stage]:[];
    }
    return [{id:scope.warehouseId,name:'Point'}];
  }),
 };
 return tx;
}
test.each(['KZ','INT'])('foreign series %s cannot be offered or locked for a synthetic event',async series=>{
 const db=fixture(series);
 for(const mode of ['simulation','provider-preview','provider-write'] as const)expect(await sandboxPickupEvent(db,storefront,scope.warehouseId,mode)).toBeNull();
 for(const lock of [false,true])expect(await activeEventPickupScope(db,lock)).toBeNull();
 const options=await new MarketSandboxService(db).pickupSettingsOptions();
 expect(options.stages).toEqual([]);
 const desk=new MarketDeskService(db);
 expect(await desk.eligibility(actor)).toEqual({enabled:false});
 expect((await desk.list(admin)).eventAvailable).toBe(false);
 const custody=new MarketCustodyService(db);
 expect(await custody.options(admin)).toEqual({stage:null,items:[],simulation:true});
 expect(db.stage.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({season:policy})}));
});
test.each([null,'RU'])('legacy and explicit Russian series %s keep event admission',async series=>{
 const db=fixture(series);
 for(const mode of ['simulation','provider-preview','provider-write'] as const)expect((await sandboxPickupEvent(db,storefront,scope.warehouseId,mode))?.id).toBe(scope.stageId);
 for(const lock of [false,true])expect((await activeEventPickupScope(db,lock))?.stageId).toBe(scope.stageId);
 expect((await new MarketSandboxService(db).pickupSettingsOptions()).stages).toHaveLength(1);
 const desk=new MarketDeskService(db);
 expect(await desk.eligibility(actor)).toEqual({enabled:true});
 expect((await desk.list(admin)).eventAvailable).toBe(true);
 expect(db.stage.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({season:policy})}));
});
