/** Parse USD QR links without treating the permanent ID as an authentication token. */
export type InspectionQr =
  | { kind: 'registration'; stageId: string; registrationId: string }
  | { kind: 'usd-id'; token: string };

export function parseInspectionQr(raw: string, origin: string, venueLan = false): InspectionQr {
  const url = new URL(raw.trim(), origin);
  // Only an installed LAN scanner may decode the canonical public issuer locally.
  // Never navigate to the issuer or forward a fragment to either sports API.
  const officialOnLan = venueLan && url.origin === 'https://app.usd-russia.ru';
  if (url.username || url.password || (url.origin !== origin && !officialOnLan)) throw new Error('QR-код должен вести на текущий сайт USD');
  const id = /^\/usd-id\/([a-f0-9]{48})$/.exec(url.pathname);
  if (officialOnLan && (id ? !!url.search : [...url.searchParams.keys()].some(key => key !== 'stageId' && key !== 'registrationId') || url.searchParams.getAll('stageId').length !== 1 || url.searchParams.getAll('registrationId').length !== 1 || !!url.hash)) throw new Error('Это не QR-код USD');
  if (id) return { kind: 'usd-id', token: id[1] };
  if (url.pathname !== '/admin/inspections') throw new Error('Это не QR-код USD');
  const stageId = url.searchParams.get('stageId') || '';
  const registrationId = url.searchParams.get('registrationId') || '';
  if (!stageId || !registrationId) throw new Error('В QR-коде нет этапа или регистрации');
  return { kind: 'registration', stageId, registrationId };
}
