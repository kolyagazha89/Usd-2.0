import {createContext} from 'react';

// Only the normal administrative home has a single first-data entry point.
export function isAdminDashboardEntry(path:string,customRoleId:unknown,venue:boolean){
 return !venue&&!customRoleId&&(path==='/admin'||path==='/admin/');
}
export const AdminDashboardEntryReady=createContext<(()=>void)|null>(null);
