import {parseHostReport} from './host-report';
describe('sanitized host report',()=>{
 const now=Date.parse('2026-12-06T12:00:00Z');
 const value={version:1,sampledAt:new Date(now).toISOString(),disks:[{name:'Ubuntu',total:1000,available:300}],services:[{name:'db',cpuPercent:12,memoryUsed:100,memoryLimit:200,state:'running',restarts:0}],backup:{completedAt:'2026-12-05T12:00:00Z',revision:'a'.repeat(40)},secret:'do-not-return'};
 it('returns only allowlisted sanitized data',()=>{
  const result=parseHostReport(JSON.stringify(value),now)!;
  expect(result.disks[0].used).toBe(700);expect(result.backup?.completedAt).toBe(value.backup.completedAt);
  expect(JSON.stringify(result)).not.toContain('do-not-return');
 });
 it('rejects stale, future and malformed reports',()=>{
  expect(parseHostReport(JSON.stringify(value),now+180001)).toBeNull();
  expect(parseHostReport(JSON.stringify(value),now-60001)).toBeNull();
  expect(parseHostReport(JSON.stringify({...value,disks:[{name:'Ubuntu',total:100,available:200}]}),now)).toBeNull();
 });
});