import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { ParticipantsService } from './participants.service';
import { InspectionsService } from '../inspections/inspections.service';

describe('permanent USD ID security and stage resolution', () => {
 const prisma: any = {
  user: { findUnique: jest.fn() },
  stage:{findUnique:jest.fn().mockResolvedValue({id:'stage-1'})},
  participant: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
  auditLog: { create: jest.fn() },
  siteSettings: { findUnique: jest.fn() },
  $transaction: jest.fn(),
 };
 const actor: any = { user: { sub: 'user-1', role: 'PARTICIPANT' } };
 beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation(async (callback: any) => callback(prisma));
  prisma.auditLog.create.mockResolvedValue({ id: 'audit' });
  prisma.user.findUnique.mockResolvedValue({ id: 'user-1', participantId: 'p1', role: 'PARTICIPANT', customRoleId: null, isActive: true });
  prisma.siteSettings.findUnique.mockResolvedValue({legal:{legalApproved:true,legalVersion:'1',
   documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-qr',
    url:'https://example.org/qr-profile.docx'}}}});
 });

 it('never mints or rotates a second permanent identity on an offline venue',async()=>{
  const prior=process.env.USD_VENUE_LAN_MODE;
  try {
   process.env.USD_VENUE_LAN_MODE='true';
   const service=new ParticipantsService(prisma);
   for(const action of [()=>service.getMyUsdId(actor),()=>service.rotateMyUsdId(actor)]){
    await expect(action()).rejects.toMatchObject({response:{code:'USD_ID_CENTRAL_ONLY'}});
   }
   expect(prisma.participant.findUnique).not.toHaveBeenCalled();
   expect(prisma.participant.updateMany).not.toHaveBeenCalled();
   expect(prisma.participant.update).not.toHaveBeenCalled();
   expect(prisma.$transaction).not.toHaveBeenCalled();
  } finally {if(prior===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=prior}
 });

 it('issues a random opaque token once for an existing historical profile', async () => {
  prisma.participant.findUnique.mockResolvedValue({ usdIdToken: null });
  prisma.participant.updateMany.mockResolvedValue({ count: 1 });
  prisma.participant.findUniqueOrThrow.mockResolvedValue({ usdIdToken: 'a'.repeat(48) });
  const result = await new ParticipantsService(prisma).getMyUsdId(actor);
  expect(result.path).toBe('/usd-id/' + 'a'.repeat(48));
  const write = prisma.participant.updateMany.mock.calls[0][0] as any;
  expect(write.where).toEqual({ id: 'p1', usdIdToken: null });
  expect(write.data.usdIdToken).toMatch(/^[a-f0-9]{48}$/);
  expect(write.data.usdIdToken).not.toBe('p1');
 });

 it('does not rotate an already provisioned ID on a normal read', async () => {
  prisma.participant.findUnique.mockResolvedValue({ usdIdToken: 'b'.repeat(48) });
  prisma.participant.findUniqueOrThrow.mockResolvedValue({ usdIdToken: 'b'.repeat(48) });
  await new ParticipantsService(prisma).getMyUsdId(actor);
  expect(prisma.participant.updateMany).not.toHaveBeenCalled();
 });

 it('rotates only the authenticated participant token, invalidating old QR', async () => {
  prisma.participant.update.mockResolvedValue({ usdIdToken: 'c'.repeat(48) });
  const result = await new ParticipantsService(prisma).rotateMyUsdId(actor);
  expect(result.token).toBe('c'.repeat(48));
  const update = prisma.participant.update.mock.calls[0][0] as any;
  expect(update.where).toEqual({ id: 'p1' });
  expect(update.data.usdIdToken).toMatch(/^[a-f0-9]{48}$/);
  const audit = prisma.auditLog.create.mock.calls[0][0] as any;
  expect(audit.data).toEqual({ userId: 'user-1', action: 'USD_ID_ROTATED', entity: 'Participant', entityId: 'p1' });
  expect(JSON.stringify(audit)).not.toContain(update.data.usdIdToken);
 });

 it('staff QR lookup is stage-scoped and never selects phone, email or birth date', async () => {
  prisma.participant.findUnique.mockResolvedValue({ id: 'p1', firstName: 'Иван', lastName: 'Иванов', registrations: [] });
  const result = await new InspectionsService(prisma).resolveUsdId('d'.repeat(48), 'stage-1');
  expect(result.id).toBe('p1');
  const query = prisma.participant.findUnique.mock.calls[0][0] as any;
  expect(query.where).toEqual({ usdIdToken: 'd'.repeat(48) });
  expect(query.select).not.toHaveProperty('phone');
  expect(query.select).not.toHaveProperty('user');
  expect(query.select).not.toHaveProperty('birthDate');
  expect(query.select.registrations.where).toEqual({ status: 'ACTIVE', stage: { isDeleted: false }, stageId: 'stage-1',AND:[{stage:{season:{OR:[{seriesCode:'RU'},{seriesCode:null}]}}}] });
 });

 it('resolves archived permanent QR to the canonical participant and their stage registrations',async()=>{
  prisma.participant.findUnique
   .mockResolvedValueOnce({id:'archived',mergeAsSource:{targetId:'canonical'},registrations:[]})
   .mockResolvedValueOnce({id:'canonical',mergeAsSource:null,registrations:[{id:'existing-reg'}]});
  const found=await new InspectionsService(prisma).resolveUsdId('a'.repeat(48),'stage-1');
  expect(found.id).toBe('canonical');
  expect(found.registrations).toEqual([{id:'existing-reg',stageInspection:null}]);
  expect(found).not.toHaveProperty('mergeAsSource');
  expect(prisma.participant.findUnique.mock.calls[1][0].where).toEqual({id:'canonical'});
 });

 it('does not reveal a private profile from a valid USD ID token', async () => {
  prisma.participant.findUnique.mockResolvedValue({ id: 'p1', isPublic: false });
  await expect(new ParticipantsService(prisma).findPublicByUsdId('e'.repeat(48))).rejects.toBeInstanceOf(NotFoundException);
  expect(prisma.participant.findUnique).toHaveBeenCalledTimes(1);
 });

 it('uses existing public profile redaction for an open USD ID', async () => {
  prisma.participant.findUnique.mockResolvedValueOnce({ id: 'p1', isPublic: true }).mockResolvedValueOnce({
   id:'p1',isPublic:true,registrations:[],cars:[],
   publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-qr',
   publicationConsent:{identity:true,city:true,team:true,results:true,car:true,profilePhoto:true,carPhoto:true,eventPhoto:false,promotionPhoto:false},
  });
  const profile = await new ParticipantsService(prisma).findPublicByUsdId('f'.repeat(48));
  expect(profile.id).toBe('p1');
  const publicQuery = prisma.participant.findUnique.mock.calls[1][0] as any;
  expect(publicQuery.select).not.toHaveProperty('phone');
  expect(publicQuery.select).not.toHaveProperty('usdIdToken');
 });

 it('does not query the database for a malformed QR token', async () => {
  await expect(new InspectionsService(prisma).resolveUsdId('not-a-token')).rejects.toBeInstanceOf(NotFoundException);
  expect(prisma.participant.findUnique).not.toHaveBeenCalled();
 });
});
