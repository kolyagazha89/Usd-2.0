import {ArrowDown,ArrowUp,RotateCcw} from 'lucide-react';
import {editablePublicNavigationItems,footerPublicNavigationGroups,hasFooterFallback,menuRouteAvailable,publishedMenuRows,visiblePublicNavigationItems,type EditableMenuItem,type NavigationAccess} from '../public/navigation-model';
import {usePublicResource} from '../public/use-public-resource';
import './navigation-settings.css';

type Props={navigation:any;onChange:(value:any)=>void};
export default function NavigationSettings({navigation,onChange}:Props){
 const access=usePublicResource<{settings:NavigationAccess}>('/site-settings/public?view=site');
 const settings=access.failed?undefined:access.data?.settings;
 const rows=editablePublicNavigationItems(navigation);
 const preview=visiblePublicNavigationItems(navigation,settings);
 const community=footerPublicNavigationGroups(navigation,settings).community;
 const publish=(next:EditableMenuItem[])=>onChange({...navigation,items:publishedMenuRows(next)});
 const edit=(index:number,change:Partial<EditableMenuItem>)=>publish(rows.map((item,i)=>i===index?{...item,...change}:item));
 const move=(from:number,to:number)=>{
  if(to<0||to>=rows.length||rows[from].implicit||rows[to].implicit)return;
  const next=[...rows];const [item]=next.splice(from,1);next.splice(to,0,item);publish(next);
 };
 return <div className="settings-section">
  <div className="settings-navigation-heading"><div><h2>Меню сайта</h2><p className="settings-help">Переименуйте разделы и расставьте их по порядку. Первые три доступных раздела появятся в нижнем меню телефона. Нажмите «Сохранить изменения».</p>
   <p className="settings-help">«Только в подвале» оставляет стандартную ссылку. Для своего названия и порядка выберите «В меню и подвале». Отключённые функции и магазин на паузе не показываются.</p></div>
   <button type="button" className="secondary-button compact" onClick={()=>publish(editablePublicNavigationItems(null))}><RotateCcw size={15}/>Сбросить порядок и названия</button></div>
  {access.loading&&<p role="status">Проверяем доступность разделов…</p>}
  {access.failed&&<p role="alert">Не удалось проверить функции сайта. Связанные ссылки скрыты в предпросмотре. <button className="secondary-button" type="button" onClick={access.retry}>Повторить</button></p>}
  <div className="settings-navigation-list" role="group" aria-label="Пункты меню">
   {rows.map((item,index)=><div className="settings-navigation-row" key={item.path}>
    <div className="settings-navigation-fields">
     <label>Название<input type="text" maxLength={48} value={item.label} disabled={item.implicit} onChange={event=>edit(index,{label:event.target.value})} aria-label={'Название пункта '+item.path}/></label>
     <small>{item.path}{settings&&!menuRouteAvailable(item.path,settings)&&' · Раздел сейчас недоступен'}</small>
    </div>
    {hasFooterFallback(item.path)?<label className="settings-navigation-placement">Размещение
     <select aria-label={'Размещение '+item.path} value={item.implicit?'footer':item.enabled?'menu':'hidden'}
      onChange={event=>edit(index,{implicit:event.target.value==='footer',enabled:event.target.value==='menu'})}>
      <option value="footer">Только в подвале</option><option value="menu">В меню и подвале</option><option value="hidden">Скрыть</option>
     </select>
    </label>:<label className="settings-navigation-toggle"><input type="checkbox" checked={item.enabled} onChange={event=>edit(index,{enabled:event.target.checked})} aria-label={'Показывать '+item.path}/>Показывать</label>}
    <div className="settings-navigation-order">
     <button type="button" className="icon-button" disabled={index===0||item.implicit} onClick={()=>move(index,index-1)} aria-label={'Поднять '+item.label}><ArrowUp size={17}/></button>
     <button type="button" className="icon-button" disabled={index===rows.length-1||rows[index+1]?.implicit} onClick={()=>move(index,index+1)} aria-label={'Опустить '+item.label}><ArrowDown size={17}/></button>
    </div>
   </div>)}
  </div>
  <div className="settings-navigation-preview"><strong>Предпросмотр публичного меню</strong>
   <nav aria-label="Предпросмотр меню">{preview.map(([path,label])=><span key={path}>{label}</span>)}{!preview.length&&<em>Все пункты скрыты — логотип и вход в кабинет останутся доступны.</em>}</nav>
   <strong>Подвал · Сообщество</strong>
   <nav aria-label="Предпросмотр сообщества">{community.map(([path,label])=><span key={path}>{label}</span>)}{!community.length&&<em>Нет доступных ссылок</em>}</nav>
  </div>
 </div>;
}
