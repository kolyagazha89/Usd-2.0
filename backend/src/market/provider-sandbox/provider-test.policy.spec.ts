import {providerTestEnabled,testReturnOrigin} from './provider-test.policy';
const synthetic={USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true',USD_MARKET_YOOKASSA_TEST_ENABLED:'true'};
test('provider capability is absent from ordinary and venue/production runtimes',()=>{
 expect(providerTestEnabled(synthetic)).toBe(true);expect(providerTestEnabled({})).toBe(false);
 for(const field of Object.keys(synthetic))expect(providerTestEnabled({...synthetic,[field]:'false'})).toBe(false);
 expect(providerTestEnabled({...synthetic,NODE_ENV:'production'})).toBe(false);expect(providerTestEnabled({...synthetic,USD_VENUE_LAN_MODE:'true'})).toBe(false);
});
test('return origin must exactly match a separately allowlisted HTTPS test origin; even allowlisted production USD is denied',()=>{
 const allows=(url:string,cors=url)=>testReturnOrigin({USD_YK_TEST_RETURN_ORIGIN:url,CORS_ORIGINS:cors});
 expect(allows('https://usd-qa.example.test/','https://other.invalid, https://usd-qa.example.test')).toBe('https://usd-qa.example.test');
 for(const url of ['http://usd-qa.example.test','https://user@usd-qa.example.test','https://usd-qa.example.test/other','https://usd-qa.example.test/?url=x','https://usd-qa.example.test/#test','https://usd-russia.ru','https://app.usd-russia.ru','https://app.usd-russia.ru.','https://market.usd-russia.ru'])expect(allows(url)).toBe(null);
 expect(allows('https://usd-qa.example.test','https://other.invalid')).toBe(null);
});
