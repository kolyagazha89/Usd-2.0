import {MarketCdekTestHandover} from './MarketCdekTestHandover';
import { useEffect, useRef, useState } from "react";
import {
  apiGet,
  apiPost,
  getMarketWaybillUrl,
  releasePrivateMediaUrl,
} from "../api";
import { shipmentCandidate } from "./market-operator-provider-model";
import {
  parseActions,
  type Actions,
  type ActionKind,
} from "./market-carrier-actions";
export function MarketCarrierActions({
  id,
  shipmentReview,
  shipmentRevision,
  onCancellation,
  handoverEnabled,onHandover,operatorId,expectedTrack,expectedVersion,
}: {
  id: string;
  handoverEnabled?:boolean;
  operatorId?:string;
  expectedTrack?:string|null;
  expectedVersion?:number|null;
  onHandover?:()=>void;
  shipmentReview: boolean;
  shipmentRevision: string | null;
  onCancellation: (status: "NONE" | "PENDING" | "CONFIRMED" | "CONFLICT") => void;
}) {
  const path = "/market/admin/sandbox/cdek/" + encodeURIComponent(id);
  const [data, setData] = useState<Actions | null>(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [candidate, setCandidate] = useState(""),
    [confirm, setConfirm] = useState(false);
  const mounted = useRef(false),
    locked = useRef(false),
    queuedRead = useRef(false),
    uncertain = useRef<ActionKind | null>(null);
  async function read() {
    const next = parseActions(await apiGet<unknown>(path + "/actions"), id);
    if (!next) throw Error();
    return next;
  }
  async function run(
    op: "read" | "print" | "bind" | "cancel" | "check" | "pdf",
  ) {
    if (locked.current) {
      if (op === "read") queuedRead.current = true;
      return;
    }
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      if (op === "pdf") {
        const url = await getMarketWaybillUrl(id);
        if (!mounted.current) {
          releasePrivateMediaUrl(url);
          return;
        }
        const link = document.createElement("a");
        link.href = url;
        link.download = "USD-CDEK-test.pdf";
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => releasePrivateMediaUrl(url), 30000);
        return;
      }
      if (op !== "read") {
        if (op === "print" || op === "cancel")
          uncertain.current = op === "print" ? "WAYBILL" : "CANCEL";
        const suffix =
          op === "print"
            ? "waybill"
            : op === "cancel"
              ? "cancel"
              : op === "bind"
                ? "waybill/reconcile"
                : "cancel/reconcile";
        await apiPost(
          path + "/" + suffix,
          op === "bind"
            ? { candidate }
            : op === "check"
              ? {}
              : { confirmed: true },
        );
      }
      const next = await read();
      if (!mounted.current) return;
      setData(next);
      onCancellation(
        !next.cancel
          ? "NONE"
          : next.cancel.state === "CONFIRMED"
            ? (next.reviewOnly ? "CONFLICT" : "CONFIRMED")
            : "PENDING",
      );
      if (
        (uncertain.current === "WAYBILL" && next.waybill) ||
        (uncertain.current === "CANCEL" && next.cancel)
      )
        uncertain.current = null;
      if (uncertain.current)
        setError("Запрос пока не найден. Проверьте состояние ещё раз.");
      else setCandidate("");
    } catch (e) {
      const body = (e as { responseBody?: { code?: string } } | undefined)?.responseBody;
      const notSent = (op === "print" || op === "cancel") && body?.code === "CDEK_ACTION_NOT_SENT";
      if (notSent) uncertain.current = null;
      if (mounted.current) {
        if (op !== "pdf") setData(null);
        setError(
          notSent
            ? "Сверка отправления не пройдена. Запрос не отправлен. Проверьте документы."
            : op === "pdf"
            ? "PDF пока недоступен. Повторите скачивание после формирования накладной."
            : "Состояние не подтверждено. Проверьте его без повторной отправки.",
        );
      }
    } finally {
      locked.current = false;
      if (mounted.current) {
        setBusy(false);
        setConfirm(false);
        if (queuedRead.current) {
          queuedRead.current = false;
          void run("read");
        }
      }
    }
  }
  useEffect(() => {
    mounted.current = true;
    void run("read");
    return () => {
      mounted.current = false;
    };
  }, [shipmentReview, shipmentRevision]);
  const invoice = data?.waybill,
    cancel = data?.cancel, review=shipmentReview||data?.reviewOnly===true;
  return (
    <div className="usd-market-carrier-tools" aria-label="Документы доставки">
      {busy && <small role="status">Проверяем документы…</small>}
      {error && <p role="alert">{error}</p>}
      {review && (
        <p role="alert">
          Печать, отмена и новые отправления заблокированы до ручной проверки.
        </p>
      )}
      {data && !review && !cancel && (
        <>
          {invoice ? (
            <>
              {invoice.documentId ? (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy || !data.canPrint}
                  onClick={() => void run("pdf")}
                >
                  Скачать накладную PDF
                </button>
              ) : (
                <>
                  <label>
                    UUID накладной из кабинета СДЭК
                    <input
                      disabled={busy}
                      value={candidate}
                      maxLength={36}
                      onChange={(e) => setCandidate(e.target.value.trim())}
                    />
                  </label>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy || !shipmentCandidate(candidate)}
                    onClick={() => void run("bind")}
                  >
                    Сверить накладную
                  </button>
                </>
              )}
            </>
          ) : (
            data.canPrint && (
              <button
                type="button"
                className="secondary-button"
                disabled={busy || !!uncertain.current}
                onClick={() => void run("print")}
              >
                Подготовить накладную
              </button>
            )
          )}
          {data.canCancel && (
            <details>
              <summary>Отменить отправление СДЭК</summary>
              <p>
                Отменяется только тестовая доставка. Оплата заказа и складской
                резерв не изменятся.
              </p>
              <label className="usd-market-check">
                <input
                  type="checkbox"
                  checked={confirm}
                  disabled={busy}
                  onChange={(e) => setConfirm(e.target.checked)}
                />{" "}
                Подтверждаю отмену отправления
              </label>
              <button
                type="button"
                className="secondary-button"
                disabled={!confirm || busy || !!uncertain.current}
                onClick={() => void run("cancel")}
              >
                Отменить тестовую доставку
              </button>
            </details>
          )}
        </>
      )}
      {handoverEnabled&&operatorId&&data&&<MarketCdekTestHandover key={operatorId+':'+id} id={id} operatorId={operatorId} expectedTrack={expectedTrack??null} expectedVersion={expectedVersion??null} documentId={invoice?.documentId??null} revision={shipmentRevision} blocked={busy||review||!!cancel} onChange={()=>{onHandover?.();void run("read");}}/>}
      {cancel && (
        <>
          <p role="status">
            {cancel.state === "CONFIRMED"
              ? review ? "Ранее СДЭК подтвердил отмену. Новый статус противоречит этому подтверждению." : "Отмена отправления подтверждена СДЭК."
              : "Отмена отправления ожидает подтверждения СДЭК."}{" "}
            Эта сверка не изменяет резерв и оплату.
          </p>
          {!review && cancel.state !== "CONFIRMED" && (
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => void run("check")}
            >
              Сверить отмену
            </button>
          )}
        </>
      )}
      {(error || (!data && !busy)) && (
        <button
          type="button"
          className="secondary-button"
          disabled={busy}
          onClick={() => void run("read")}
        >
          Проверить документы
        </button>
      )}
    </div>
  );
}
