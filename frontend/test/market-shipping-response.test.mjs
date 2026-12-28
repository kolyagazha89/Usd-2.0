import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeShippingResponse as decode,
  shippingFields,
  shippingPayload,
  confirmedShippingWrite as confirmed,
  decideShippingReadback as decide,
} from "../src/market/shipping-profile-response.ts";
const sku = { kind: "sku", id: "s1", label: "Shirt" };
const warehouse = { kind: "warehouse", id: "w1", label: "Warehouse" };
const common = { revision: 1, updatedAt: "2026-12-24T05:30:01.123Z" };
const measured = {
  ...common,
  skuId: "s1",
  packageMode: "SEALED_UNIT",
  grossWeightGrams: 650,
  lengthCm: 30,
  widthCm: 20,
  heightCm: 6,
};
const origin = {
  ...common,
  warehouseId: "w1",
  carrier: "CDEK",
  dispatchMode: "DROP_OFF",
  cityCode: 44,
  pointCode: "TEST-01",
  originAddress: null,
};
test("missing envelope and unexpected null writes cannot erase data or confirm save", () => {
  assert.equal(decode({ profile: null }, sku, true), null);
  for (const x of [
    {},
    { origin: null },
    null,
    [],
    { profile: null },
    { profile: undefined },
    { profile: {} },
  ])
    assert.throws(() => decode(x, sku, false));
  for (const x of [{}, { origin: null }, null, [], { profile: undefined }])
    assert.throws(() => decode(x, sku, true));
});
test("response must use the exact target ID, measured mode and positive integer bounds", () => {
  assert.deepEqual(decode({ profile: measured }, sku, false), measured);
  for (const bad of [
    { skuId: "other" },
    { revision: 0 },
    { revision: 1.5 },
    { lengthCm: -1 },
    { widthCm: null },
    { heightCm: "6" },
    { grossWeightGrams: 2000001 },
    { packageMode: "UNKNOWN" },
    { updatedAt: "no" },
    { packageMode: "UNMEASURED" },
  ])
    assert.throws(() =>
      decode({ profile: { ...measured, ...bad } }, sku, true),
    );
  assert.deepEqual(decode({ origin }, warehouse, true), origin);
  for (const bad of [
    { warehouseId: "other" },
    { dispatchMode: "COURIER_PICKUP" },
    { carrier: "not-cdek" },
    { pointCode: "x y" },
    { cityCode: "44" },
    { originAddress: "must be null" },
    { dispatchMode: "DISABLED" },
  ])
    assert.throws(() =>
      decode({ origin: { ...origin, ...bad } }, warehouse, true),
    );
});
test("write confirmation requires matching normalized values and exact revision advance", () => {
  const draft = shippingFields("sku", measured),
    body = shippingPayload("sku", draft, 0);
  assert.equal(confirmed(measured, sku, body), true);
  assert.equal(confirmed({ ...measured, revision: 2 }, sku, body), false);
  assert.equal(confirmed({ ...measured, lengthCm: 31 }, sku, body), false);
  assert.equal(confirmed(null, sku, body), false);
  assert.equal(confirmed({ ...measured, skuId: "other" }, sku, body), false);
  assert.throws(() =>
    decode(
      {
        origin: {
          ...origin,
          dispatchMode: "COURIER_PICKUP",
          originAddress: "😀😀😀",
          pointCode: null,
        },
      },
      warehouse,
      true,
    ),
  );
});
test("readback after an unknown write distinguishes committed, unchanged and conflicting state", () => {
  const draft = shippingFields("sku", measured);
  assert.equal(decide(sku, null, measured, draft), "confirmed");
  assert.equal(decide(sku, null, null, draft), "unchanged");
  assert.equal(
    decide(sku, null, { ...measured, heightCm: 10 }, draft),
    "conflict",
  );
  const next = { ...draft, lengthCm: "42" };
  assert.equal(decide(sku, measured, measured, next), "unchanged");
  assert.equal(
    decide(sku, measured, { ...measured, revision: 2, lengthCm: 42 }, next),
    "confirmed",
  );
  assert.equal(
    decide(sku, measured, { ...measured, revision: 3, lengthCm: 42 }, next),
    "conflict",
  );
  assert.equal(decide(sku, measured, null, next), "conflict");
});
