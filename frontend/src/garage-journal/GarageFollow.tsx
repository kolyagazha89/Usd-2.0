import {useEffect,useRef,useState} from 'react';
import {Bookmark,BookmarkCheck} from 'lucide-react';
import {apiDelete,apiGet,apiPut} from '../api';
import {Link} from '../public/PremiumUI';
import {garageFollowingLink,journalCarPath,journalLink} from './journal-api';

type FollowState={following:boolean};

export function FollowTarget({endpoint,returnTo,accountId,label,secondary=false}:{endpoint:string;returnTo:string;accountId?:string;label:string;secondary?:boolean}){
 const [following,setFollowing]=useState<boolean|null>(null);
 const [pending,setPending]=useState(false);
 const [error,setError]=useState('');
 const [available,setAvailable]=useState(true);
 const [retry,setRetry]=useState(0);
 const mounted=useRef(false);
 useEffect(()=>{
  mounted.current=true;
  return()=>{mounted.current=false};
 },[]);
 useEffect(()=>{
  if(!accountId)return;
  let live=true;
  apiGet<FollowState>(endpoint).then(state=>{if(live)setFollowing(state.following)}).catch(e=>{
   if(!live)return;
   if(e?.status===404){setAvailable(false);return}
   setError('Не удалось проверить подписку.');
  });
  return()=>{live=false};
 },[endpoint,accountId,retry]);
 async function toggle(){
  if(following===null||pending)return;
  setPending(true);setError('');
  try{
   const next=following?await apiDelete<FollowState>(endpoint):await apiPut<FollowState>(endpoint,{});
   if(mounted.current)setFollowing(next.following);
  }catch{if(mounted.current)setError('Не удалось изменить подписку. Попробуй ещё раз.')}
  finally{if(mounted.current)setPending(false)}
 }
 if(!accountId)return <Link className="u-btn u-quiet" to={'/login?next='+encodeURIComponent(returnTo)}>
  <Bookmark size={16} aria-hidden/>Войти и подписаться
 </Link>;
 if(!available)return null;
 return <div className="garage-follow">
  <div className="garage-journal-actions">
   {following!==null?<button type="button" className={'u-btn '+(following||secondary?'u-quiet':'u-primary')} aria-label={label}
    aria-pressed={following} aria-disabled={pending||undefined} onClick={()=>void toggle()}>
    {following?<BookmarkCheck size={16} aria-hidden/>:<Bookmark size={16} aria-hidden/>}
    {pending?'Сохраняем…':following?'Вы подписаны':'Подписаться'}
   </button>:error?<button type="button" className="u-btn u-quiet" onClick={()=>{setError('');setRetry(n=>n+1)}}>Повторить</button>:<span role="status">Загружаем подписку…</span>}
   {following!==null&&<Link className="u-text-link garage-follow-link" to={garageFollowingLink}>Мои подписки</Link>}
  </div>
  {error&&<p role="alert">{error}</p>}
 </div>;
}

export default function GarageFollow({carId,entryId,accountId}:{carId:string;entryId?:string;accountId?:string}){
 const endpoint=journalCarPath(carId)+'/follow';
 const returnTo=entryId?journalLink(carId,entryId):'/cars/'+encodeURIComponent(carId);
 return <FollowTarget key={JSON.stringify([carId,accountId])} endpoint={endpoint} returnTo={returnTo} accountId={accountId} label="Подписка на машину"/>;
}
