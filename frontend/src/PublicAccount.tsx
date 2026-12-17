import {sportsHref} from './market/MarketSportLink';
import {stageFromNext,rememberStage,pendingStage,stageLogin} from './participant/stage-continuation';
import './public/premium-member.css';
import './public/account-forms.css';
import {usePublicResource} from './public/use-public-resource';
import VerificationResend from './VerificationResend';
import {useEffect, useRef, useState} from 'react';
import {AlertTriangle, CheckCircle2, ChevronRight, Loader2, Info} from 'lucide-react';
import {apiGet, apiPost} from './api';
import {accountLogoError, useAccountLogo} from './account-logo';
import {isVenueLan} from './venue-runtime';
export function LoginScreen({onLogin,market=false}:{onLogin:(e:string,p:string)=>Promise<void>;market?:boolean}){
 const venueLogin=isVenueLan();
 const [logo]=useAccountLogo();
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[confirmPassword,setConfirmPassword]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false),[mode,setMode]=useState<'login'|'register'>('login'),[forgotMode,setForgotMode]=useState(false);const[privacyConsent,setPrivacyConsent]=useState(false),[termsAccepted,setTermsAccepted]=useState(false),[newsletterOptIn,setNewsletterOptIn]=useState(false);const[verificationEmail,setVerificationEmail]=useState<string|null>(null),[showVerification,setShowVerification]=useState(false);
 const legalRead=usePublicResource<any>(mode==='register'&&!forgotMode?'/site-settings/public?view=documents':'');
 const legal=legalRead.data?.settings?.legal;
 const legalReady=legal?.legalApproved===true&&['ipName','privacyText','consentText','termsText'].every(key=>Boolean(String(legal[key]??'').trim()));
 const legalLoading=legalRead.loading;
 const [continuationStage,setContinuationStage]=useState<any>(null);
 const nextRegistration=new URLSearchParams(location.search).get('next')??'';
 const continuationStageId=stageFromNext(nextRegistration);
 useEffect(()=>{let active=true;setContinuationStage(null);if(continuationStageId)apiGet<any>('/stages/public/'+encodeURIComponent(continuationStageId)).then(r=>{if(active)setContinuationStage(r?.data??r?.stage??r)}).catch(()=>{});return()=>{active=false}},[continuationStageId]);
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setError('');setNotice('');if(forgotMode){setLoading(true);try{const r=await apiPost<any>('/auth/forgot-password',{email});setNotice(r?.message||'Если адрес привязан к подтверждённому аккаунту USD, мы попробуем отправить ссылку восстановления. Проверьте «Входящие» и «Спам».')}catch(x){setError(x instanceof Error?x.message:'Не удалось запросить сброс пароля')}finally{setLoading(false)}return}if(mode==='register'&&password!==confirmPassword){setError('Пароли не совпадают');return}if(mode==='register'&&!legalReady){setError('Регистрация временно недоступна: организатор USD ещё не утвердил юридические документы');return}if(mode==='register'&&!privacyConsent){setError('Подтвердите согласие на обработку персональных данных');return}if(mode==='register'&&!termsAccepted){setError('Примите пользовательское соглашение');return}if(mode==='register'&&([...password].length<8||new TextEncoder().encode(password).length>72)){setError('Новый пароль: минимум 8 символов и не более 72 байт UTF-8');return}setLoading(true);try{if(mode==='register'){const r=await apiPost<any>('/auth/register',{email,password,privacyConsent,termsAccepted,newsletterOptIn});rememberStage(continuationStageId);setPassword('');setConfirmPassword('');setMode('login');setVerificationEmail(email.trim().toLowerCase());setShowVerification(true);if(r?.emailSent===false){setError(r?.message||'Аккаунт создан, но письмо подтверждения не отправилось.');return}setNotice(r?.message||'Аккаунт создан! Проверьте почту и папку «Спам», чтобы подтвердить email.')}else {await onLogin(email,password);rememberStage('')}}catch(x){setError(x instanceof Error?x.message:'Не удалось выполнить запрос')}finally{setLoading(false)}};
 return <div className="login-page usd-auth"><div className="login-grid"/><aside className="usd-auth-story"><a href={market?"/market":"/"} className="usd-auth-story-brand"><img src="/usd/usd-original.png" alt="USD" width="84" height="76"/><span>{market?'USD MARKET':'ULTIMATE SOUND DESTRUCTION'}</span></a><div className="usd-auth-story-copy"><span className="usd-auth-eyebrow">{market?'ОФИЦИАЛЬНЫЙ МАГАЗИН':'CAR AUDIO · COMMUNITY · COMPETITION'}</span><h2>{market?<>Вход в<br/><em>USD Market.</em></>:<>Звук, который<br/><em>объединяет.</em></>}</h2><p>{market?'Продолжите оформление или откройте свои заказы.':'Ваш автомобиль. Ваша конфигурация. Ваши результаты и история выступлений — всё в одном пространстве USD.'}</p><div className="usd-auth-story-lines" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/></div></div><span className="usd-auth-story-foot">USD / PERSONAL SPACE <strong>2026</strong></span></aside><div className="login-card"><div className="brand-lockup"><img key={logo} className="brand-logo-login" src={logo} alt="USD" referrerPolicy="no-referrer" onError={accountLogoError}/></div><h1>{venueLogin?'Вход на площадке USD':forgotMode?'Восстановление пароля':mode==='login'?'С возвращением':'Создать аккаунт'}</h1><p className="muted">{venueLogin?'Локальный сервер: вход для судей и администраторов этапа. Интернет для работы не требуется.':forgotMode?'Укажите email подтверждённого аккаунта USD. Если адрес найден, мы попробуем отправить ссылку для восстановления доступа.':mode==='login'?(market?'Войдите, чтобы продолжить оформление или посмотреть заказы.':'Войдите, чтобы управлять автомобилями, заявками и результатами.'):'Создайте аккаунт участника. Для входа подтвердите email по ссылке из письма.'}</p>{continuationStageId&&<div className="usd-auth-context" role="status"><small>РЕГИСТРАЦИЯ НА ЭТАП</small><strong>{continuationStage?.name||'Выбранный этап USD'}</strong><p>После входа здесь откроется заявка. Если подтверждаете почту на другом устройстве, вернитесь в эту вкладку.</p></div>}<form className="form" onSubmit={submit}><label>Email<input value={email} onChange={e=>setEmail(e.target.value)} type="email" autoComplete="email" required/></label>{!forgotMode&&<label>Пароль<input value={password} onChange={e=>setPassword(e.target.value)} type="password" autoComplete={mode==='login'?'current-password':'new-password'} minLength={mode==='register'?8:undefined} maxLength={mode==='register'?72:128} aria-describedby={mode==='register'?'signup-password-hint':undefined} required/>{mode==='register'&&<small id="signup-password-hint">Не менее 8 символов (до 72 байт UTF-8). Используйте уникальную парольную фразу.</small>}</label>}{!forgotMode&&mode==='register'&&<label>Повторите пароль<input value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} type="password" autoComplete="new-password" minLength={8} maxLength={72} required/></label>}{!forgotMode&&mode==='register'&&legalRead.failed&&<div className="form-error" role="alert"><p>Не удалось загрузить юридические документы.</p><button className="u-btn u-quiet" type="button" onClick={legalRead.retry}>Повторить загрузку</button></div>}{!forgotMode&&mode==='register'&&!legalLoading&&!legalRead.failed&&!legalReady&&<div className="form-error" role="alert"><AlertTriangle size={16}/>Регистрация временно недоступна: юридические документы находятся на согласовании. Черновики нельзя считать утверждёнными.</div>}{!forgotMode&&mode==='register'&&<div className="consent-stack">
 <label className="consent-option"><input type="checkbox" checked={privacyConsent} onChange={e=>setPrivacyConsent(e.target.checked)} required/><span>Я даю согласие на обработку персональных данных и ознакомился(лась) с <a href={sportsHref("/privacy")??"/privacy"} target="_blank" rel="noreferrer">политикой обработки данных</a> и <a href={sportsHref("/consent")??"/consent"} target="_blank" rel="noreferrer">текстом согласия</a>.</span></label>
 <label className="consent-option"><input type="checkbox" checked={termsAccepted} onChange={e=>setTermsAccepted(e.target.checked)} required/><span>Я принимаю <a href={sportsHref("/terms")??"/terms"} target="_blank" rel="noreferrer">пользовательское соглашение</a>.</span></label>
 <label className="consent-option"><input type="checkbox" checked={newsletterOptIn} onChange={e=>setNewsletterOptIn(e.target.checked)}/><span>Хочу получать новости USD и уведомления об открытии регистрации на этапы. Согласие добровольное, его можно отозвать.</span></label>
 </div>}{error&&<div className="form-error"><AlertTriangle size={16}/>{error}</div>}{notice&&<div className={forgotMode?"notice auth-recovery-notice":"notice"}>{forgotMode?<Info size={16}/>:<CheckCircle2 size={16}/>}<span>{notice}</span></div>}<button className="primary-button" disabled={loading||(!forgotMode&&mode==='register'&&(legalLoading||!legalReady))}>{loading?(forgotMode?'Отправляем…':mode==='login'?'Входим…':'Создаём аккаунт…'):(forgotMode?'Запросить ссылку':mode==='login'?'Войти':'Зарегистрироваться')}<ChevronRight size={18}/></button></form>{!venueLogin&&showVerification&&!forgotMode&&mode==='login'&&<VerificationResend key={verificationEmail??'recovery'} registeredEmail={verificationEmail??undefined}/>} {!venueLogin&&(forgotMode?<button type="button" disabled={loading} className="text-button login-mode-toggle" onClick={()=>{setForgotMode(false);setError('');setNotice('')}}>← Вернуться ко входу</button>:<>{mode==='login'&&<button type="button" disabled={loading} className="text-button login-mode-toggle" onClick={()=>{setForgotMode(true);setShowVerification(false);setError('');setNotice('')}}>Забыли пароль?</button>}{mode==='login'&&!showVerification&&<button type="button" disabled={loading} className="text-button login-mode-toggle" onClick={()=>{setVerificationEmail(null);setShowVerification(true)}}>Не пришло письмо подтверждения?</button>}<button type="button" disabled={loading} className="text-button login-mode-toggle" onClick={()=>{setMode(mode==='login'?'register':'login');setShowVerification(false);setError('');setNotice('')}}>{mode==='login'?'Нет аккаунта? Зарегистрироваться':'Уже есть аккаунт? Войти'}</button></>)}<div className="login-footer"><span><img key={logo} className="brand-logo-footer" src={logo} alt="USD" referrerPolicy="no-referrer" onError={accountLogoError}/></span><span>Защищённый вход</span></div></div></div>;
}
export function EmailVerificationPage({onGoLogin}:{onGoLogin:()=>void}){
 const [stageHint]=useState(()=>pendingStage());
 // Mail scanners and link-preview bots can load GET pages: never verify on
 // mount. The signed secret is only submitted after a deliberate user click.
 const [link]=useState(()=>{
  const query=new URLSearchParams(location.search);
  const fragment=new URLSearchParams(location.hash.replace(/^#/,''));
  return {token:fragment.get('token')??query.get('token')??'',status:query.get('status')};
 });
 const [status,setStatus]=useState<'ready'|'confirming'|'success'|'error'>(()=>{
  if(link.status==='success')return 'success';
  if(link.status==='error'||link.status==='expired')return 'error';
  return /^[a-f0-9]{64}$/i.test(link.token)?'ready':'error';
 });
 const [message,setMessage]=useState(()=>{
  if(link.status==='success')return 'Почта успешно подтверждена. Теперь вы можете войти в личный кабинет USD.';
  if(link.status==='expired')return 'Срок действия ссылки истёк. Вернитесь ко входу и запросите новое письмо подтверждения.';
  if(link.status==='error'||!/^[a-f0-9]{64}$/i.test(link.token))return 'Ссылка недействительна. Запросите новое письмо подтверждения.';
  return 'Проверьте адрес сайта и нажмите кнопку ниже, чтобы подтвердить владение email. Простое открытие ссылки ничего не меняет.';
 });
 const inFlight=useRef(false),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 const confirm=async()=>{
  if(status!=='ready'||inFlight.current)return;
  inFlight.current=true;setStatus('confirming');
  try{
   const result=await apiPost<{message?:string}>('/auth/verify-email',{token:link.token});
   if(mounted.current){setStatus('success');setMessage(result?.message||'Почта успешно подтверждена. Теперь вы можете войти в личный кабинет USD.')}
  }catch(error){
   if(mounted.current){setStatus('error');setMessage(error instanceof Error?error.message:'Не удалось подтвердить почту. Запросите новое письмо и повторите попытку.')}
  }finally{inFlight.current=false}
 };
 return <div className="login-page usd-auth usd-auth-simple"><div className="login-grid"/><div className="login-card">
  <div className="brand-lockup"><img className="brand-logo-login" src="/usd/usd-original.png" alt="USD"/></div>
  <div className="eyebrow">ПОДТВЕРЖДЕНИЕ EMAIL</div>
  <h1>{status==='ready'?'Подтвердите email':status==='confirming'?'Подтверждаем email…':status==='success'?'Почта успешно подтверждена':'Не удалось подтвердить почту'}</h1>
  <p className="muted">{message}</p>
  {status==='ready'&&<button type="button" className="primary-button" onClick={()=>void confirm()}>Подтвердить email<ChevronRight size={18}/></button>}
  {status==='confirming'&&<div className="participant-loading" role="status"><Loader2 className="spin" size={18}/>Пожалуйста, подождите…</div>}
  {status==='success'&&<>
   {stageHint?<a className="primary-button" href={stageLogin(stageHint)}>Войти и продолжить заявку на этап</a>:<p className="muted">Начали заявку на этап? Вернитесь во вкладку с выбранным этапом или откройте его в календаре.</p>}
   <button type="button" className={stageHint?'secondary-button':'primary-button'} onClick={onGoLogin}>Войти<ChevronRight size={18}/></button>
  </>}
  {status==='error'&&<button type="button" className="primary-button" onClick={onGoLogin}>Вернуться ко входу<ChevronRight size={18}/></button>}
 </div></div>;
}
