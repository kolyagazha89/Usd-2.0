import { jest } from '@jest/globals';
import { CdekSandboxDispatch, shipmentRequest } from './cdek-shipment-wire';

const reference = 'USDT-0123456789abcdef0123456789abcdef';
const id = '0d218ad1-c0aa-4f85-8904-09608ec92b05';
const now = Date.parse('2026-03-01T10:00:00Z');
const binding = {
  checkoutRevision: 'rev',
  originCity: 255,
  tariffCode: 136,
  destination: { kind: 'PICKUP_POINT' as const, city: 44, pointCode: 'TEST' },
  parcels: [{ grams: 800, lengthCm: 30, widthCm: 8, heightCm: 7 }],
};
const lines = [
  { inventoryId: 'stock1', skuId: 'blue-m', quantity: 1, priceMinor: 90001 },
];
const packing = { originPoint: 'ORIGIN', netGramsBySku: { 'blue-m': 750 } };
const request = shipmentRequest(reference, binding, lines, packing);
function read(overrides: Record<string, unknown> = {}) {
  return {
    entity: {
      ...request,
      uuid: id,
      cdek_number: '1234567890',
      is_return: false,
      statuses: [
        { code: 'CREATED', date_time: new Date(now - 1000).toISOString() },
      ],
      ...overrides,
    },
    requests: [{ type: 'GET', state: 'SUCCESSFUL' }],
  };
}
function stub(value: unknown) {
  const http = jest.fn<typeof fetch>().mockResolvedValue(Response.json(value));
  const adapter = new CdekSandboxDispatch(
    async () => 'synthetic',
    http,
    () => now,
  );
  return { adapter, http };
}
describe('CDEK order wire contract (synthetic only)', () => {
  it('one measured package, declaration value exact cents, no recipient collection', () => {
    expect(request).toMatchObject({
      number: reference,
      type: 1,
      shipment_point: 'ORIGIN',
      delivery_point: 'TEST',
      delivery_recipient_cost: { value: 0 },
      packages: [
        {
          number: 'PKG-1',
          weight: 800,
          items: [
            {
              ware_key: 'blue-m',
              cost: 900.01,
              weight: 750,
              amount: 1,
              payment: { value: 0 },
            },
          ],
        },
      ],
    });
    expect(() =>
      shipmentRequest(reference, binding, lines, {
        ...packing,
        netGramsBySku: { 'blue-m': 801 },
      }),
    ).toThrow('INPUT');
  });
  it('constructs courier request without pickup-point field', () => {
    const courier = shipmentRequest(
      reference,
      {
        ...binding,
        tariffCode: 137,
        destination: {
          kind: 'COURIER',
          city: 44,
          address: 'Синтетический адрес',
        },
      },
      lines,
      packing,
    );
    expect(courier).toHaveProperty('to_location', {
      code: 44,
      address: 'Синтетический адрес',
    });
    expect(courier).not.toHaveProperty('delivery_point');
  });
  it.each(['ACCEPTED', 'WAITING', 'SUCCESSFUL'])(
    'retains the CREATE UUID for %s but does not claim delivery',
    async (state) => {
      const { adapter, http } = stub({
        entity: { uuid: id },
        requests: [{ type: 'CREATE', state }],
      });
      await expect(adapter.submit(request)).resolves.toEqual({
        providerId: id,
      });
      expect(http).toHaveBeenCalledTimes(1);
      expect(http.mock.calls[0][0]).toBe('https://api.edu.cdek.ru/v2/orders');
      expect(http.mock.calls[0][1]).toMatchObject({
        method: 'POST',
        redirect: 'error',
      });
    },
  );
  it.each(['INVALID', 'REJECTED'])(
    'does not trust failed CREATE %s',
    async (state) => {
      const { adapter, http } = stub({
        entity: { uuid: id },
        requests: [{ type: 'CREATE', state }],
      });
      await expect(adapter.submit(request)).rejects.toThrow('INVALID_RESPONSE');
      expect(http).toHaveBeenCalledTimes(1);
    },
  );
  it('does not send a non-synthetic or collect-on-delivery request', async () => {
    const { adapter, http } = stub({});
    await expect(
      adapter.submit({
        ...request,
        recipient: { ...request.recipient, name: 'Non fixture' },
      }),
    ).rejects.toThrow('INPUT');
    await expect(
      adapter.submit({ ...request, delivery_recipient_cost: { value: 1 } }),
    ).rejects.toThrow('INPUT');
    expect(http).not.toHaveBeenCalled();
  });
  it('GET verifies the stored reference, tariff, destination, every package and prepaid amounts', async () => {
    const { adapter, http } = stub(read());
    await expect(adapter.verify(request, id)).resolves.toMatchObject({
      providerId: id,
      trackingNumber: '1234567890',
      carrierState: 'REGISTERED',
    });
    expect(http.mock.calls[0][0]).toBe(
      'https://api.edu.cdek.ru/v2/orders/' + id,
    );
    expect(http.mock.calls[0][1]).toMatchObject({
      method: 'GET',
      redirect: 'error',
    });
  });
  it('finds an exact sandbox shipment by its own seller reference without posting or following redirects', async () => {
    const { adapter, http } = stub(read());
    await expect(adapter.lookupByReference(request)).resolves.toMatchObject({
      providerId: id,
      trackingNumber: '1234567890',
    });
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0][0]).toBe(
      'https://api.edu.cdek.ru/v2/orders?im_number=' + reference,
    );
    expect(http.mock.calls[0][1]).toMatchObject({ method: 'GET', redirect: 'error' });
    expect(http.mock.calls[0][1]?.body).toBeUndefined();
  });
  it('allows a minimal matching entity as an unverified UUID candidate', async () => {
    const { adapter } = stub({entity: {uuid: id, number: reference}, requests: []});
    await expect(adapter.lookupByReference(request)).resolves.toEqual({providerId: id});
  });
  it('does not send an arbitrary reference as a lookup selector', async () => {
    const { adapter, http } = stub({});
    await expect(adapter.lookupByReference({ ...request, number: 'x&cdek_number=999999' }))
      .rejects.toThrow('INPUT');
    expect(http).not.toHaveBeenCalled();
  });
  it.each([
    [read({ number: 'USDT-' + 'f'.repeat(32) }), 'BINDING'],
    [read({ uuid: null }), 'INVALID_RESPONSE'],
    [read({ tariff_code: 137 }), 'BINDING'],
    [{ entity: [read().entity, read().entity], requests: [] }, 'INVALID_RESPONSE'],
    [{ ...read(), entities: [read().entity] }, 'INVALID_RESPONSE'],
    [{ ...read(), requests: [{ type: 'GET', state: 'INVALID' }] }, 'INVALID_RESPONSE'],
    [{ ...read(), errors: { code: 'v2_entity_not_found_im_number' } }, 'INVALID_RESPONSE'],
  ])('does not resolve an uncertain or mismatched reference lookup %j', async (value, error) => {
    const { adapter, http } = stub(value);
    await expect(adapter.lookupByReference(request)).rejects.toThrow(error);
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0][1]?.method).toBe('GET');
  });
  it.each([400, 404, 429, 503, 200])('does not resolve HTTP %s or non-JSON lookup', async status => {
    const http = jest.fn<typeof fetch>().mockResolvedValue(new Response('<html>example</html>', { status }));
    const adapter = new CdekSandboxDispatch(async () => 'synthetic', http, () => now);
    await expect(adapter.lookupByReference(request)).rejects.toThrow('UNAVAILABLE');
    expect(http).toHaveBeenCalledTimes(1);
  });
  it.each([
    { number: 'other' },
    { uuid: '10000000-0000-4000-8000-000000000001' },
    { tariff_code: 137 },
    { shipment_point: 'OTHER' },
    { delivery_point: 'OTHER' },
    { is_return: true },
    { is_client_return: true },
    { is_reverse: true },
    { delivery_recipient_cost: { value: 1 } },
    { packages: [] },
    {
      packages: [
        {
          ...request.packages[0],
          items: [{ ...request.packages[0].items[0], payment: { value: 1 } }],
        },
      ],
    },
  ])('rejects a mismatched provider result %j', async (changes) => {
    const { adapter } = stub(read(changes));
    await expect(adapter.verify(request, id)).rejects.toThrow('BINDING');
  });
  it('keeps unknown status as unknown, never positive delivery proof', async () => {
    const { adapter } = stub(
      read({
        statuses: [
          {
            code: 'UNRECOGNIZED',
            date_time: new Date(now - 1000).toISOString(),
          },
        ],
      }),
    );
    await expect(adapter.verify(request, id)).resolves.toMatchObject({
      carrierState: 'UNKNOWN',
    });
  });
});
