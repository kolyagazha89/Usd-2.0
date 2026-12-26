export type ShippingTarget = {
  kind: "sku" | "warehouse";
  id: string;
  label: string;
};
export type ShippingFields = {
  mode: string;
  grossWeightGrams: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  cityCode: string;
  pointCode: string;
  originAddress: string;
};
export const dimensions = [
  ["grossWeightGrams", "Масса брутто, г", 2000000],
  ["lengthCm", "Длина, см", 3000],
  ["widthCm", "Ширина, см", 3000],
  ["heightCm", "Высота, см", 3000],
] as const;
const modeNames: Record<string, string> = {
  UNMEASURED: "Не измерена",
  SEALED_UNIT: "Измерена",
  DISABLED: "Не настроена",
  DROP_OFF: "Сдаём в пункт",
  COURIER_PICKUP: "Забирает курьер",
};
type Common = { revision: number; updatedAt: string };
type SkuRow = Common & {
  skuId: string;
  packageMode: "UNMEASURED" | "SEALED_UNIT";
  grossWeightGrams: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
};
type OriginRow = Common & {
  warehouseId: string;
  carrier: "CDEK";
  dispatchMode: "DISABLED" | "DROP_OFF" | "COURIER_PICKUP";
  cityCode: number | null;
  pointCode: string | null;
  originAddress: string | null;
};
export type ShippingSaved = SkuRow | OriginRow;
type Row = Record<string, unknown>;
function object(v: unknown): v is Row {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function exact(v: Row, keys: string[]) {
  return (
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k))
  );
}
function int(v: unknown, min: number, max: number): v is number {
  return (
    typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max
  );
}
function timestamp(v: unknown): v is string {
  return (
    typeof v === "string" &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString() === v
  );
}
const fail = (): never => {
  throw new Error(
    "Сервер вернул неполные или несогласованные настройки упаковки.",
  );
};

