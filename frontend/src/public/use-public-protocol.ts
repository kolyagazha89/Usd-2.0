import {useEffect, useMemo, useState} from 'react';
import {apiGet, listData} from '../api';
import {protocolQuery, protocolScope, readProtocol, type ProtocolScope} from './public-protocol';
import {groupProtocol} from './scoreboard-model';

type Snapshot = {scope:ProtocolScope; stageId:string; rows:any[]; failed:boolean};

/** The URL selects the scope. Only a response for that exact scope may supply
 * rows, badges or filters; never render the previous year under a new select. */
export function usePublicProtocol(path:string, stages:any[], ready:boolean, go:(path:string)=>void) {
  const [revision,retry] = useState(0);
  const [snapshot,setSnapshot] = useState<Snapshot>();
  const scope = useMemo(() => protocolScope(ready ? stages : [], new URLSearchParams(path.split('?')[1])), [ready,stages,path]);
  const current = ready && snapshot?.scope===scope ? snapshot : undefined;

  useEffect(() => {
    if (!ready) return;
    let active = true;
    setSnapshot(undefined);
    readProtocol(scope, async id => active ? listData<any>(await apiGet('/results/stage/'+encodeURIComponent(id))) : [])
      .then(({stageId,rows}) => {
        if (!active || location.pathname+location.search!==path) return;
        const params = new URLSearchParams(location.search);
        const next = protocolQuery(params, params.has('direction') || params.has('class') ? groupProtocol(rows) : []);
        if (!scope.season) next.delete('season');
        if (scope.season && !scope.cleared && !scope.unavailable) {
          if (stageId) next.set('stageId',stageId);
          else next.delete('stageId');
        }
        if (next.toString()!==params.toString()) {
          history.replaceState(history.state,'',location.pathname+(next.size?'?'+next:'')+location.hash);
        }
        setSnapshot({scope,stageId,rows,failed:false});
      })
      .catch(() => {
        if (active) setSnapshot({scope,stageId:scope.stageId,rows:[],failed:true});
      });
    return () => {active=false};
  }, [scope,path,ready,revision]);

  function select(field:'season'|'stageId', value:string) {
    const params = new URLSearchParams(location.search);
    if (field==='season') params.delete('stageId');
    if (value || field==='stageId') params.set(field,value);
    else params.delete(field);
    const next = '/results'+(params.size?'?'+params:'');
    if (location.pathname+location.search!==next) go(next);
  }
  return {
    scope, select, stageId:current?.stageId ?? scope.stageId, rows:current?.rows ?? [],
    loading:ready && !current, failed:current?.failed ?? false, retry:()=>retry(v=>v+1),
  };
}
