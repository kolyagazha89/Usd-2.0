import { boundedJson, CDEK_SANDBOX } from './cdek-sandbox-http';
import { clean, hasReverseDirection, DeliveryError } from './delivery-contract';

export const MAX_PDF = 2 * 1024 * 1024;
export const validUuid = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const object = (v: unknown): v is Record<string, any> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (
  r:
    | 'INPUT'
    | 'INVALID_RESPONSE'
    | 'BINDING'
    | 'UNAVAILABLE' = 'INVALID_RESPONSE',
): never => {
  throw new DeliveryError(r);
};
const cleanEnvelope = (data: unknown): data is Record<string, any> =>
  object(data) &&
  object(data.entity) &&
  !data.error &&
  (!('errors' in data) ||
    (Array.isArray(data.errors) && !data.errors.length)) &&
  Array.isArray(data.requests);
function validRequest(
  data: Record<string, any>,
  type: string,
  states: string[],
) {
  const group = data.requests.filter(
    (r: unknown) => object(r) && r.type === type,
  );
  return (
    group.length === 1 &&
    states.includes(group[0].state) &&
    !group[0].error &&
    (!('errors' in group[0]) ||
      (Array.isArray(group[0].errors) && !group[0].errors.length))
  );
}
// REMOVED is the carrier's documented deletion code. If there is a history,
// require an unambiguous latest timestamp; order of the returned array is not a chronology.
function latestRemoval(statuses: unknown, min: number, max: number): Date | null {
  if (!Array.isArray(statuses) || !statuses.length) return null;
  const parsed = statuses.map((s: unknown) =>
    object(s) &&
    typeof s.code === 'string' &&
    /^[A-Z0-9_]+$/.test(s.code) &&
    typeof s.date_time === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$/.test(s.date_time)
      ? { code: s.code, at: Date.parse(s.date_time) }
      : null,
  );
  if (parsed.some(s => !s || !Number.isFinite(s.at) || s.at <= 0 || s.at > max))
    return null;
  const latest = Math.max(...parsed.map(s => s!.at));
  return latest >= min && parsed.filter(s => s!.at === latest).every(s => s!.code === 'REMOVED')
    ? new Date(latest) : null;
}
export type RemovalEvidence = {state:'ACCEPTED'} | {state:'CONFIRMED';removedAt:Date};
export interface PrintedWaybill {
  create(shipmentId: string): Promise<string>;
  bind(doc: string, shipmentId: string, tracking: string): Promise<void>;
  pdf(doc: string, shipmentId: string, tracking: string): Promise<Buffer>;
}
export interface CarrierRemoval {
  remove(
    shipmentId: string,
    tracking: string,
    preflightAt: Date,
  ): Promise<RemovalEvidence>;
}
export class CdekWaybillWire implements PrintedWaybill, CarrierRemoval {
  constructor(
    private readonly token: () => Promise<string>,
    private readonly http: typeof fetch = fetch,
  ) {}
  private async send(
    path: string,
    method: 'GET' | 'POST' | 'DELETE',
    body?: unknown,
    binary = false,
  ): Promise<Response> {
    try {
      const t = await this.token();
      if (!clean(t, 8192) || /\s/.test(t)) return fail('UNAVAILABLE');
      return await this.http(CDEK_SANDBOX + path, {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
        headers: {
          Accept: binary ? 'application/pdf' : 'application/json',
          Authorization: 'Bearer ' + t,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      return fail('UNAVAILABLE');
    }
  }
  async create(shipmentId: string) {
    if (!validUuid(shipmentId)) return fail('INPUT');
    const d = await boundedJson(
      await this.send('/print/orders', 'POST', {
        orders: [{ order_uuid: shipmentId }],
        copy_count: 1,
      }),
      65536,
    );
    if (
      !cleanEnvelope(d) ||
      !validUuid(d.entity.uuid) ||
      !validRequest(d, 'CREATE', ['ACCEPTED', 'WAITING', 'SUCCESSFUL'])
    )
      return fail();
    return d.entity.uuid as string;
  }
  async bind(doc: string, shipmentId: string, tracking: string) {
    if (
      !validUuid(doc) ||
      !validUuid(shipmentId) ||
      !/^\d{5,24}$/.test(tracking)
    )
      return fail('INPUT');
    const d = await boundedJson(
      await this.send('/print/orders/' + doc, 'GET'),
      131072,
    );
    if (
      !cleanEnvelope(d) ||
      d.entity.uuid !== doc ||
      !Array.isArray(d.entity.orders) ||
      d.entity.orders.length !== 1
    )
      return fail('BINDING');
    const order = d.entity.orders[0];
    if (
      !object(order) ||
      order.order_uuid !== shipmentId ||
      (order.cdek_number != null && String(order.cdek_number) !== tracking)
    )
      return fail('BINDING');
    if (
      d.requests.some(
        (r: unknown) =>
          !object(r) ||
          r.state === 'INVALID' ||
          r.state === 'REJECTED' ||
          r.error ||
          (r.errors != null && (!Array.isArray(r.errors) || r.errors.length)),
      )
    )
      return fail();
  }
  async pdf(doc: string, shipmentId: string, tracking: string) {
    await this.bind(doc, shipmentId, tracking);
    const r = await this.send(
      '/print/orders/' + doc + '.pdf',
      'GET',
      undefined,
      true,
    );
    if (
      r.status !== 200 ||
      r.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
        'application/pdf' ||
      Number(r.headers.get('content-length')) > MAX_PDF
    ) {
      await r.body?.cancel();
      return fail('UNAVAILABLE');
    }
    const reader = r.body?.getReader();
    if (!reader) return fail();
    const parts: Uint8Array[] = [];
    let n = 0;
    try {
      for (;;) {
        const x = await reader.read();
        if (x.done) break;
        n += x.value.length;
        if (n > MAX_PDF) {
          await reader.cancel();
          return fail();
        }
        parts.push(x.value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = Buffer.concat(parts);
    if (
      !/^%PDF-\d\.\d/.test(bytes.subarray(0, 8).toString('ascii')) ||
      !/%%EOF[\t\n\r ]*$/.test(bytes.subarray(-128).toString('latin1'))
    )
      return fail();
    return bytes;
  }
  async remove(shipmentId: string, tracking: string, preflightAt: Date): Promise<RemovalEvidence> {
    const started = Date.now(), previous = preflightAt.getTime();
    if (!validUuid(shipmentId) || !/^\d{5,24}$/.test(tracking) ||
      !Number.isFinite(previous) || previous <= 0 || previous > started + 60000)
      return fail('INPUT');
    const d = await boundedJson(
      await this.send('/orders/' + shipmentId, 'DELETE'),
      131072,
    );
    if (
      !cleanEnvelope(d) ||
      hasReverseDirection(d.entity) || d.entity.uuid !== shipmentId ||
      (d.entity.cdek_number != null &&
        String(d.entity.cdek_number) !== tracking) ||
      !validRequest(d, 'DELETE', ['ACCEPTED', 'WAITING', 'SUCCESSFUL'])
    )
      return fail('BINDING');
    // Acknowledgement is not completion. No later 404, missing entity or timeout authorizes a refund.
    const removedAt = validRequest(d, 'DELETE', ['SUCCESSFUL']) &&
      String(d.entity.cdek_number) === tracking
      ? latestRemoval(d.entity.statuses, Math.max(previous + 1, started - 60000), Date.now() + 60000)
      : null;
    return removedAt ? {state:'CONFIRMED',removedAt} : {state:'ACCEPTED'};
  }
}
