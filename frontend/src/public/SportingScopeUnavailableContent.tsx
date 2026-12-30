import {ArrowUpRight} from 'lucide-react';
import type {User} from '../api';
import {PremiumProvider,PremiumHeader} from './PremiumShell';
import {Link as PublicLink} from './PremiumUI';
import {publicHeaderNavigationItems} from './navigation-model';
import {sportScopeSwitchPath} from './sporting-context';
import './sporting-context-guard.css';

export default function SportingScopeUnavailableContent({path,go,user,invalid}:{path:string;go:(path:string)=>void;user?:User|null;invalid:boolean}){
 const destination=sportScopeSwitchPath(path,'RU').split('?')[0];
 return <PremiumProvider go={go}><div className="usd usd-live"><PremiumHeader route={path} go={go} user={user} items={publicHeaderNavigationItems(undefined)} settings={{}}/><main id="public-content" tabIndex={-1} className="u-container usd-sport-unavailable"><section className="p-empty" role="status"><h1>{invalid?'Неверная спортивная серия':'Спортивная серия пока недоступна'}</h1><p>{invalid?'Проверьте ссылку и выберите доступный раздел.':'Календарь, результаты и рекорды этой серии ещё не открыты. Мы не показываем вместо них данные другой страны.'}</p><PublicLink to={destination} className="u-btn">Перейти к разделу России <ArrowUpRight size={16} aria-hidden/></PublicLink></section></main></div></PremiumProvider>;
}
