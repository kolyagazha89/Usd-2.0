import {humanize} from './admin/AdminPrimitives';

export function displayCarName(car:any,fallback='Не указано'){if(!car)return fallback;const unknown=(value:any)=>!String(value??'').trim()||/^(импорт|неизвестно|не указано|автомобиль не указан|unknown|n\/a|—|-)$/i.test(String(value).trim());const model=String(car.model??'').trim();const brand=String(car.brand??'').trim();if(unknown(model))return unknown(brand)?fallback:brand;return [unknown(brand)?'':brand,model].filter(Boolean).join(' ')||fallback}
export function humanizeAuditKey(x:string){const m:Record<string,string>={stageId:'Этап',rowsCount:'Количество строк',historicalResults:'Исторический импорт',type:'Тип',title:'Название',functionCode:'Функция',scope:'Область',reason:'Причина',confirmation:'Подтверждение',status:'Статус',risk:'Риск',entity:'Раздел',before:'До изменения',after:'После изменения',sections:'Изменённые разделы',model:'Модель ассистента'};return m[x]??humanize(x)}
/**
 * Stored participant names are canonical data from the API.
 * Never re-transliterate them in the browser: the old character-by-character
 * implementation corrupted Latin y into "ы" and changed real names.
 * Archived aliases must also remain exactly as recorded.
 */
export function displayPersonName(value:any){
 return value==null?'':String(value).normalize('NFKC').trim().replace(/\s+/g,' ');
}
const BRAND_LOGO_CACHE='usd_brand_logo';
export function readBrandLogo(){try{return localStorage.getItem(BRAND_LOGO_CACHE)??''}catch{return''}}
export function cacheBrandLogo(url:string){try{localStorage.setItem(BRAND_LOGO_CACHE,url)}catch{}}
export function loadBrandLogo(url:string,onReady:(url:string)=>void){if(!url)return;const img=new Image();img.decoding='async';img.onload=()=>onReady(url);img.onerror=()=>{};img.src=url}
