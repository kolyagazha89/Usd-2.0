export const normalizeStage=(v:Record<string,unknown>,includeSeason=true)=>({stageKind:String(v.stageKind||'REGULAR'),name:String(v.name??'').trim(),city:v.city===undefined?undefined:String(v.city??'').trim(),date:v.date?String(v.date).slice(0,10)+'T12:00:00':undefined,startTimeMsk:String(v.startTimeMsk??'10:00'),status:String(v.status||'DRAFT'),registrationOpen:!!v.registrationOpen,venue:v.venue===undefined?undefined:(String(v.venue??'').trim()||(includeSeason?undefined:null)),address:v.address===undefined?undefined:(String(v.address??'').trim()||(includeSeason?undefined:null)),description:v.description?String(v.description).trim():undefined,...(includeSeason&&v.seasonId?{seasonId:v.seasonId}:{})});

/** Form defaults are for display, not edits to an existing stage. */
export function changedStageFields(values:Record<string,unknown>,original:Record<string,unknown>){
 const current=normalizeStage(values,false);
 const baseline=normalizeStage(original,false);
 return Object.fromEntries(Object.entries(current).filter(([field,value])=>
  value!==undefined&&value!==baseline[field as keyof typeof baseline]));
}
