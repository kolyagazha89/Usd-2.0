import {registerPrivateMediaUrl,releasePrivateMediaUrl as releaseTrustedMediaUrl,clearPrivateMediaUrls} from './private-media-urls';
import {resolveUsdApiBase} from './venue-api-config';
import {createInFlightReads} from './public/in-flight-reads';
import {fetchWithPublicReadRetry,publicSettingsRetryAt} from './public-read-retry';
const venueRuntime = window as Window & {__USD_VENUE_MODE__?:unknown;__USD_VENUE_API_BASE__?:unknown};
const API_BASE = resolveUsdApiBase(import.meta.env.VITE_API_URL as string|undefined,
  venueRuntime.__USD_VENUE_MODE__,venueRuntime.__USD_VENUE_API_BASE__);

type ApiError = Error & { status?: number; retryAt?: number; debug?: string; responseBody?: unknown; requestPath?: string };
let accessToken: string | null = null;
let refreshPromise: Promise<AuthResponse | null> | null = null;
let logoutPromise: Promise<void> | null = null;
let loginInProgress = false;
// These promises settle only after both response headers (Set-Cookie) and body.
const pendingAuthRequests = new Set<Promise<AuthResponse>>();
// Prevent an in-flight refresh response from restoring credentials after logout.
let authGeneration = 0;
function notifyAuthContextChange(){
  if(typeof window!=='undefined')window.dispatchEvent(new (window.Event??Event)('usd:auth-context-changed'));
}
const publicReads=createInFlightReads();
const coalesciblePublicRead=/^\/(?:stages\/public(?:\/[^/?]+)?|results\/stage\/[^/?]+|records\/current|site-settings\/public|participants\/directory)(?:\?.*)?$/;
// Cleanup of the pre-cookie auth scheme; storage may be disabled.
function purgeLegacyRefreshToken(){try{window.localStorage.removeItem('usd_refresh_token')}catch{/* blocked storage */}}

export type Role = 'ADMIN' | 'PARTICIPANT';
export type CustomRoleInfo = { id:string; key:string; name:string; permissions:Record<string,string[]> };
export type User = { id:string; email:string; sportAuthorityMode?:'LEGACY_RU'|'SCOPED'; name?:string|null; role:Role; emailVerifiedAt?:string|null; participantId?:string|null; customRoleId?:string|null; customRole?:CustomRoleInfo|null };
export type AuthResponse = { success?:boolean; accessToken:string; user:User };
export type DashboardStage = {
  id:string;stageNumber:number;calendarNumber?:number|null;stageKind?:string;
  name:string;city:string|null;date:string;status?:string;
};
export type Dashboard = {
  success:boolean; generatedAt:string;
  overview:{participants:number;cars:number;stages:number;registrations:number;results:number;records:number;appearances?:number;currentRecords?:number};
  currentStage:(DashboardStage & {registrationOpen:boolean;status:string})|null;
  attention:{openStages:number;pendingInspections:number;failedInspections:number;resultsToday:number;activeDisqualifications:number;unresolvedImports:number};
  activeRegistrationStats:{registrations:number;participants:number;cars:number};
  upcomingStages:Array<DashboardStage & {registrationOpen:boolean}>;
  recentStages:DashboardStage[];
};

/** Public CA download: one mobile-friendly link from the online USD API. */
export function venueCertificateDownloadUrl(format:'cer'|'crt',sha256?:string):string{
  return API_BASE.replace(/\/$/,'')+'/stages/venue/certificate/download/'+format+(sha256?'?sha256='+encodeURIComponent(sha256):'');
}
export function venueCertificateInstallUrl(sha256:string):string{
  return API_BASE.replace(/\/$/,'')+'/stages/venue/certificate/install?sha256='+encodeURIComponent(sha256);
}

const REQUEST_TIMEOUT_MS = 30_000;
// Only anonymous auth endpoints should bypass refresh. Historical-profile
// search/link and authenticated account settings also live under /auth.
const PUBLIC_AUTH_ENDPOINT = /^\/auth\/(?:login|register|refresh|logout|forgot-password|reset-password|verify-email|resend-verification|confirm-email-change)(?:[/?]|$)/;

