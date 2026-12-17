import {useEffect,useRef,useState} from 'react';
import {apiGet,getVerifiedSession,type User} from '../api';
import {Link} from '../public/PremiumUI';
import {DraftUnavailable,draftPayload,draftStorageKey,forgetCartDraft,readCartDraft,rememberCartDraft,verifiedDraftCart} from './market-cart-draft';
import type {Cart,Product} from './market-model';
import type {MarketReceivingOptions} from './market-delivery-preview';

const sessionError='Не удалось подтвердить аккаунт. Попробуйте ещё раз.';
type DraftEntry=NonNullable<ReturnType<typeof readCartDraft>>;

export function MarketCartDraft({cart,account,disabled,commit,onRestored}:{
 cart:Cart;account:User;disabled?:boolean;commit:(next:Cart,before?:()=>void)=>boolean;onRestored:(receipt:string)=>void;
}){
 const buyer=account.id,empty=!cart.lines.length;
 const [offer,setOffer]=useState<DraftEntry|null>(null),[notice,setNotice]=useState('');
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const action=useRef<AbortController|null>(null);
 const [remembered,setRemembered]=useState<DraftEntry|null>(null);
 const slot=draftStorageKey(buyer);
 useEffect(()=>{
  if(!slot||cart.requestKey)return;
  let disposed=false,controller:AbortController|undefined;
  const sync=async()=>{
   controller?.abort();
   const check=new AbortController();controller=check;
   const pending=readCartDraft(buyer);
   const assign=empty?setOffer:setRemembered;
   if(!pending){assign(null);return}
   const timeout=window.setTimeout(()=>check.abort(),8000);
   try{
    const identity=await getVerifiedSession(check.signal).catch(()=>null);
    if(!disposed&&!check.signal.aborted&&controller===check)
     assign(identity?.sub===buyer&&readCartDraft(buyer)?.raw===pending.raw?pending:null);
   }finally{window.clearTimeout(timeout)}
  };
  const changed=(event:StorageEvent)=>{if(!event.key||event.key===slot){(empty?setOffer:setRemembered)(null);void sync()}};
  const becameVisible=()=>{if(document.visibilityState==='visible')void sync()};
  void sync();
  window.addEventListener('storage',changed);
  document.addEventListener('visibilitychange',becameVisible);
  return ()=>{
   disposed=true;controller?.abort();
   window.removeEventListener('storage',changed);
   document.removeEventListener('visibilitychange',becameVisible);
  };
 },[buyer,cart.requestKey,empty,slot]);
 useEffect(()=>()=>action.current?.abort(),[buyer]);
 async function perform(task:(signal:AbortSignal)=>Promise<void>){
  if(action.current||disabled)return;
  const controller=new AbortController();action.current=controller;
  const timeout=window.setTimeout(()=>controller.abort(),12000);
  setError('');setNotice('');setBusy(true);
  try{
   const identity=await getVerifiedSession(controller.signal).catch(()=>null);
   if(identity?.sub!==buyer||controller.signal.aborted)throw new DraftUnavailable(sessionError);
   await task(controller.signal);
  }catch(error){
   if(action.current===controller)setError(error instanceof DraftUnavailable?error.message:'Не удалось проверить сохранённую корзину. Попробуйте ещё раз.');
  }finally{
   window.clearTimeout(timeout);
   if(action.current===controller){action.current=null;setBusy(false)}
  }
 }
 if(!slot||cart.requestKey)return empty?<Link className="usd-retail-cta" to="/market">Выбрать мерч</Link>:null;
 const discard=(entry:DraftEntry)=>perform(async signal=>{
  signal.throwIfAborted();
  if(!forgetCartDraft(buyer,entry.raw)){
   setOffer(null);setRemembered(null);
   throw new DraftUnavailable('Сохранённая корзина уже изменилась. Откройте её снова.');
  }
  setOffer(null);setRemembered(null);setNotice('Сохранённая корзина удалена с устройства.');
 });
 if(empty)return <>
  {offer&&<div className="u-actions" aria-label="Сохранённая корзина">
   <button type="button" className="usd-retail-cta" disabled={busy||disabled} onClick={()=>void perform(async signal=>{
    const same=()=>readCartDraft(buyer)?.raw===offer.raw;
    if(!same()){setOffer(null);throw new DraftUnavailable('Сохранённая корзина изменилась или её срок истёк.')}
    const requireOpen=async()=>{
     signal.throwIfAborted();
     const status=await apiGet<{enabled:boolean;storefrontOpen:boolean}>('/market/status');
     signal.throwIfAborted();
     if(status?.enabled!==true||status.storefrontOpen!==true)throw new DraftUnavailable('Магазин сейчас закрыт. Сохранённая корзина останется в этом браузере.');
    };
    const read=async <T,>(path:string)=>{
     signal.throwIfAborted();
     try{return await apiGet<T>(path)}
     catch(e){
      if([404,409].includes((e as {status:number})?.status))await requireOpen();
      throw e;
     }
    };
    await requireOpen();
    const result=await verifiedDraftCart(offer.draft,
     id=>read<Product>('/market/catalog/'+encodeURIComponent(id)),
     basket=>read<MarketReceivingOptions>('/market/receiving-options?'+new URLSearchParams({basket})),signal);
    signal.throwIfAborted();
    if((await getVerifiedSession(signal).catch(()=>null))?.sub!==buyer||signal.aborted)throw new DraftUnavailable(sessionError);
    if(!same()||!commit({...result.cart,savedFor:buyer,draftExpiresAt:offer.draft.expiresAt}))throw new DraftUnavailable('Корзина или аккаунт изменились. Проверьте текущую корзину.');
    onRestored(result.receivingChanged?'Корзина восстановлена. Выберите другой способ получения.':'Корзина восстановлена.');
   })}>{busy?'Проверяем корзину…':'Восстановить корзину'}</button>
   <button type="button" className="usd-retail-text-action" disabled={busy||disabled} onClick={()=>void discard(offer)}>Удалить сохранённую корзину</button>
  </div>}
  {notice&&<p role="status">{notice}</p>}
  {error&&<p className="usd-retail-feedback" role="alert">{error}</p>}
  <Link className={offer?'u-btn u-quiet':'usd-retail-cta'} to="/market">Выбрать мерч</Link>
 </>;
 const valid=draftPayload(cart);
 if(!valid)return null;
 const stored=remembered&&JSON.stringify(draftPayload(cart,Date.now(),remembered.draft.expiresAt))===remembered.raw&&
  remembered.draft.expiresAt>Date.now();
 return <>
  {stored&&!busy?<button type="button" className="usd-retail-text-action" disabled={disabled} onClick={()=>void discard(remembered)}>Удалить сохранённую копию</button>:
   <button type="button" className="usd-retail-text-action" disabled={busy||disabled} onClick={()=>void perform(async signal=>{
    signal.throwIfAborted();
    const target={...cart,savedFor:buyer};
    if(!commit(target,()=>{
     try{
      const entry=rememberCartDraft(buyer,cart);
      if(!entry)throw new Error('Invalid draft');
      target.draftExpiresAt=entry.draft.expiresAt;setRemembered(entry);
      setNotice('Корзина сохранена в этом браузере на 2 дня.');
     }catch{throw new DraftUnavailable('Браузер не разрешил сохранить корзину. Товары остались в этой вкладке.')}
    }))throw new DraftUnavailable('Корзина или аккаунт изменились. Нажмите «Сохранить» ещё раз.');
   })}>{busy?'Проверяем аккаунт…':'Сохранить в этом браузере'}</button>}
  {stored&&notice&&<p role="status" className="usd-retail-muted">{notice}</p>}
  {error&&<p className="usd-retail-feedback" role="alert">{error}</p>}
 </>;
}