/** Do not silently interpret an invalid response as an absent profile. */
export function decodeShippingResponse(
  v: unknown,
  target: ShippingTarget,
  allowNull: boolean,
): ShippingSaved | null {
  const sku = target.kind === "sku",
    key = sku ? "profile" : "origin";
  if (!object(v) || !exact(v, [key])) return fail();
  const raw = v[key];
  if (raw === null && allowNull) return null;
  if (
    !object(raw) ||
    !int(raw.revision, 1, 2147483647) ||
    !timestamp(raw.updatedAt)
  )
    return fail();
  if (sku) {
    if (
      !exact(raw, [
        "skuId",
        "revision",
        "updatedAt",
        "packageMode",
        ...dimensions.map(([field]) => field),
      ]) ||
      raw.skuId !== target.id
    )
      return fail();
    if (raw.packageMode === "UNMEASURED") {
      if (dimensions.some(([field]) => raw[field] !== null)) return fail();
    } else if (raw.packageMode === "SEALED_UNIT") {
      if (dimensions.some(([field, , max]) => !int(raw[field], 1, max)))
        return fail();
    } else return fail();
    return {
      skuId: target.id,
      revision: raw.revision,
      updatedAt: raw.updatedAt,
      packageMode: raw.packageMode,
      grossWeightGrams: raw.grossWeightGrams as number | null,
      lengthCm: raw.lengthCm as number | null,
      widthCm: raw.widthCm as number | null,
      heightCm: raw.heightCm as number | null,
    };
  }
  if (
    !exact(raw, [
      "warehouseId",
      "revision",
      "updatedAt",
      "carrier",
      "dispatchMode",
      "cityCode",
      "pointCode",
      "originAddress",
    ]) ||
    raw.warehouseId !== target.id ||
    raw.carrier !== "CDEK"
  )
    return fail();
  if (raw.dispatchMode === "DISABLED") {
    if (
      raw.cityCode !== null ||
      raw.pointCode !== null ||
      raw.originAddress !== null
    )
      return fail();
  } else if (raw.dispatchMode === "DROP_OFF") {
    if (
      !int(raw.cityCode, 1, 2147483647) ||
      typeof raw.pointCode !== "string" ||
      !/^[a-zA-Z0-9_-]{1,32}$/.test(raw.pointCode) ||
      raw.originAddress !== null
    )
      return fail();
  } else if (raw.dispatchMode === "COURIER_PICKUP") {
    const addr = raw.originAddress;
    if (
      !int(raw.cityCode, 1, 2147483647) ||
      raw.pointCode !== null ||
      typeof addr !== "string" ||
      addr !== addr.trim() ||
      /[\u0000-\u001f\u007f]/.test(addr) ||
      [...addr].length < 5 ||
      [...addr].length > 300
    )
      return fail();
  } else return fail();
  return {
    warehouseId: target.id,
    carrier: "CDEK",
    revision: raw.revision,
    updatedAt: raw.updatedAt,
    dispatchMode: raw.dispatchMode,
    cityCode: raw.cityCode as number | null,
    pointCode: raw.pointCode as string | null,
    originAddress: raw.originAddress as string | null,
  };
}
export function shippingFields(
  kind: ShippingTarget["kind"],
  row: ShippingSaved | null,
): ShippingFields {
  const x = row && "skuId" in row ? row : null,
    w = row && "warehouseId" in row ? row : null;
  return {
    mode:
      x?.packageMode ??
      w?.dispatchMode ??
      (kind === "sku" ? "UNMEASURED" : "DISABLED"),
    grossWeightGrams: String(x?.grossWeightGrams ?? ""),
    lengthCm: String(x?.lengthCm ?? ""),
    widthCm: String(x?.widthCm ?? ""),
    heightCm: String(x?.heightCm ?? ""),
    cityCode: String(w?.cityCode ?? ""),
    pointCode: w?.pointCode ?? "",
    originAddress: w?.originAddress ?? "",
  };
}
export function shippingPayload(
  kind: ShippingTarget["kind"],
  f: ShippingFields,
  expectedRevision: number,
): Record<string, string | number> {
  if (kind === "sku")
    return {
      expectedRevision,
      packageMode: f.mode,
      ...(f.mode === "SEALED_UNIT"
        ? Object.fromEntries(dimensions.map(([k]) => [k, Number(f[k])]))
        : {}),
    };
  return {
    expectedRevision,
    dispatchMode: f.mode,
    ...(f.mode === "DISABLED"
      ? {}
      : {
          cityCode: Number(f.cityCode),
          ...(f.mode === "DROP_OFF"
            ? { pointCode: f.pointCode.trim() }
            : { originAddress: f.originAddress.trim() }),
        }),
  };
}
export function sameShippingValues(
  kind: ShippingTarget["kind"],
  row: ShippingSaved,
  payload: Record<string, string | number>,
): boolean {
  const actual = shippingPayload(
    kind,
    shippingFields(kind, row),
    Number(payload.expectedRevision),
  );
  return (
    Object.keys(actual).length === Object.keys(payload).length &&
    Object.keys(actual).every((k) => actual[k] === payload[k])
  );
}
/** A write acknowledgement must name the same target, contain the same normalized values and exactly advance the expected revision. */
export function confirmedShippingWrite(
  row: ShippingSaved | null,
  target: ShippingTarget,
  payload: Record<string, string | number>,
): boolean {
  return (
    !!row &&
    (target.kind === "sku"
      ? "skuId" in row && row.skuId === target.id
      : "warehouseId" in row && row.warehouseId === target.id) &&
    row.revision === Number(payload.expectedRevision) + 1 &&
    sameShippingValues(target.kind, row, payload)
  );
}
export function shippingSameSnapshot(
  left: ShippingSaved | null,
  right: ShippingSaved | null,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
export function decideShippingReadback(
  target: ShippingTarget,
  previous: ShippingSaved | null,
  actual: ShippingSaved | null,
  draft: ShippingFields,
): "confirmed" | "unchanged" | "conflict" {
  if (
    confirmedShippingWrite(
      actual,
      target,
      shippingPayload(target.kind, draft, previous?.revision ?? 0),
    )
  )
    return "confirmed";
  if (shippingSameSnapshot(previous, actual)) return "unchanged";
  return "conflict";
}
export function describeShippingSettings(
  kind: ShippingTarget["kind"],
  row: ShippingSaved | null,
) {
  if (!row) return "Настройки не заданы";
  const f = shippingFields(kind, row);
  return [
    modeNames[f.mode],
    ...(kind === "sku" && f.mode === "SEALED_UNIT"
      ? [
          f.grossWeightGrams + " г",
          f.lengthCm + " × " + f.widthCm + " × " + f.heightCm + " см",
        ]
      : []),
    ...(kind === "warehouse" && f.mode !== "DISABLED"
      ? [
          "Город СДЭК " + f.cityCode,
          f.mode === "DROP_OFF" ? f.pointCode : f.originAddress,
        ]
      : []),
    "Версия " + row.revision,
  ].join(" · ");
}