async function request<T>(path:string, init:RequestInit={}, retry=true):Promise<T>{
  const generation=authGeneration;
  const headers=new Headers(init.headers);
  if(init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type','application/json');
  if(accessToken) headers.set('Authorization',`Bearer ${accessToken}`);
  const sessionBound=headers.has('Authorization');

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), path.startsWith('/admin/permanent-deletion/') ? 120_000 : REQUEST_TIMEOUT_MS);

  try {
    const response=await fetchWithPublicReadRetry(path,`${API_BASE}${path}`,{
      ...init,
      headers,
      credentials:'include',
      signal:init.signal ?? controller.signal,
    });

    if(response.status===401 && retry && !PUBLIC_AUTH_ENDPOINT.test(path)){
      if(generation!==authGeneration)throw new Error('Сеанс завершён. Повторите вход.');
      const refreshed=await refresh();
      if(refreshed && generation===authGeneration) return request<T>(path,init,false);
      if(generation!==authGeneration)throw new Error('Сеанс завершён. Повторите вход.');
    }

    const data=await response.json().catch(()=>({}));
    if(sessionBound && generation!==authGeneration && !PUBLIC_AUTH_ENDPOINT.test(path))throw new Error('Сеанс завершён. Повторите вход.');
    if(!response.ok){
      const e=new Error(data?.message ?? 'Произошла ошибка запроса') as ApiError;
      e.status=response.status;
      if(response.status===429&&(init.method??'GET')==='GET')e.retryAt=publicSettingsRetryAt(path,response);
      e.responseBody=data;
      e.requestPath=path;
      if(new URLSearchParams(window.location.search).get('debug')==='1'){
        e.debug=JSON.stringify({type:'http_error',method:init.method??'GET',url:path,status:response.status,response:data},null,2);
        console.error('[USD DEBUG]',e.debug);
      }
      throw e;
    }
    return data as T;
  } catch (error) {
    const e=error as ApiError;
    if(new URLSearchParams(window.location.search).get('debug')==='1' && !e.debug){
      e.requestPath=path;
      e.debug=JSON.stringify({type:e.name==='AbortError'?'timeout':'network_or_browser_error',method:init.method??'GET',url:path,message:e.message,name:e.name,online:navigator.onLine,userAgent:navigator.userAgent,origin:window.location.origin,apiBase:API_BASE},null,2);
      console.error('[USD DEBUG]',e.debug,error);
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}
export function listData<T=any>(data:any):T[]{ if(Array.isArray(data)) return data; if(Array.isArray(data?.items)) return data.items; if(Array.isArray(data?.data)) return data.data; if(Array.isArray(data?.results)) return data.results; return []; }
function requestAuth(path:string,init:RequestInit){
  const pending=request<AuthResponse>(path,init,false);
  pendingAuthRequests.add(pending);
  void pending.then(()=>pendingAuthRequests.delete(pending),()=>pendingAuthRequests.delete(pending));
  return pending;
}
export async function login(email:string,password:string){
  purgeLegacyRefreshToken();
  if(loginInProgress)throw new Error('Вход уже выполняется. Дождитесь завершения запроса.');
  loginInProgress=true;
  try{
    if(logoutPromise)await logoutPromise;
    const generation=++authGeneration;
    accessToken=null;
    clearPrivateMediaUrls();
    notifyAuthContextChange();
    // Generation checks cannot undo an older response's Set-Cookie. Finish
    // refresh before login, and prevent new refreshes until login settles.
    if(refreshPromise)await refreshPromise;
    if(generation!==authGeneration)throw new Error('Сеанс был завершён во время входа. Повторите попытку.');
    const r=await requestAuth('/auth/login',{method:'POST',body:JSON.stringify({email,password})});
    if(generation!==authGeneration)throw new Error('Сеанс был завершён во время входа. Повторите попытку.');
    accessToken=r.accessToken;
    return r.user;
  }finally{loginInProgress=false;}
}
export async function refresh(){
  purgeLegacyRefreshToken();
  if(logoutPromise||loginInProgress)return null;
  if(refreshPromise)return refreshPromise;
  const generation=authGeneration;
  const pending=requestAuth('/auth/refresh',{method:'POST'})
    .then(r=>{
      if(generation!==authGeneration)return null;
      accessToken=r.accessToken;
      return r;
    }).catch((error:ApiError)=>{
      if(generation!==authGeneration)return null;
      accessToken=null;
      if(error.status===401){clearAuthSession();window.dispatchEvent(new Event('usd:session-expired'));}
      return null;
    }).finally(()=>{if(refreshPromise===pending)refreshPromise=null;});
  refreshPromise=pending;
  return pending;
}
export function clearAuthSession(){
  authGeneration++;
  publicReads.clear();
  refreshPromise=null;
  accessToken=null;
  clearPrivateMediaUrls();
  purgeLegacyRefreshToken();
  notifyAuthContextChange();
}
export async function logout(){
  if(logoutPromise)return logoutPromise;
  // Clear immediately, before the remote request: pending refreshes must not
  // repopulate the session while the network request is still in flight.
  const inFlight=[...pendingAuthRequests];
  clearAuthSession();
  // Cookie-only credentials are never exposed to JS. Wait until all older
  // Set-Cookie responses settle, then revoke the family holding the newest
  // browser cookie. New logins wait for this cleanup before starting.
  const pending=(async()=>{
    await Promise.allSettled(inFlight);
    try{await request('/auth/logout',{method:'POST'},false)}
    catch{/* An offline sign-out still clears the local access token. */}
  })().finally(()=>{if(logoutPromise===pending)logoutPromise=null});
  logoutPromise=pending;
  return pending;
}
export async function me(){return request<User>('/auth/me');}
/** Read the guard's current authenticated identity, not cached cabinet state. */
export function getVerifiedSession(signal:AbortSignal){
 return request<{sub:string;participantId?:string}>('/auth/me',{cache:'no-store',signal});
}
// On a venue network keep the permanent sport locator out of HTTP request URLs.
export function readVenueSportsPass<T>(stageId:string,token:string){
 return request<T>('/inspections/venue-pass?stageId='+encodeURIComponent(stageId),{cache:'no-store',headers:{'X-USD-Sport-Locator':token}});
}
export async function getDashboard(){return request<Dashboard>('/statistics/dashboard');}
export async function getStageStatistics(stageId:string){return request<any>('/statistics/stages/'+encodeURIComponent(stageId));}
export async function getDataQuality(){return request<{success:boolean;generatedAt:string;counts:{total:number;error:number;warning:number;info:number};healthy:boolean;issues?:any[]}>('/statistics/data-quality/report');}
export async function prepareHistoricalImport(){return apiPost<any>('/imports/historical/prepare',{});}
export async function getAudit(page=1,limit=50,entity='',action='',filters:{search?:string;from?:string;to?:string}={}){const q=new URLSearchParams({page:String(page),limit:String(limit)});if(entity)q.set('entity',entity);if(action)q.set('action',action);if(filters.search)q.set('search',filters.search);if(filters.from)q.set('from',filters.from);if(filters.to)q.set('to',filters.to);return request<any>(`/statistics/audit?${q}`);}
// Probing a mounted writer must not replace its unsaved DOM with an auth screen.
 // Every write and normal protected read still use the original refresh protocol.
export async function readMountedJournalCapabilities<T>(base:string){return request<T>(base+'/mine?page=0',{cache:'no-store'},false);}
export async function apiGet<T=any>(path:string){return coalesciblePublicRead.test(path)?publicReads.run(authGeneration+':'+path,()=>request<T>(path)):request<T>(path);}
// Resolve an uncertain owner mutation from current private data, never a cached cabinet response.
export function readFreshStudioCabinet<T>(){return request<T>('/studio-applications/me/cabinet',{cache:'no-store'});}
// Starting a studio reader must not join an older in-flight settings request.
export function apiGetFreshStudioSettings<T>(){return request<T>('/site-settings/public?view=site',{cache:'no-store'});}
export function apiGetFreshStudioCompactSettings<T>(){return request<T>('/site-settings/public?view=compact',{cache:'no-store'});}
export function apiReadStudioCatalog<T>(path:string){return request<T>(path,{cache:'no-store'});}
export async function apiPost<T=any>(path:string,body:any){return request<T>(path,{method:'POST',body:JSON.stringify(body)});}
/** Financial/other one-shot writes must not be automatically repeated after a 401. */
export async function apiPostOnce<T=unknown>(path:string,body:unknown){return request<T>(path,{method:'POST',body:JSON.stringify(body)},false);}
/** Test-only provider intent: unlike general POST, a lost response must never be resubmitted by this client. */
export async function apiPostTestPostIssue<T>(path:string,body:unknown){return request<T>(path,{method:'POST',body:JSON.stringify(body)},false);}
export async function apiPatch<T=any>(path:string,body:any){return request<T>(path,{method:'PATCH',body:JSON.stringify(body)});}
/** CAS edit: never automatically replay a mutation after authentication failure. */
export async function apiPatchOnce<T=unknown>(path:string,body:unknown){return request<T>(path,{method:'PATCH',body:JSON.stringify(body)},false);}
// Explicit notification navigation needs an immediately admitted receipt; never replay it after route/session changes.
export async function markAdminInboxReadOnce(id:string){return request<{success:boolean}>('/admin/inbox/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({status:'READ'})},false);}
export async function apiPut<T=any>(path:string,body:any){return request<T>(path,{method:'PUT',body:JSON.stringify(body)});}
/** Explicit CAS writes require a fresh read before repeating even an auth rejection. */
export async function apiPutOnce<T=unknown>(path:string,body:unknown){return request<T>(path,{method:'PUT',body:JSON.stringify(body)},false);}
export async function apiDelete<T=any>(path:string){return request<T>(path,{method:'DELETE'});}

export function releasePrivateMediaUrl(url:string){releaseTrustedMediaUrl(url);}
export async function getPrivateMediaObjectUrl(targetType:string,targetId:string):Promise<string>{
  return getPrivateMediaAtPath('/media/private-file/'+encodeURIComponent(targetType)+'/'+encodeURIComponent(targetId));
}
const studioPhotoPath=(studioId:string)=>'/studio-applications/me/cabinet/'+encodeURIComponent(studioId)+'/photos';
export function uploadStudioWorkPhoto(studioId:string,file:File){
  const form=new FormData();
  form.append('file',file);
  return request<{id:string}>(studioPhotoPath(studioId),{method:'POST',body:form});
}
export function uploadStudioLogo(studioId:string,file:File){
  const form=new FormData();form.append('file',file);
  return request<{id:string}>('/studio-applications/me/cabinet/'+encodeURIComponent(studioId)+'/logo',{method:'POST',body:form});
}
export function getPrivateStudioWorkPhoto(studioId:string,photoId:string){
  return getPrivateMediaAtPath(studioPhotoPath(studioId)+'/'+encodeURIComponent(photoId));
}
// Wiki manuscripts and images have their own authority; never reuse public
// editorial SITE_ASSET upload or garage photo access for private drafts.
export function apiReadWiki<T>(path:string){return request<T>(path,{cache:'no-store'});}
export function uploadWikiContributionPhoto(id:string,file:File){
 const form=new FormData();form.append('file',file);
 return request<{id:string}>('/wiki/me/'+encodeURIComponent(id)+'/photos',{method:'POST',body:form});
}
export function getPrivateWikiContributionPhoto(scope:'me'|'admin'|'admin-published',id:string,photoId:string){
 return getPrivateMediaAtPath('/wiki/'+(scope==='admin-published'?'admin':scope)+'/'+encodeURIComponent(id)+(scope==='admin-published'?'/published':'')+'/photos/'+encodeURIComponent(photoId));
}
export function getPublicWikiContributionPhoto(id:string,photoId:string){
 return API_BASE+'/wiki/public/'+encodeURIComponent(id)+'/photos/'+encodeURIComponent(photoId);
}

export function getCommercialMarketDocumentUrl(order:string,kind:'waybill'|'barcode'){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(order)||!['waybill','barcode'].includes(kind))return Promise.reject(new Error('Некорректный документ СДЭК.'));
  return getPrivateMediaAtPath('/market/admin/commercial/orders/'+encodeURIComponent(order)+'/delivery/documents/'+kind,'application/pdf');
}
export function getMarketWaybillUrl(order:string){return getPrivateMediaAtPath('/market/admin/sandbox/cdek/'+encodeURIComponent(order)+'/waybill/pdf','application/pdf');}
async function getPrivateMediaAtPath(path:string,expectedMime?:string):Promise<string>{
  const read=async(retry:boolean):Promise<string>=>{
    const generation=authGeneration;
    const headers=new Headers();
    if(accessToken)headers.set('Authorization',`Bearer ${accessToken}`);
    const response=await fetch(`${API_BASE}${path}`,{headers,credentials:'include'});
    if(response.status===401&&retry){
      if(generation!==authGeneration)throw new Error('Сеанс завершён. Повторите вход.');
      const renewed=await refresh();
      if(renewed && generation===authGeneration)return read(false);
      if(generation!==authGeneration)throw new Error('Сеанс завершён. Повторите вход.');
    }
    if(generation!==authGeneration)throw new Error('Сеанс завершён. Повторите вход.');
    if(!response.ok)throw new Error('Не удалось получить медиафайл ('+response.status+')');
    if(expectedMime&&response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==expectedMime)throw new Error('Неверный тип файла.');
    const blob=await response.blob();
    if(generation!==authGeneration)throw new Error('Сеанс завершён. Повторите вход.');
    const url=URL.createObjectURL(blob);
    registerPrivateMediaUrl(url);
    return url;
  };
  if(!accessToken){
    const generation=authGeneration;
    const refreshed=await refresh();
    if(generation!==authGeneration)throw new Error('Сеанс завершён. Повторите вход.');
    if(!refreshed)throw new Error('Для просмотра файла необходимо войти в аккаунт.');
  }
  return read(true);
}
export async function getMediaUrl(targetType:string,targetId:string){
  if(targetType==='SITE_ASSET')return `${API_BASE}/media/public-file/${encodeURIComponent(targetType)}/${encodeURIComponent(targetId)}`;
  return getPrivateMediaObjectUrl(targetType,targetId);
}

export async function getSiteSettings(){return apiGet<any>('/site-settings');}
export async function getPublicSiteSettings(){return apiGet<any>('/site-settings/public');}
export async function updateSiteSettings(body:any){return apiPatch<any>('/site-settings',body);}
export async function prepareMediaUpload(targetType:string,targetId:string,contentType:string){return apiPost<any>('/media/prepare',{targetType,targetId,contentType});}
export async function completeMediaUpload(uploadToken:string){return apiPost<any>('/media/complete',{uploadToken});}
export async function getPublicMediaUrl(targetType:string){const r=await apiGet<{success:boolean;url:string}>(`/media/public/${encodeURIComponent(targetType)}/default`);return r.url;}
export function getPublicEntityPhotoUrl(targetType:'PARTICIPANT_PHOTO'|'CAR_PHOTO',targetId:string){return `${API_BASE}/media/public-file/${encodeURIComponent(targetType)}/${encodeURIComponent(targetId)}`;}

export async function getGoogleStatus(){return request<any>('/google/status');}
export async function connectGoogle(){const r=await request<{success:boolean;authorizationUrl:string}>('/google/connect');window.location.href=r.authorizationUrl;}
export async function getGoogleSpreadsheets(){return request<any>('/google/spreadsheets');}
export async function getGoogleSpreadsheet(id:string){return request<any>('/google/spreadsheets/'+encodeURIComponent(id));}
export async function getGoogleSheetValues(id:string,sheet:string){return request<any>('/google/spreadsheets/'+encodeURIComponent(id)+'/values?sheet='+encodeURIComponent(sheet));}

export async function findHistoricalProfileCandidates(fullName:string){
  return apiPost<any>('/auth/profile/historical-candidates',{fullName});
}
export async function linkHistoricalProfile(participantId:string){
  return apiPost<any>('/auth/profile/link-historical',{participantId});
}



export async function uploadSiteAsset(assetKey:string,file:File){
  if(!file.type) throw new Error('Не удалось определить тип изображения');
  if(file.size<=0) throw new Error('Файл пустой');
  if(file.size>10*1024*1024) throw new Error('Размер изображения не должен превышать 10 МБ');
  const debug=new URLSearchParams(window.location.search).get('debug')==='1';
  const log=(step:string,extra:any={})=>{if(debug)console.info('[USD MEDIA DEBUG]',JSON.stringify({step,assetKey,file:{name:file.name,type:file.type,size:file.size},...extra},null,2));};
  log('start');
  try{
    const prepared=await apiPost<any>('/media/prepare',{targetType:'SITE_ASSET',targetId:assetKey,contentType:file.type});
    log('prepared',{uploadTokenPresent:Boolean(prepared?.uploadToken),preparedKeys:Object.keys(prepared??{})});
    await request<any>('/media/upload',{method:'PUT',headers:{'Content-Type':file.type,'X-Upload-Token':prepared.uploadToken},body:file},false);
    log('uploaded');
    // /media/upload validates and completes the upload on the API side.
    log('completed');
    const url=`${API_BASE}/media/public-file/SITE_ASSET/${encodeURIComponent(assetKey)}`;
    log('view_ready',{url});
    return { url, publicPath:url };
  }catch(error){
    log('failed',{error:String(error),debug:(error as ApiError)?.debug});
    throw error;
  }
}
export async function getPublicSiteAsset(assetKey:string){return {success:true,url:`${API_BASE}/media/public-file/SITE_ASSET/${encodeURIComponent(assetKey)}`};}

/** Private RustFS team gallery upload, scoped to one existing post.
 * Do not expose a draft image on the public site until ADMIN publishes.
 */
export async function uploadTeamPostPhoto(postId:string,file:File):Promise<string>{
  const allowed=['image/jpeg','image/png','image/webp'];
  if(!/^[0-9a-f-]{36}$/i.test(postId))throw new Error('Сначала сохраните публикацию');
  if(!allowed.includes(file.type))throw new Error('Разрешены только JPG, PNG и WebP');
  if(file.size<=0||file.size>10*1024*1024)throw new Error('Размер фотографии: не более 10 МБ');
  const slot=crypto.randomUUID();
  const targetId='team-post-'+postId+'-'+slot;
  const prepared=await apiPost<{uploadToken:string}>('/media/prepare',{targetType:'SITE_ASSET',targetId,contentType:file.type});
  if(!prepared.uploadToken)throw new Error('Сервер не подготовил загрузку');
  await request('/media/upload',{method:'PUT',headers:{'Content-Type':file.type,'X-Upload-Token':prepared.uploadToken},body:file},false);
  return targetId;
}
export function getTeamPostPhotoUrl(targetId:string):string{
  return `${API_BASE}/media/public-file/SITE_ASSET/${encodeURIComponent(targetId)}`;
}

export async function uploadExternalAchievementProof(file:File){
  const prepared=await prepareMediaUpload('EXTERNAL_ACHIEVEMENT_PROOF','me',file.type);
  if(!prepared?.uploadToken)throw new Error('Сервер не подготовил загрузку документа');
  const completed=await request<{proofUploadId?:string}>('/media/upload',{
    method:'PUT',headers:{'Content-Type':file.type,'X-Upload-Token':prepared.uploadToken},body:file,
  },false);
  if(!completed.proofUploadId)throw new Error('Не удалось сохранить подтверждение');
  return completed.proofUploadId;
}

export async function uploadEntityPhoto(targetType:'PARTICIPANT_PHOTO'|'CAR_PHOTO',targetId:string,file:File){
  const allowed=['image/jpeg','image/png','image/webp'];
  if(!allowed.includes(file.type))throw new Error('Разрешены только JPG, PNG и WebP');
  if(file.size<=0||file.size>10*1024*1024)throw new Error('Размер фотографии должен быть от 1 байта до 10 МБ');
  const prepared=await apiPost<any>('/media/prepare',{targetType,targetId,contentType:file.type});
  if(!prepared?.uploadToken)throw new Error('Сервер не подготовил загрузку фотографии');
  const completed=await request<{success:boolean;photoUrl?:string;targetType?:string;targetId?:string}>('/media/upload',{
    method:'PUT',headers:{'Content-Type':file.type,'X-Upload-Token':prepared.uploadToken},body:file,
  },false);
  if(!completed?.success||completed.targetType!==targetType||completed.targetId!==targetId){
    throw new Error('Сервер не подтвердил сохранение фотографии автомобиля или профиля');
  }
  // Upload has already been committed; a temporary preview failure must not
  // turn a successful save into a misleading upload error.
  let url:string|null=null;
  try{url=await getMediaUrl(targetType,targetId)}catch{/* The page can retry the preview. */}
  return {photoUrl:completed.photoUrl??null,url};
}


export async function uploadRulesDocx(targetId:string,file:File){
  const contentType='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if(file.size<=0||file.size>10*1024*1024) throw new Error('Размер DOCX должен быть от 1 байта до 10 МБ');
  if(!file.name.toLowerCase().endsWith('.docx')) throw new Error('Разрешён только формат .docx');
  const prepared=await apiPost<any>('/media/prepare',{targetType:'SITE_ASSET',targetId,contentType});
  await request<any>('/media/upload',{method:'PUT',headers:{'Content-Type':contentType,'X-Upload-Token':prepared.uploadToken},body:file},false);
  // /media/upload already completes the upload; calling /media/complete again invalidates the consumed token.
  return {url:`${API_BASE}/media/public-file/SITE_ASSET/${encodeURIComponent(targetId)}`,targetId};
}

export async function createComponentCatalogRequest(body:{category:string;brand:string;model:string;details?:string}){return apiPost<any>('/component-catalog-requests',body);}
export async function getComponentCatalogRequests(){return apiGet<any>('/component-catalog-requests');}
export async function approveComponentCatalogRequest(id:string,adminNote?:string){return apiPatch<any>('/component-catalog-requests/'+encodeURIComponent(id)+'/approve',{adminNote});}
export async function rejectComponentCatalogRequest(id:string,adminNote?:string){return apiPatch<any>('/component-catalog-requests/'+encodeURIComponent(id)+'/reject',{adminNote});}

export async function retryComponentCatalogRequestEmail(id:string){return apiPost<any>('/component-catalog-requests/'+encodeURIComponent(id)+'/retry-email',{});}

// This endpoint carries NO auth token/cookie and only a broad route category.
// Consent and throttle checks happen in public/traffic-tracking.ts.
export async function trackPublicTrafficView(path:string):Promise<void>{
 const response=await fetch(API_BASE+'/traffic/view',{
  method:'POST',credentials:'omit',mode:'cors',keepalive:true,
  headers:{'Content-Type':'application/json'},
  body:JSON.stringify({path}),
 });
 if(!response.ok)throw new Error('Traffic endpoint unavailable');
}

export async function previewComponentBrandMerge(body:{sourceId:string;targetId:string;scope:string}){return apiPost<any>('/site-settings/component-brands/preview',body);}
export async function mergeComponentBrands(body:{sourceId:string;targetId:string;scope:string;revision:string}){return apiPost<any>('/site-settings/component-brands/merge',body);}

export function getPublicGaragePhotoUrl(assetId:string){
  return `${API_BASE}/media/public-file/SITE_ASSET/${encodeURIComponent(assetId)}`;
}
export async function uploadGarageJournalPhoto(entryId:string,file:File){
  if(!/^[a-f0-9-]{36}$/i.test(entryId))throw new Error('Сначала сохраните черновик.');
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Подойдут фотографии JPG, PNG или WebP.');
  if(file.size<=0||file.size>10*1024*1024)throw new Error('Размер фотографии: не более 10 МБ.');
  const targetId='garage-journal-'+entryId+'-'+crypto.randomUUID();
  const prepared=await prepareMediaUpload('SITE_ASSET',targetId,file.type);
  if(!prepared?.uploadToken)throw new Error('Не удалось начать загрузку фотографии.');
  const completed=await request<{success:boolean;targetId?:string}>('/media/upload',{
    method:'PUT',headers:{'Content-Type':file.type,'X-Upload-Token':prepared.uploadToken},body:file,
  },false);
  if(!completed?.success||completed.targetId!==targetId)throw new Error('Загрузка фотографии не завершилась.');
  return targetId;
}
