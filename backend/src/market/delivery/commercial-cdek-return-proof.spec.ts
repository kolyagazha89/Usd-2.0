import { verifyLinkedCdekReturn } from './cdek-live-shipment';
const directId='78ec788b-47ff-4873-8997-32100f8add00',reverseId='abec788b-47ff-4873-8997-32100f8add00';
const directTracking='1000021222',tracking='2000021222';
const sourceAt=Date.parse('2026-12-26T01:00:00Z'),now=sourceAt+60000;
const original=[{ number:'USD1',items:[{ware_key:'UNIT1',amount:1}] },{ number:'USD2',items:[{ware_key:'UNIT1',amount:1}] }];
const relation={uuid:reverseId,cdek_number:tracking,type:'return_order'};
const item=(n:number)=>({ware_key:'UNIT1',amount:1,return_item_detail:{direct_order_uuid:directId,direct_package_number:'USD'+n}});
const reverse=(overrides:Record<string,unknown>={},related=[{type:'client_direct_order',uuid:directId,cdek_number:directTracking}])=>({
 entity:{uuid:reverseId,cdek_number:tracking,type:1,is_client_return:true,is_return:false,is_reverse:false,delivery_point:'ORG1',
  statuses:[{code:'DELIVERED',date_time:new Date(sourceAt+30000).toISOString()}],
  packages:[{number:'R1',items:[item(1)]}],...overrides},
 requests:[{type:'GET',state:'SUCCESSFUL',errors:[]}],related_entities:related,
});
const claim={directId,directTracking,tracking,reverseId,sourceAt,sourceState:'DELIVERED' as const,destinationPoint:'ORG1',original};
describe('authenticated CDEK reverse order evidence',()=>{
 it('binds original UUID, reverse UUID, track, returned items and receiving location before producing a quantity',()=>{
  expect(verifyLinkedCdekReturn(reverse(),claim,now)).toMatchObject({reverseId,tracking,kind:'CUSTOMER_RETURN',quantities:[{sku:'UNIT1',quantity:1}]});
 });
 it('does not treat a merely unaccepted, swapped, unrelated or ambiguous parcel as physical return evidence',()=>{
  for(const payload of [
   reverse({delivery_point:'OTHER'}),reverse({is_client_return:false}),reverse({statuses:[{code:'ACCEPTED_AT_PICK_UP_POINT',date_time:new Date(now).toISOString()}]}),
   reverse({packages:[{number:'R1',items:[item(1),item(1)]}]}),
   reverse({packages:[{number:'R1',items:[{...item(1),amount:2}]}]}),
   reverse({packages:[{number:'R1',items:[item(3)]}]}),
   reverse({},[{...relation,type:'client_direct_order'}]),
   reverse({},[]),
  ])expect(()=>verifyLinkedCdekReturn(payload,claim,now)).toThrow();
 });
 it('requires every original parcel for a carrier refusal, never reclassifies a partial as all returned',()=>{
  const back=[{type:'direct_order',uuid:directId,cdek_number:directTracking}];
  const refused={...claim,sourceState:'NOT_DELIVERED' as const};
  const traits={is_client_return:false,is_return:true};
  expect(()=>verifyLinkedCdekReturn(reverse(traits,back),refused,now)).toThrow();
  expect(verifyLinkedCdekReturn(reverse({...traits,packages:[{number:'R1',items:[item(1),item(2)]}]},back),refused,now))
   .toMatchObject({kind:'REFUSAL_RETURN',quantities:[{sku:'UNIT1',quantity:2}]});
 });
});
