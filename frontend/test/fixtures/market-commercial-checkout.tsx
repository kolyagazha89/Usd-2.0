// Isolated browser QA entry; not imported by the production app or a route.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  MarketCommercialCheckout,
  MarketCommercialOrderPayment,
} from "../../src/market/MarketCommercialCheckout";
import "../../src/market/public-market.css";
import "../../src/market/market-retail.css";
import type { CartLine } from "../../src/market/market-model";
const items: CartLine[] = [
  {
    skuId: "SKU-1",
    title: "Футболка USD",
    variant: "Чёрный · M",
    color: "Чёрный",
    size: "M",
    priceMinor: 180000,
    quantity: 1,
    available: 4,
  },
];
const fixtureBuyer = "fixture-commercial-buyer";
const warehouse = "warehouse-1";
function Fixture() {
  const [order, setOrder] = useState(
    new URLSearchParams(location.search).get("order"),
  );
  return (
    <main
      className="usd-market"
      style={{
        fontFamily: "system-ui, sans-serif",
        color: "#f2f4f7",
        background: "#0b0e12",
        minHeight: "100dvh",
        padding: "clamp(16px,4vw,36px)",
        boxSizing: "border-box",
      }}
    >
      <div style={{ maxWidth: "1060px", margin: "0 auto" }}>
        <header
          style={{
            borderBottom: "1px solid #343b46",
            marginBottom: "24px",
            paddingBottom: "16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <strong
            style={{
              fontSize: "19px",
              fontWeight: 850,
              letterSpacing: ".06em",
            }}
          >
            USD{" "}
            <span
              style={{
                fontSize: "12px",
                fontWeight: 600,
                letterSpacing: ".1em",
              }}
            >
              MARKET
            </span>
          </strong>
          <span style={{ fontSize: "12px", color: "#a8b2bf" }}>Оформление</span>
        </header>
        <h1
          style={{
            fontSize: "clamp(25px,4vw,36px)",
            fontWeight: 800,
            letterSpacing: "-.03em",
            margin: "0 0 24px",
          }}
        >
          {order ? "Ваш заказ" : "Корзина"}
        </h1>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0,1fr)",
            gap: "24px",
            maxWidth: "620px",
            margin: "0 auto",
          }}
        >
          {!order && (
            <article
              style={{
                padding: "0 0 16px",
                borderBottom: "1px solid #343b46",
                display: "flex",
                gap: "12px",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <strong>Футболка USD</strong>
                <p
                  style={{
                    fontSize: "13px",
                    color: "#a8b2bf",
                    margin: "4px 0",
                  }}
                >
                  Чёрный · M · 1 шт.
                </p>
              </div>
              <strong>1 800 ₽</strong>
            </article>
          )}
          {order ? (
            <MarketCommercialOrderPayment
              buyerId={fixtureBuyer}
              orderId={order}
              onOrders={() => {
                location.reload();
              }}
            />
          ) : (
            <MarketCommercialCheckout
              buyerId={fixtureBuyer}
              items={items}
              localOptions={[
                {
                  method: "PICKUP",
                  warehouseId: warehouse,
                  label: "Тюмень, склад USD",
                },
                {
                  method: "EVENT",
                  warehouseId: warehouse,
                  stageId: "stage-1",
                  label: "Финал сезона",
                },
              ]}
              deliveryWarehouseId={warehouse}
              onOrder={(id) => {
                history.replaceState(null, "", `?order=${id}`);
                setOrder(id);
              }}
              onRefreshCart={() => location.reload()}
            />
          )}
        </div>
      </div>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
