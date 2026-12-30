import { AdminDeletionService } from './admin-deletion.service';
import { Prisma } from '../generated/prisma/client';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
describe('admin permanent deletion boundary', () => {
  const request = (role: string) =>
    ({
      user: { sub: 'actor', role, customRoleId: 'all-permissions' },
    }) as AuthenticatedRequest;
  const setup = (
    actor: any = { id: 'actor', role: 'ADMIN', isActive: true },
  ) => {
    let transactions = 0;
    const tx = { user: { findUnique: async () => actor } };
    const db = {
      $transaction: async (fn: any) => {
        transactions++;
        return fn(tx);
      },
    };
    return {
      service: new AdminDeletionService(
        db as any,
        {} as any,
        {} as any,
        {} as any,
      ),
      count: () => transactions,
    };
  };
  it('rejects unknown entity types before querying the database', async () => {
    const { service, count } = setup();
    await expect(
      service.preview('database', 'any', request('ADMIN')),
    ).rejects.toThrow('Неизвестный');
    expect(count()).toBe(0);
  });
  it('does not allow a delegated permission matrix to grant permanent deletion', async () => {
    const { service } = setup();
    await expect(
      service.preview('participant', 'any', request('PARTICIPANT')),
    ).rejects.toThrow('только ADMIN');
  });
  it.each([
    { role: 'PARTICIPANT', isActive: true },
    { role: 'ADMIN', isActive: false },
    null,
  ])(
    'checks current account state independently of the token: %j',
    async (actor) => {
      const { service } = setup(actor);
      await expect(
        service.preview('user', 'any', request('ADMIN')),
      ).rejects.toThrow('активному ADMIN');
    },
  );
  it('reports a stage-level foreign key conflict without sending ADMIN to profile links', async () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      'Foreign key constraint',
      { code: 'P2003', clientVersion: '7.0.0' },
    );
    const db = { $transaction: async () => { throw error; } };
    const service = new AdminDeletionService(
      db as any,
      {} as any,
      {} as any,
      {} as any,
    );
    await expect(
      service.remove(
        'stage', 'stage-id',
        { confirmation: 'test stage', fingerprint: 'stale' },
        request('ADMIN'),
      ),
    ).rejects.toThrow('связанные данные этапа');
  });
  it('takes all affected ranking locks in stable order before deleting any row', async () => {
    const order: string[] = [];
    const stop = new Error('test stops at first mutation');
    const tx = {
      $executeRaw: async () => {},
      entryFeeParticipationCycle:{findFirst:async()=>null},
      record: { deleteMany: async () => { order.push('first delete'); throw stop; } },
    };
    const db = { $transaction: async (fn: any) => fn(tx) };
    const ranking = {
      lockStageClass: async (_tx: unknown, stageId: string, classId: string) => {
        order.push(stageId + ':' + classId);
      },
    };
    const records={assertRussianDestructivePlan:async()=>['class-a','class-z'],
      lockRecordPair:async(_tx:unknown,series:string,classId:string)=>{order.push(series+':'+classId)}};
    const service = new AdminDeletionService(db as any, records as any, ranking as any, {} as any);
    // Isolate the ordering boundary from collection and avoid any destructive writes.
    (service as any).collect = async () => ({
      label: 'Participant', fingerprint: 'fresh',
      registrations: [{ id: 'r-z', stageId: 'stage-z' }, { id: 'r-a', stageId: 'stage-a' }],
      classes: [{ id: 'c-z', classId: 'class-z' }, { id: 'c-a', classId: 'class-a' }],
      results: [
        { id: 'result-z', registrationId: 'r-z', registrationClassId: 'c-z' },
        { id: 'result-a', registrationId: 'r-a', registrationClassId: 'c-a' },
      ],
      cars: [], records: [],
    });
    (service as any).assertFreshCommercialHistory = async () => {};
    await expect(service.remove('participant', 'id', { confirmation: 'Participant', fingerprint: 'fresh' }, request('ADMIN')))
      .rejects.toBe(stop);
    expect(order).toEqual(['stage-a:class-a', 'stage-z:class-z','RU:class-a','RU:class-z', 'first delete']);
  });

  it('keeps pending file cleanup durable and retries only failed object keys', async () => {
    const updates: any[] = [];
    const db = {
      auditLog: {
        findMany: async () => [
          {
            id: 'receipt',
            metadata: {
              counts: { cars: 1 },
              storageCleanupPending: true,
              objectKeys: ['file1', 'file2'],
            },
          },
        ],
        update: async (input: any) => updates.push(input),
      },
    };
    const media = {
      deleteStoredObjects: async (keys: string[]) => {
        expect(keys).toEqual(['file1', 'file2']);
        return ['file2'];
      },
    };
    const service = new AdminDeletionService(
      db as any,
      {} as any,
      {} as any,
      media as any,
    );
    await service.retryPendingStorage();
    expect(updates[0].data.metadata).toEqual({
      counts: { cars: 1 },
      storageCleanupPending: true,
      objectKeys: ['file2'],
    });
  });
});
