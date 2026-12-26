import {usePublicResource} from '../public/use-public-resource';

export function useMarketStatus(pilot=true){
 const status=usePublicResource<{enabled:boolean;storefrontOpen:boolean;sandbox?:boolean;eventPickupProof?:boolean;stockOperations?:boolean;commercial?:boolean}>(pilot?'/market/status':'');
 const invalid=pilot&&(typeof status.data?.enabled!=='boolean'||
  (status.data.enabled&&typeof status.data.storefrontOpen!=='boolean'));
 return {...status,failed:status.failed||(!status.loading&&invalid)};
}
