import type pg from 'pg';
export function admitLegacyProgrammeReturn(client:pg.Client,stageId:string,recheckAuthority?:()=>Promise<boolean>):Promise<void>;
