import {createContext,useContext} from 'react';
// Only the admin workspace supplies this capability from /market/status.
export const StockPreparation=createContext(false);
export function useRealStock(){return useContext(StockPreparation);}
export function useStockBase(){return useRealStock()?'/market/admin/stock':'/market/admin/sandbox';}
