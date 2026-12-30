export function postgresFullVenueAdapter(client:unknown,expectedStageId:string,environment?:Readonly<Record<string,string|undefined>>,identityMode?:'shared'|'exclusive'):{
  transaction<T>(callback:(tx:{stage(id:string):Promise<{id:string;status:string;isDeleted:boolean;resultsPublishedAt:unknown}|null>})=>Promise<T>,options?:{readOnly?:boolean}):Promise<T>;
};
