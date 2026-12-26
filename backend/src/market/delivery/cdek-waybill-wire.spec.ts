import { jest } from '@jest/globals';
import { CdekWaybillWire, MAX_PDF } from './cdek-waybill-wire';

const shipment = '01000000-cccd-4300-8acd-000000000001',
  doc = '02000000-cccd-4300-8acd-000000000002',
  tracking = '123456789';
const orders = [{ order_uuid: shipment, cdek_number: tracking }];
const meta = (other: object = {}) => ({
  entity: {
    uuid: doc,
    orders,
    url: 'https://example.invalid/do-not-follow',
    ...other,
  },
  requests: [{ type: 'GET', state: 'SUCCESSFUL' }],
});
const response = (s: string, mime = 'application/pdf') =>
  new Response(s, { headers: { 'Content-Type': mime } });
const pdf = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n';
function adapter() {
  const http = jest.fn<typeof fetch>();
  return { http, wire: new CdekWaybillWire(async () => 'fixture-token', http) };
}
describe('isolated CDEK waybill', () => {
  it('requests precisely one copy for our exact provider shipment', async () => {
    const { http, wire } = adapter();
    http.mockResolvedValueOnce(
      Response.json({
        entity: { uuid: doc },
        requests: [{ type: 'CREATE', state: 'ACCEPTED' }],
      }),
    );
    await expect(wire.create(shipment)).resolves.toBe(doc);
    expect(http.mock.calls[0][0]).toBe(
      'https://api.edu.cdek.ru/v2/print/orders',
    );
    expect(JSON.parse(String(http.mock.calls[0][1]?.body))).toEqual({
      orders: [{ order_uuid: shipment }],
      copy_count: 1,
    });
    expect(http.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      redirect: 'error',
    });
  });
  it.each([
    [],
    [...orders, ...orders],
    [{ order_uuid: doc }],
    [{ order_uuid: shipment, cdek_number: '123456780' }],
  ])(
    'rejects unbound documents before requesting their bytes',
    async (...args) => {
      const { http, wire } = adapter();
      http.mockResolvedValueOnce(Response.json(meta({ orders: args })));
      await expect(wire.pdf(doc, shipment, tracking)).rejects.toThrow();
      expect(http).toHaveBeenCalledTimes(1);
    },
  );
  it('requires authoritative metadata before PDF; ignores provider-supplied URLs', async () => {
    const { http, wire } = adapter();
    http
      .mockResolvedValueOnce(Response.json(meta()))
      .mockResolvedValueOnce(response(pdf));
    expect((await wire.pdf(doc, shipment, tracking)).toString()).toBe(pdf);
    expect(http.mock.calls.map((x) => x[0])).toEqual([
      'https://api.edu.cdek.ru/v2/print/orders/' + doc,
      'https://api.edu.cdek.ru/v2/print/orders/' + doc + '.pdf',
    ]);
    expect(http.mock.calls.every((x) => x[1]?.redirect === 'error')).toBe(true);
  });
  it.each([
    ['%PDF-1.4 partial', 'application/pdf'],
    [pdf, 'text/html'],
    [pdf + 'unexpected', 'application/pdf'],
    ['x'.repeat(MAX_PDF + 1), 'application/pdf'],
  ])('rejects invalid/truncated/oversize PDF (case %#)', async (body, mime) => {
    const { http, wire } = adapter();
    http
      .mockResolvedValueOnce(Response.json(meta()))
      .mockResolvedValueOnce(response(body, mime));
    await expect(wire.pdf(doc, shipment, tracking)).rejects.toThrow();
  });
  it('does not accept external paths or place two POSTs after provider failure', async () => {
    const { http, wire } = adapter();
    await expect(wire.create('../orders')).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
    http.mockRejectedValueOnce(new Error('timeout'));
    await expect(wire.create(shipment)).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(1);
  });
});
describe('isolated CDEK removal', () => {
  it.each([
    ['ACCEPTED', [], 'ACCEPTED'],
    ['WAITING', [], 'ACCEPTED'],
    ['SUCCESSFUL', [], 'ACCEPTED'],
    ['SUCCESSFUL', [{ code: 'CREATED' }], 'ACCEPTED'],
    ['SUCCESSFUL', [{ code: 'REMOVED' }], 'ACCEPTED'],
    ['SUCCESSFUL', [{ code: 'REMOVED',date_time:'2040-01-02T00:00:00Z' }], 'ACCEPTED'],
    ['SUCCESSFUL', [{ code: 'REMOVED',date_time:'2020-01-02T00:00:00Z' }], 'ACCEPTED'],
    [
      'SUCCESSFUL',
      [
        { code: 'REMOVED', date_time: '2020-01-02T00:00:00Z' },
        { code: 'CREATED', date_time: '2020-01-01T00:00:00Z' },
      ],
      'ACCEPTED',
    ],
    [
      'SUCCESSFUL',
      [
        { code: 'REMOVED', date_time: '2020-01-01T00:00:00Z' },
        { code: 'CREATED', date_time: '2020-01-02T00:00:00Z' },
      ],
      'ACCEPTED',
    ],
    [
      'SUCCESSFUL',
      [
        { code: 'REMOVED', date_time: '2020-01-01T00:00:00Z' },
        { code: 'CREATED', date_time: '2020-01-01T00:00:00Z' },
      ],
      'ACCEPTED',
    ],
  ])('uses a bound DELETE (%#)', async (state, statuses, expected) => {
    const { http, wire } = adapter();
    http.mockResolvedValueOnce(
      Response.json({
        entity: { uuid: shipment, cdek_number: tracking, statuses },
        requests: [{ type: 'DELETE', state }],
      }),
    );
    await expect(wire.remove(shipment, tracking, new Date(Date.now()-10000))).resolves.toEqual({state:expected});
    expect(http.mock.calls[0][0]).toBe(
      'https://api.edu.cdek.ru/v2/orders/' + shipment,
    );
    expect(http.mock.calls[0][1]?.method).toBe('DELETE');
  });
  it('only confirms a dated REMOVED newer than a fresh preflight and stores the proof timestamp', async () => {
    const {http,wire}=adapter();
    const before=new Date(Date.now()-10000), removed=new Date(Date.now()-1000);
    const payload=(at:Date)=>Response.json({entity:{uuid:shipment,cdek_number:tracking,statuses:[
      {code:'CREATED',date_time:before.toISOString()},
      {code:'REMOVED',date_time:at.toISOString()},
    ]},requests:[{type:'DELETE',state:'SUCCESSFUL'}]});
    http.mockResolvedValueOnce(payload(removed));
    await expect(wire.remove(shipment,tracking,before)).resolves.toEqual({state:'CONFIRMED',removedAt:removed});
    http.mockResolvedValueOnce(payload(new Date(before.getTime()-1000)));
    await expect(wire.remove(shipment,tracking,before)).resolves.toEqual({state:'ACCEPTED'});
    http.mockResolvedValueOnce(payload(before));
    await expect(wire.remove(shipment,tracking,before)).resolves.toEqual({state:'ACCEPTED'});
  });
  it.each([
    ['wrong-uuid', 'SUCCESSFUL'],
    [shipment, 'INVALID'],
  ])('rejects unbound or failed removal', async (id, state) => {
    const { http, wire } = adapter();
    http.mockResolvedValueOnce(
      Response.json({
        entity: { uuid: id, statuses: [{ code: 'REMOVED' }] },
        requests: [{ type: 'DELETE', state }],
      }),
    );
    await expect(wire.remove(shipment, tracking, new Date(Date.now()-10000))).rejects.toThrow();
  });
  it.each(['is_return','is_reverse','is_client_return'])('never proves cancellation from a %s shipment', async(flag)=>{
    const {http,wire}=adapter(),t=Date.now();
    http.mockResolvedValueOnce(Response.json({entity:{uuid:shipment,cdek_number:tracking,[flag]:true,statuses:[
      {code:'REMOVED',date_time:new Date(t).toISOString()}]},requests:[{type:'DELETE',state:'SUCCESSFUL'}]}));
    await expect(wire.remove(shipment,tracking,new Date(t-2000))).rejects.toThrow('BINDING');
  });
  it('does not convert a missing order to confirmed cancellation', async () => {
    const { http, wire } = adapter();
    http.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(wire.remove(shipment, tracking, new Date(Date.now()-10000))).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(1);
  });
});
