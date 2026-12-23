type DeskCheckout={warehouseId:string;method:string;eventId:string|null}|null;

export function deskOrderScope(warehouseId:string,checkout:DeskCheckout,configuredStageId:string|null){
 if(!checkout||checkout.warehouseId!==warehouseId)return null;
 if(checkout.method==='PICKUP'&&checkout.eventId===null)return {warehouseId,method:'PICKUP' as const,eventRef:''};
 if(checkout.method==='EVENT'&&configuredStageId&&checkout.eventId===configuredStageId){
  return {warehouseId,method:'EVENT' as const,eventRef:configuredStageId};
 }
 return null;
}

export function deskRoute(method:string,path:string){
 return (method==='GET'&&path==='/market/sandbox/desk')||
  (['GET','POST'].includes(method)&&/^\/market\/sandbox\/desk\/[a-z0-9_-]+$/.test(path))||
  (method==='GET'&&path==='/market/sandbox/desk/pickup-proof/context')||
  (method==='POST'&&/^\/market\/sandbox\/desk\/pickup-proof\/(?:preview|issue|orders\/[a-z0-9_-]+\/ready)$/.test(path));
}
