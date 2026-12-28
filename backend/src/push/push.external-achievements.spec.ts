import { jest } from '@jest/globals';
import { PushService } from './push.service';
import { safePushPath } from './push-endpoint';

const backlog = 'external-achievement-backlog:v1';
const category = 'externalAchievements';
const path = '/admin/external-achievements';
const id = 'a4d619db-c708-4c28-9c38-458e34493141';

function fixture() {
  const cutoff = new Date(Date.now() - 15000);
  const old = new Date(cutoff.getTime() - 100 * 86400000);
  const recent = new Date(cutoff.getTime() + 5000);
  const messages = new Map<string, any>();
  const pending = [{ id, submittedAt: old, status: 'PENDING', revision: 1 }];
  const current = ({ where }: any) => pending.filter(row =>
    row.status === where.status &&
    (!where.id || row.id === where.id) &&
    (!where.submittedAt?.gt || row.submittedAt > where.submittedAt.gt) &&
    (!where.submittedAt?.gte || row.submittedAt >= where.submittedAt.gte) &&
    (!where.submittedAt?.lte || row.submittedAt <= where.submittedAt.lte) &&
    (!(where.submittedAt instanceof Date) || +row.submittedAt === +where.submittedAt));
  const recipient = { userId: 'admin', announcements: true,
    user: { role: 'ADMIN', isActive: true, emailVerifiedAt: new Date() as Date | null } };
  const template = { key: 'externalAchievementRequest', enabled: true, title: 'Проверка', body: 'Откройте очередь.' };
  const db: any = {
    siteSettings: { findUnique: async () => ({ registration: { pushTemplates: [template] } }) },
    externalAchievement: {
      findFirst: jest.fn(async (args: any) => current(args)[0] ?? null),
      findMany: jest.fn(async (args: any) => current(args)),
    },
    pushSubscription: {
      findMany: jest.fn(async () => [{ id: 'device' }]),
      findUnique: async () => recipient,
    },
    pushMessage: {
      findMany: jest.fn(async () => [...messages.values()]),
      findUnique: jest.fn(async ({ where }: any) => messages.get(where.eventKey)),
      create: jest.fn(async ({ data }: any) => {
        const row = { ...data, id: 'message-' + messages.size, createdAt: cutoff };
        messages.set(data.eventKey, row);
        return row;
      }),
    },
    pushDelivery: {
      findMany: async () => [...messages.values()].flatMap(message => message.deliveries.create.map(() =>
        ({ id: 'delivery-' + message.id, status: 'PENDING', attempts: 0, subscriptionId: 'device', message }))),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };
  db.$transaction = async (fn: any) => fn(db);
  const transport: any = { configured: () => true, send: jest.fn(async () => 201) };
  const service = new PushService(db, transport, {} as any);
  return { db, service, transport, messages, pending, cutoff, old, recent, recipient, template };
}

describe('external achievement moderation PUSH', () => {
  it('covers the whole outstanding queue once, without private evidence or athlete data', async () => {
    const { db, service, messages, pending, transport } = fixture();
    pending.push({ ...pending[0], id: 'another' });
    await service.scheduleExternalAchievements();
    await service.scheduleExternalAchievements();
    expect([...messages.keys()]).toEqual([backlog]);
    expect(db.pushSubscription.findMany).toHaveBeenCalledWith({
      where: { announcements: true, user: { isActive: true, emailVerifiedAt: { not: null }, role: 'ADMIN' } },
      select: { id: true },
    });
    await service.processQueue();
    expect(transport.send).toHaveBeenCalledTimes(1);
    expect(transport.send).toHaveBeenCalledWith(expect.anything(), {
      title: 'Проверка', body: 'Откройте очередь.', path, tag: 'message-0',
    });
    expect(() => safePushPath(path)).toThrow();
  });

  it('does not stamp the backlog when empty, opted out or disabled', async () => {
    const { db, service, template, pending, messages, transport } = fixture();
    transport.configured = () => false;
    await service.scheduleExternalAchievements();
    expect(db.externalAchievement.findFirst).not.toHaveBeenCalled();
    transport.configured = () => true;
    pending[0].status = 'APPROVED';
    await service.scheduleExternalAchievements();
    pending[0].status = 'PENDING';
    template.enabled = false;
    await service.scheduleExternalAchievements();
    template.enabled = true;
    db.pushSubscription.findMany.mockResolvedValueOnce([]);
    await service.scheduleExternalAchievements();
    expect(messages.size).toBe(0);
    await service.processQueue();
    expect(transport.send).not.toHaveBeenCalled();
    await service.scheduleExternalAchievements();
    expect(messages.size).toBe(1);
  });

  it('uses the submission timestamp, not visibility revisions; drops the obsolete digest', async () => {
    const { db, service, messages, pending, transport, recent } = fixture();
    await service.scheduleExternalAchievements();
    pending[0].submittedAt = recent;
    await service.scheduleExternalAchievements();
    pending[0].revision++;
    await service.scheduleExternalAchievements();
    expect([...messages.keys()]).toEqual([backlog, 'external-achievement-request:' + id + ':' + +recent]);
    expect([...messages.values()][1]).toMatchObject({ category, path });
    expect(db.externalAchievement.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'PENDING' }), select: { id: true, submittedAt: true },
    }));
    await service.processQueue();
    expect(transport.send).toHaveBeenCalledTimes(1);
    expect(transport.send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ tag: 'message-1', path }));
  });

  it.each(['APPROVED', 'REJECTED', 'REVOKED', 'removed', 'resubmitted', 'JUDGE', 'PARTICIPANT', 'disabled', 'unverified', 'opted-out', 'template-off'])(
    'does not dispatch stale or unauthorized deliveries: %s', async state => {
      const { service, pending, recent, recipient, transport, template, db } = fixture();
      await service.scheduleExternalAchievements();
      pending[0].submittedAt = recent;
      await service.scheduleExternalAchievements();
      if (state === 'resubmitted') pending[0].submittedAt = new Date(+recent + 1);
      else if (state === 'removed') pending.length = 0;
      else if (state === 'disabled') recipient.user.isActive = false;
      else if (state === 'unverified') recipient.user.emailVerifiedAt = null;
      else if (state === 'opted-out') recipient.announcements = false;
      else if (state === 'template-off') template.enabled = false;
      else if (state === 'JUDGE' || state === 'PARTICIPANT') recipient.user.role = state;
      else pending[0].status = state;
      await service.processQueue();
      expect(transport.send).not.toHaveBeenCalled();
      expect(db.pushDelivery.updateMany.mock.calls.filter(([call]: any[]) => call.data.status==='SKIPPED')).toHaveLength(2);
      expect(db.pushDelivery.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ status: 'SKIPPED' }),
      }));
    });

  it('only includes this category in the device owner’s admin history', async () => {
    const { db, service } = fixture();
    db.pushMessage.findMany = jest.fn(async () => []);
    await service.history('owner', false);
    await service.history('owner', true);
    expect(db.pushMessage.findMany.mock.calls[0][0].where.category.in).not.toContain(category);
    expect(db.pushMessage.findMany.mock.calls[1][0].where.category.in).toContain(category);
  });
});
