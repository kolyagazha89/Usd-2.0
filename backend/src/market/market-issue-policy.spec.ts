import {chooseIssueQuantities,generateIssuePin,issuePinDigest,issuePinMatches,issueEligibility} from './market-issue-policy';

test('order pickup codes are independent of USD identity and bound to the order',()=>{
 const pin=generateIssuePin();
 expect(pin).toMatch(/^\d{10}$/);
 const salt='my-random-salt';
 const digest=issuePinDigest('order-a',salt,pin);
 expect(issuePinMatches(digest,'order-a',salt,pin)).toBe(true);
 expect(issuePinMatches(digest,'order-b',salt,pin)).toBe(false);
 expect(issuePinMatches(digest,'order-a','other-salt',pin)).toBe(false);
 expect(issuePinMatches(digest,'order-a',salt,'https://usd-russia.ru/usd-id/asdf')).toBe(false);
});
test('only test-paid orders at their assigned pickup location can be issued',()=>{
 const order={state:'TEST_PAID',warehouseId:'w',checkout:{warehouseId:'w',method:'EVENT',eventId:'stage-id'}};
 expect(issueEligibility(order,'stage-id')).toBe(true);
 expect(issueEligibility(order,'different')).toBe(false);
 expect(issueEligibility({...order,state:'HELD'},'stage-id')).toBe(false);
 expect(issueEligibility({...order,checkout:{...order.checkout,method:'COURIER'}},'stage-id')).toBe(false);
 expect(issueEligibility({...order,checkout:{...order.checkout,warehouseId:'bad'}},'stage-id')).toBe(false);
 expect(issueEligibility({...order,checkout:{...order.checkout,method:'PICKUP',eventId:null}},null)).toBe(true);
});

test('partial issue preserves unselected quantities and rejects unknown, duplicate or excessive lines',()=>{
 const lines=[{id:'one',quantity:5,issuedQuantity:2},{id:'two',quantity:1,issuedQuantity:1},{id:'three',quantity:1,issuedQuantity:0}];
 expect(chooseIssueQuantities(lines,[{lineId:'one',quantity:1}])).toMatchObject({complete:false,selected:[{id:'one',selectedQuantity:1}]});
 expect(chooseIssueQuantities(lines).complete).toBe(true);
 expect(()=>chooseIssueQuantities(lines,[])).toThrow();
 expect(()=>chooseIssueQuantities(lines,[{lineId:'one',quantity:4}])).toThrow();
 expect(()=>chooseIssueQuantities(lines,[{lineId:'two',quantity:1}])).toThrow();
 expect(()=>chooseIssueQuantities(lines,[{lineId:'one',quantity:1},{lineId:'one',quantity:1}])).toThrow();
 expect(()=>chooseIssueQuantities(lines,[{lineId:'unknown',quantity:1}])).toThrow();
});
