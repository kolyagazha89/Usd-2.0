import { jest } from '@jest/globals';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';

describe('login verification privacy', () => {
  const email = 'driver@example.com';
  const correctPassword = 'correct-password-long';
  let hash: string, account: any, db: any, service: AuthService;

  beforeAll(async () => { hash = await bcrypt.hash(correctPassword, 4); });
  beforeEach(() => {
    account = {
      id: 'synthetic-user', email, passwordHash: hash, isActive: true,
      emailVerifiedAt: null, role: 'PARTICIPANT', sportAuthorityMode:'LEGACY_RU',customRole: null,
    };
    db = {
      user: { findUnique: jest.fn(async () => account) },
      refreshSession: { create: jest.fn(async () => ({})) },
      $queryRaw: jest.fn(async (_sql:unknown,id:string)=>[{id}]),
      $transaction:jest.fn(async(fn:any)=>fn(db)),
    };
    service = new AuthService(db, {} as never, {} as never);
  });

  it('login never emits global staff authority for scoped users',async()=>{
    account.emailVerifiedAt=new Date();account.sportAuthorityMode='SCOPED';
    account.role='ADMIN';account.customRoleId='global';account.customRole={id:'global'};
    const signer=jest.fn<(...args:unknown[])=>Promise<string>>().mockResolvedValue('synthetic-access');
    service=new AuthService(db,{signAsync:signer} as never,{} as never);
    const result=await service.login(email,correctPassword);
    expect(result.user).toMatchObject({role:'PARTICIPANT',customRoleId:null,customRole:null,sportAuthorityMode:'SCOPED'});
    expect(signer).toHaveBeenCalledWith(expect.objectContaining({role:'PARTICIPANT'}),expect.any(Object));
  });

  it('fresh locked login observes authority or credential changes instead of issuing a stale family',async()=>{
    account.emailVerifiedAt=new Date();const before={...account,role:'ADMIN'};db.user.findUnique.mockImplementationOnce(async()=>before);account.role='PARTICIPANT';
    const signer=jest.fn<(...args:unknown[])=>Promise<string>>().mockResolvedValue('synthetic-access');service=new AuthService(db,{signAsync:signer} as never,{} as never);
    expect((await service.login(email,correctPassword)).user.role).toBe('PARTICIPANT');expect(db.$queryRaw.mock.calls[0][0].join('')).toContain('FOR SHARE');
    expect(signer).toHaveBeenCalledWith(expect.objectContaining({role:'PARTICIPANT'}),expect.any(Object));db.refreshSession.create.mockClear();
    db.user.findUnique.mockImplementationOnce(async()=>before);account.isActive=false;await expect(service.login(email,correctPassword)).rejects.toThrow('Неверный email или пароль');expect(db.refreshSession.create).not.toHaveBeenCalled();
  });

  it('does not reveal that an unverified account exists when password is wrong', async () => {
    await expect(service.login(' DRIVER@example.com ', 'not-the-password')).rejects.toThrow('Неверный email или пароль');
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { email }, include: expect.any(Object) });
    expect(db.refreshSession.create).not.toHaveBeenCalled();
  });

  it('only tells the owner to verify email after a valid password', async () => {
    await expect(service.login(email, correctPassword)).rejects.toThrow('Email не подтверждён');
    expect(db.refreshSession.create).not.toHaveBeenCalled();
  });

  it('uses the same generic error for an unknown account and invalid password', async () => {
    account = null;
    await expect(service.login(email, 'not-the-password')).rejects.toThrow('Неверный email или пароль');
    expect(db.refreshSession.create).not.toHaveBeenCalled();
  });

  it('does not disclose verified account state on an invalid password', async () => {
    account.emailVerifiedAt = new Date();
    await expect(service.login(email, 'not-the-password')).rejects.toThrow('Неверный email или пароль');
    expect(db.refreshSession.create).not.toHaveBeenCalled();
  });
  it('limits attempts against one account even when source IP changes', async () => {
    for (let i = 0; i < 5; i++) {
      await expect(service.login(email, 'not-the-password', undefined, '192.0.2.' + i)).rejects.toThrow('Неверный email или пароль');
    }
    await expect(service.login(' DRIVER@example.com ', correctPassword, undefined, '192.0.2.99')).rejects.toMatchObject({status: 429});
    expect(db.refreshSession.create).not.toHaveBeenCalled();
  });

});
