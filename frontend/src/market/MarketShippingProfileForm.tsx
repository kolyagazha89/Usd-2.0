import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiGet, apiPut } from "../api";
import "./market-shipping-profile.css";

import {
  type ShippingTarget,
  type ShippingSaved,
  type ShippingFields,
  dimensions,
  shippingFields as fill,
  shippingPayload as payload,
  decodeShippingResponse,
  confirmedShippingWrite,
  decideShippingReadback,
  describeShippingSettings,
} from "./shipping-profile-response";
export type { ShippingTarget } from "./shipping-profile-response";
type Props = {
  target: ShippingTarget;
  onDirtyChange?: (dirty: boolean) => void;
};
export function MarketShippingProfileForm({ target, onDirtyChange }: Props) {
  return (
    <Editor
      key={target.kind + ":" + target.id}
      target={target}
      onDirtyChange={onDirtyChange}
    />
  );
}
function Editor({ target, onDirtyChange }: Props) {
  const sku = target.kind === "sku",
    title = sku ? "Упаковка для доставки" : "Отправка со склада";
  const uri =
    "/market/admin/stock/shipping/" +
    (sku ? "skus" : "warehouses") +
    "/" +
    encodeURIComponent(target.id);
  const [snapshot, setSnapshot] = useState<ShippingSaved | null | undefined>(
      undefined,
    ),
    [fields, setFields] = useState(() => fill(target.kind, null));
  const [readTick, setReadTick] = useState(0),
    [saving, setSaving] = useState(false),
    [changed, setChanged] = useState(false);
  const [stale, setStale] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const pending = useRef(false);
  const [actual, setActual] = useState<ShippingSaved | null | undefined>(
    undefined,
  );
  function accept(row: ShippingSaved | null) {
    setSnapshot(row);
    setFields(fill(target.kind, row));
    setChanged(false);
    setStale(false);
    setActual(undefined);
  }
  useEffect(() => {
    let current = true;
    setSnapshot(undefined);
    setError("");
    setNotice("");
    void apiGet<unknown>(uri)
      .then((r) => {
        if (current) accept(decodeShippingResponse(r, target, true));
      })
      .catch((e) => {
        if (current)
          setError(
            e instanceof Error ? e.message : "Не удалось загрузить настройки.",
          );
      });
    return () => {
      current = false;
    };
  }, [uri, readTick]);
  const dirty = changed || stale || saving;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const preventLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventLeaving);
    return () => window.removeEventListener("beforeunload", preventLeaving);
  }, [dirty]);
  function discard() {
    if (snapshot === undefined || stale || saving) return;
    accept(snapshot);
    setError("");
    setNotice("");
  }
  function patch(k: keyof ShippingFields, v: string) {
    setFields((prev) => ({ ...prev, [k]: v }));
    setChanged(true);
    setError("");
    setNotice("");
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (
      snapshot === undefined ||
      pending.current ||
      !changed ||
      stale ||
      snapshot?.revision === 2147483647
    )
      return;
    pending.current = true;
    setSaving(true);
    setNotice("");
    setError("");
    const request = payload(target.kind, fields, snapshot?.revision ?? 0);
    try {
      const row = decodeShippingResponse(
        await apiPut<unknown>(uri, request),
        target,
        false,
      );
      if (!confirmedShippingWrite(row, target, request))
        throw new Error("Сервер не подтвердил новую версию настроек.");
      accept(row);
      setNotice("Сохранено");
    } catch (e) {
      // The write may already have reached PostgreSQL. Never replay it blindly.
      // Only a rejected input is known not to have changed the record.
      const badInput = (e as { status?: number })?.status === 400;
      if (!badInput) setStale(true);
      setError(
        badInput && e instanceof Error
          ? e.message
          : "Не удалось подтвердить сохранение. Ваши значения остались в форме. Проверьте данные на складе.",
      );
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  async function checkSaved() {
    if (snapshot === undefined || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const row = decodeShippingResponse(
        await apiGet<unknown>(uri),
        target,
        true,
      );
      switch (decideShippingReadback(target, snapshot, row, fields)) {
        case "confirmed":
          accept(row);
          setNotice("Сохранено: значения подтверждены на складе.");
          break;
        case "unchanged":
          setStale(false);
          setActual(undefined);
          setNotice("На складе прежние значения. Можно повторить сохранение.");
          break;
        case "conflict":
          setActual(row);
          setError(
            "На складе другие настройки. Сравните их с вашими значениями.",
          );
          break;
      }
    } catch {
      setError(
        "Не удалось проверить сохранение. Ваши значения не потеряны. Повторите проверку.",
      );
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  function keepDraft() {
    if (actual === undefined) return;
    setSnapshot(actual);
    setActual(undefined);
    setStale(false);
    setChanged(true);
    setError("");
    setNotice(
      "Загружена актуальная версия. Проверьте свои значения перед сохранением.",
    );
  }
  const options = sku
    ? [
        ["UNMEASURED", "Не измерена"],
        ["SEALED_UNIT", "Измерена"],
      ]
    : [
        ["DISABLED", "Не настроена"],
        ["DROP_OFF", "Сдаём в пункт"],
        ["COURIER_PICKUP", "Забирает курьер"],
      ];
  return (
    <section className="usd-shipping-profile" aria-label={title}>
      <h3>{title}</h3>
      <p className="usd-shipping-caption">{target.label}</p>
      {snapshot === undefined ? (
        error ? (
          <>
            <p role="alert">{error}</p>
            <button
              className="secondary-button"
              onClick={() => setReadTick((x) => x + 1)}
            >
              Повторить загрузку
            </button>
          </>
        ) : (
          <p role="status">Загружаем настройки…</p>
        )
      ) : (
        <form className="usd-market-admin-form" onSubmit={submit}>
          <fieldset disabled={saving || stale}>
            <legend>
              {sku ? "Закрытая упаковка одной единицы" : "Способ передачи СДЭК"}
            </legend>
            <div className="usd-shipping-modes">
              {options.map(([value, label]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="dispatch-mode"
                    checked={fields.mode === value}
                    onChange={() => patch("mode", value)}
                  />
                  {label}
                </label>
              ))}
            </div>
            {sku && fields.mode === "SEALED_UNIT" && (
              <div className="usd-shipping-grid">
                {dimensions.map(([key, label, max]) => (
                  <label key={key}>
                    {label}
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={max}
                      step={1}
                      required
                      value={fields[key]}
                      onChange={(e) => patch(key, e.target.value)}
                    />
                  </label>
                ))}
              </div>
            )}
            {!sku && fields.mode !== "DISABLED" && (
              <div className="usd-shipping-grid">
                <label>
                  Код города СДЭК
                  <input
                    required
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    max={2147483647}
                    value={fields.cityCode}
                    onChange={(e) => patch("cityCode", e.target.value)}
                  />
                </label>
                {fields.mode === "DROP_OFF" ? (
                  <label>
                    Код пункта сдачи
                    <input
                      required
                      maxLength={32}
                      pattern={"[a-zA-Z0-9_\\-]{1,32}"}
                      value={fields.pointCode}
                      onChange={(e) => patch("pointCode", e.target.value)}
                    />
                  </label>
                ) : (
                  <label>
                    Адрес забора груза
                    <input
                      required
                      minLength={5}
                      maxLength={300}
                      value={fields.originAddress}
                      onChange={(e) => patch("originAddress", e.target.value)}
                    />
                  </label>
                )}
              </div>
            )}
          </fieldset>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {snapshot?.revision === 2147483647 && (
            <p role="alert">Достигнут предел версий. Свяжитесь с поддержкой.</p>
          )}
          {stale ? (
            actual !== undefined ? (
              <div className="usd-shipping-recovery">
                <p>
                  <strong>Сейчас на складе</strong>
                  <br />
                  {describeShippingSettings(target.kind, actual)}
                </p>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    accept(actual);
                    setError("");
                    setNotice("Загружены актуальные настройки.");
                  }}
                >
                  Использовать актуальные данные
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={keepDraft}
                >
                  Оставить мои значения
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="primary-button"
                disabled={saving}
                onClick={() => void checkSaved()}
              >
                {saving ? "Проверяем…" : "Проверить сохранение"}
              </button>
            )
          ) : (
            <div className="usd-shipping-actions">
              <button
                type="submit"
                className="primary-button"
                disabled={
                  !changed || saving || snapshot?.revision === 2147483647
                }
              >
                {saving ? "Сохраняем…" : "Сохранить"}
              </button>
              {changed && (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={saving}
                  onClick={discard}
                >
                  Отменить изменения
                </button>
              )}
            </div>
          )}
        </form>
      )}
    </section>
  );
}
