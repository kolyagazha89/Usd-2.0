import {
 countryAdminPolicyAllows,
 countryAdminPolicySnapshot,
} from './regional-country-admin-policy';
import {regionalStaffRoleAllows,regionalStaffRolePolicySnapshot} from './regional-staff-role-templates';

const partner={role:'PARTNER',countryCode:'KZ',seriesCode:'KZ',stageId:null} as const;
const country={kind:'NATIONAL',countryCode:'KZ',seriesCode:'KZ'} as const;
const season={...country,seasonId:'season-kz'} as const;
const stage={...season,hostCountryCode:'KZ',stageId:'stage-kz'} as const;
const judge={...partner,role:'JUDGE',stageId:'stage-kz'} as const;

describe('versioned country administrator policy (eligibility only)',()=>{
 it('permits direct administration in the assigned national series',()=>{
   for(const action of ['seasons.create','seasons.update','seasons.close','stages.create','judges.assign','tariffs.country.update','records.view','titles.assign','statistics.seriesView']) expect(countryAdminPolicyAllows(partner,['seasons.update','seasons.close','stages.create','titles.assign'].includes(action)?season:country,action)).toBe(true);
   for(const action of ['stages.update','stages.publish','stages.complete','stages.cancel','classes.stageConfigure','registrations.create','registrations.cancel','inspections.update','entryFees.collect','entryFees.refund','results.create','results.update','results.delete','results.publish','offline.export','offline.import']) expect(countryAdminPolicyAllows(partner,stage,action)).toBe(true);
 });
 it('does not make the assigned country administrator a global administrator',()=>{
   for(const action of ['siteSettings.update','cms.publish','countries.create','countries.activate','roles.update','users.update','users.delete','partners.assign','market.manage','infrastructure.deploy','*','__proto__','results.*']) expect(countryAdminPolicyAllows(partner,country,action)).toBe(false);
   for(const target of [{...stage,kind:'INTERNATIONAL'},{...stage,countryCode:'RU'},{...stage,seriesCode:'RU'},{...stage,hostCountryCode:'RU'},{...stage,hostCountryCode:null},{...stage,seriesCode:null},{...stage,seasonId:undefined}]) expect(countryAdminPolicyAllows(partner,target,'results.update')).toBe(false);
 });
 it('keeps judge rights separate; an exact-stage judge cannot select another stage or assign finance/roles',()=>{
   for(const action of ['registrations.view','registrations.create','inspections.update','results.create'])expect(countryAdminPolicyAllows(judge,stage,action)).toBe(true);
   for(const action of ['results.update','results.delete','stages.publish','entryFees.collect','tariffs.stage.update','judges.assign'])expect(countryAdminPolicyAllows(judge,stage,action)).toBe(false);
   expect(countryAdminPolicyAllows(judge,{...stage,stageId:'another'},'results.create')).toBe(false);
   expect(countryAdminPolicyAllows(judge,country,'stages.list')).toBe(false);
   expect(countryAdminPolicyAllows({...judge,stageId:null},country,'stages.list')).toBe(true);
 });
 it('requires explicit scope without host, legacy null, international or mixed identity inference',()=>{
   expect(countryAdminPolicyAllows(partner,stage,'stages.publish')).toBe(true);
   for(const t of [{...stage,hostCountryCode:undefined},{...stage,stageId:null},{...stage,seriesCode:'INT'},{...stage,kind:'INTERNATIONAL'}, {...stage,seasonId:''}])expect(countryAdminPolicyAllows(partner,t,'stages.publish')).toBe(false);
   expect(countryAdminPolicyAllows({...partner,stageId:'stage-kz'},stage,'stages.publish')).toBe(false);
   expect(countryAdminPolicyAllows({...partner,countryCode:'RU'},{...stage,countryCode:'RU',hostCountryCode:'RU'},'stages.publish')).toBe(false);
   expect(countryAdminPolicyAllows(partner,{...country,stageId:'stage-kz'},'tariffs.country.update')).toBe(false);
 });
 it('never invokes caller accessors/proxies and rejects unknown extra scope keys',()=>{
   let executions=0;
   const bad=Object.defineProperty({...partner},'role',{enumerable:true,get(){executions++;return 'PARTNER'}});
   const proxy=new Proxy(stage,{get(){executions++;throw new Error('trap')},getPrototypeOf(){executions++;throw new Error('trap')}});
   expect(countryAdminPolicyAllows(bad,stage,'stages.publish')).toBe(false);
   expect(countryAdminPolicyAllows(partner,proxy,'stages.publish')).toBe(false);
   expect(countryAdminPolicyAllows({...partner,globalAuthority:true},stage,'stages.publish')).toBe(false);
   expect(executions).toBe(0);
 });
 it('uses a distinct version; does not silently reinterpret historical planning receipts',()=>{
   expect(countryAdminPolicySnapshot('PARTNER').version).toBe('COUNTRY_ADMIN_V2');
   expect(countryAdminPolicySnapshot('PARTNER').operations).not.toContainEqual({operation:'siteSettings.update',target:'series'});
   expect(countryAdminPolicyAllows(partner,stage,'stages.publish')).toBe(true);
   expect(regionalStaffRoleAllows(partner,stage,'stages.publish')).toBe(false);
   expect(regionalStaffRolePolicySnapshot('PARTNER').some(x=>x.operation==='stages.publish')).toBe(false);
   const p=countryAdminPolicySnapshot('PARTNER');
   p.operations.length=0;
   expect(countryAdminPolicySnapshot('PARTNER').operations.length).toBeGreaterThan(30);
 });
});
