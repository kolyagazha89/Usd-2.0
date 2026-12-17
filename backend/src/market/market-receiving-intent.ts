export const marketReceivingMethods=['PICKUP','EVENT','COURIER'] as const;
export type MarketReceivingMethod=typeof marketReceivingMethods[number];

export function receivingIntent(method:unknown,stageId:unknown):{receivingMethod:MarketReceivingMethod|null;receivingStageId:string|null}|null{
 if(method==null&&stageId==null)return {receivingMethod:null,receivingStageId:null}; // legacy
 const receivingMethod=marketReceivingMethods.find(value=>value===method);
 if(!receivingMethod)return null;
 if(receivingMethod==='EVENT'){
  if(typeof stageId!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(stageId))return null;
  return {receivingMethod,receivingStageId:stageId};
 }
 return stageId==null?{receivingMethod,receivingStageId:null}:null;
}
