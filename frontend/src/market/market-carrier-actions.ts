import { shipmentCandidate } from "./market-operator-provider-model.ts";
export type ActionKind = "WAYBILL" | "CANCEL";
export type CarrierAction = {
  kind: ActionKind;
  state: "SUBMITTED" | "UNKNOWN" | "ACCEPTED" | "CONFIRMED";
  documentId: string | null;
};
export type Actions = {
  test: true;
  orderId: string;
  waybill: CarrierAction | null;
  cancel: CarrierAction | null;
  reviewOnly?: boolean;
  canPrint: boolean;
  canCancel: boolean;
};
const object = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === "object" && !Array.isArray(x);
function valid(x: unknown, kind: ActionKind): x is CarrierAction {
  if (
    !object(x) ||
    x.kind !== kind ||
    !["SUBMITTED", "UNKNOWN", "ACCEPTED", "CONFIRMED"].includes(String(x.state))
  )
    return false;
  if (kind === "CANCEL") return x.documentId === null;
  return x.state === "ACCEPTED"
    ? shipmentCandidate(x.documentId)
    : ["SUBMITTED", "UNKNOWN"].includes(String(x.state)) &&
        x.documentId === null;
}
export function parseActions(x: unknown, id: string): Actions | null {
  if (
    !object(x) ||
    x.test !== true ||
    x.orderId !== id ||
    typeof x.canCancel !== "boolean" ||
    typeof x.canPrint !== "boolean" ||
    (x.waybill !== null && !valid(x.waybill, "WAYBILL")) ||
    (x.cancel !== null && !valid(x.cancel, "CANCEL")) ||
    (x.reviewOnly !== undefined && typeof x.reviewOnly !== "boolean") ||
    ((x.cancel || x.reviewOnly) && (x.canCancel || x.canPrint))
  )
    return null;
  return x as Actions;
}
