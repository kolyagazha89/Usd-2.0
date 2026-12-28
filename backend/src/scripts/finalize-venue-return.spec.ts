import {describe,expect,it,jest} from '@jest/globals';
import {retryVenueRecordTransaction} from './finalize-venue-return';

describe('isolated venue derived-record transaction retry',()=>{
 it('restarts rolled-back P2034 transactions, then returns the committed result',async()=>{
  const work=jest.fn<()=>Promise<string>>().mockRejectedValueOnce(Object.assign(Error('aborted'),{code:'P2034'})).mockResolvedValue('committed');
  await expect(retryVenueRecordTransaction(work)).resolves.toBe('committed');
  expect(work).toHaveBeenCalledTimes(2);
 });
 it.each(['23505','P2010','ECONNRESET','UNKNOWN'])('never retries %s or uncertain commit',async code=>{
  const work=jest.fn<()=>Promise<string>>().mockRejectedValue(Object.assign(Error('failure'),{code}));
  await expect(retryVenueRecordTransaction(work)).rejects.toMatchObject({code});
  expect(work).toHaveBeenCalledTimes(1);
 });
 it('bounds contention to three attempts',async()=>{
  const work=jest.fn<()=>Promise<string>>().mockRejectedValue(Object.assign(Error('aborted'),{code:'P2034'}));
  await expect(retryVenueRecordTransaction(work)).rejects.toMatchObject({code:'P2034'});
  expect(work).toHaveBeenCalledTimes(3);
 });
});
