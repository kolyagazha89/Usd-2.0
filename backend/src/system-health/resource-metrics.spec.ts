import {cpuBusyPercent,parseHostMemory,containerMemory,containerCpuPercent} from './resource-metrics';
describe('resource metric scopes',()=>{
 it('uses MemAvailable instead of counting reclaimable cache as occupied',()=>{
  expect(parseHostMemory('MemTotal: 8192000 kB\nMemFree: 100000 kB\nMemAvailable: 4096000 kB\n')).toEqual({total:8388608000,available:4194304000,used:4194304000});
  expect(parseHostMemory('MemTotal: 100 kB\nMemFree: 20 kB')).toBeNull();
 });
 it('measures CPU from counter deltas, not load average or cumulative utilization',()=>{
  expect(cpuBusyPercent('cpu 100 0 100 800 0 0 0 0','cpu 120 0 130 850 0 0 0 0')).toBe(50);
  expect(cpuBusyPercent('cpu 100 0 100 800','cpu 100 0 100 800')).toBeNull();
 });
 it('does not present an unlimited container as a fixed RAM limit',()=>{
  expect(containerMemory('256','1024')).toEqual({used:256,limit:1024,remaining:768});
  expect(containerMemory('256','max')).toEqual({used:256,limit:null,remaining:null});
  expect(containerMemory('bad','1024')).toBeNull();
  expect(containerCpuPercent(100000,500000,1000,2)).toBe(20);
 });
});