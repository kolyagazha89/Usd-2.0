export function marketOrderPage(raw:string|null){
 return raw&&/^(0|[1-9]\d?)$/.test(raw)?Number(raw):0;
}

/** Context is only an order-list page number, never a return URL. */
export function marketOrderListPath(raw:string|null){
 const page=marketOrderPage(raw);
 return page?'/market/orders?page='+page:'/market/orders';
}

export function marketOrderDetailPath(id:string,page=0){
 const order='/market/orders/'+encodeURIComponent(id);
 return Number.isInteger(page)&&page>=1&&page<=99?order+'?fromPage='+page:order;
}
