import {perCoreCpu,parseMemoryStat} from './resource-metrics';
describe('extended kernel counters',()=>{
 it('matches cores by CPU ID and does not fabricate a percentage for a new core',()=>{
  expect(perCoreCpu('cpu0 10 0 10 80\ncpu1 10 0 10 80','cpu1 20 0 20 160\ncpu0 20 0 20 90\ncpu2 1 0 0 1')).toEqual([{id:0,percent:66.7},{id:1,percent:20},{id:2,percent:null}]);
 });
 it('separates anonymous, file cache and kernel memory without forcing equality to RSS',()=>{
  expect(parseMemoryStat('anon 100\nfile 50\nkernel 20\ninactive_file 25')).toEqual({anon:100,file:50,kernel:20,inactiveFile:25});
  expect(parseMemoryStat('bad')).toBeNull();
 });
});