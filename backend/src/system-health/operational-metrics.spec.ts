import {OperationalMetrics} from './operational-metrics';
describe('bounded operational telemetry',()=>{
 it('counts completed HTTP requests, separates errors and estimates p95 from fixed buckets',()=>{
  const m=new OperationalMetrics(0);
  m.record(200,20,'person-a',1000);m.record(500,1200,'person-b',2000);m.record(429,10,'person-a',3000);
  const x=m.summary(4000);
  expect(x.requests).toBe(3);expect(x.serverErrors).toBe(1);expect(x.rateLimited).toBe(1);expect(x.activeAccounts).toBe(1);expect(x.p95Ms).toBe(2000);
  expect(JSON.stringify(x)).not.toContain('person-a');
  expect(m.summary(400000).activeAccounts).toBe(0);
 });
 it('keeps bounded samples and reports gaps instead of inventing missing history',()=>{
  const m=new OperationalMetrics(0);
  for(let i=0;i<10100;i++)m.sample({at:i*60000,cpu:i%100,ram:50,apiRam:25});
  const h=m.history(10100*60000,10080);
  expect(h.length).toBeLessThanOrEqual(10080);expect(h[0].at).toBeGreaterThanOrEqual(20*60000);
 });
 it('marks an observed idle minute as zero and unavailable minutes as missing',()=>{
  const m=new OperationalMetrics(0);m.sample({at:120000,cpu:1,ram:50,apiRam:25});
  const result=m.chart(3,180000).points;
  expect(result.find(p=>p.at===120000)?.requests).toBe(0);
  expect(result.find(p=>p.at===180000)?.requests).toBeNull();
 });
 it('does not count the same account twice or include failed authentication',()=>{
  const m=new OperationalMetrics(0);
  m.record(401,2,'a',1);m.record(200,3,'b',2);m.record(200,4,'b',3);
  m.record(500,5,'c',4);m.record(429,6,'d',5);m.record(204,7,'e',6);m.record(200,8,undefined,7);
  expect(m.summary(8).activeAccounts).toBe(2);
  expect(m.summary(300003).activeAccounts).toBe(1);
  expect(m.summary(300006).activeAccounts).toBe(0);
 });
});