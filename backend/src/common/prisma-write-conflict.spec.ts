import {isPrismaWriteConflict} from './prisma-write-conflict';
describe('Prisma write conflict classification',()=>{
  it('accepts known request and the real driver-adapter error shape',()=>{
    expect(isPrismaWriteConflict({code:'P2034'})).toBe(true);
    expect(isPrismaWriteConflict(Object.assign(new Error('TransactionWriteConflict'),{name:'DriverAdapterError',cause:{kind:'TransactionWriteConflict'}}))).toBe(true);
  });
  it('recognizes Prisma 7 raw query serialization and deadlock failures by SQLSTATE only',()=>{
    for(const code of ['40001','40P01']){
      expect(isPrismaWriteConflict({code:'P2010',meta:{code}})).toBe(true);
      expect(isPrismaWriteConflict({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:code,kind:'TransactionWriteConflict'}}}})).toBe(true);
    }
    for(const code of ['55P03','42501','23505','57014']){
      expect(isPrismaWriteConflict({code:'P2010',meta:{code}})).toBe(false);
      expect(isPrismaWriteConflict({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:code,kind:'TransactionWriteConflict'}}}})).toBe(false);
    }
  });
  it('does not absorb unrelated errors, arbitrary messages, or naked cause fields',()=>{
    for(const error of [undefined,null,'P2034',{code:'P2028'},new Error('TransactionWriteConflict'),{name:'DriverAdapterError',cause:{kind:'TransactionWriteConflict'}},Object.assign(new Error('other'),{name:'DriverAdapterError',cause:{kind:'DatabaseAccessDenied'}})])
      expect(isPrismaWriteConflict(error)).toBe(false);
  });
});
