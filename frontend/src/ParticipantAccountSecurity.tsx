import {PageSkeleton} from './ui/PageSkeleton';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {AlertTriangle,CheckCircle2,KeyRound,Mail,RefreshCw,ShieldCheck,Smartphone} from 'lucide-react';
import {ActionConfirmation} from './ActionConfirmation';
import {apiDelete,apiGet,apiPost,listData} from './api';
import {sessionDeviceLabel} from './participant/session-device';
import './participant-account-security.css';

type AccountSession={isCurrent?:boolean;id:string;userAgent:string|null;ipAddress:string|null;createdAt:string;updatedAt:string;expiresAt:string};
type Confirmation={kind:'password'}|{kind:'all'}|{kind:'session';session:AccountSession};
const message=(cause:unknown,fallback:string)=>cause instanceof Error?cause.message:fallback;
const validPassword=(value:string)=>value.length>=8&&value.length<=128;
const date=(value:string)=>{const parsed=new Date(value);return Number.isFinite(parsed.getTime())?parsed.toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}):'Не указано'};

export default function ParticipantAccountSecurity({email,onLogout,section='all'}:{email:string;onLogout:()=>Promise<void>;section?:'security'|'sessions'|'all'}){
  const [currentPassword,setCurrentPassword]=useState('');
  const [newPassword,setNewPassword]=useState('');
  const [passwordConfirmation,setPasswordConfirmation]=useState('');
  const [newEmail,setNewEmail]=useState('');
  const [emailPassword,setEmailPassword]=useState('');
  const [passwordError,setPasswordError]=useState('');
  const [emailError,setEmailError]=useState('');
  const [emailSuccess,setEmailSuccess]=useState('');
  const [sessions,setSessions]=useState<AccountSession[]>([]);
  const [sessionState,setSessionState]=useState<'loading'|'ready'|'error'>('loading');
  const [sessionError,setSessionError]=useState('');
  const [sessionSuccess,setSessionSuccess]=useState<{index:number;id:string}|null>(null);
  const [confirmation,setConfirmation]=useState<Confirmation|null>(null);
  const [busy,setBusy]=useState<'password'|'email'|'session'|null>(null);
  const operation=useRef(false);
  const sessionRequest=useRef(0);
  const trigger=useRef<HTMLElement|null>(null);
  const sessionFeedback=useRef<HTMLParagraphElement>(null);

  useEffect(()=>{
    if(sessionSuccess)sessionFeedback.current?.focus();
  },[sessionSuccess]);
  async function loadSessions(){
    const requestId=++sessionRequest.current;
    setSessionState('loading');setSessionError('');setSessionSuccess(null);
    try{
      const result=await apiGet<AccountSession[]>('/auth/sessions');
      if(requestId!==sessionRequest.current)return;
      setSessions(listData<AccountSession>(result));setSessionState('ready');
    }catch(cause){
      if(requestId!==sessionRequest.current)return;
      setSessionState('error');setConfirmation(current=>current?.kind==='password'?current:null);
      setSessionError(message(cause,'Не удалось загрузить сеансы. Повторите запрос.'));
    }
  }
  useEffect(()=>{if(section==='security')return;void loadSessions();return()=>{sessionRequest.current++}},[section]);

  function confirm(next:Confirmation,button:HTMLElement|null){
    trigger.current=button;
    setSessionError('');
    setConfirmation(next);
  }
  function cancel(){setConfirmation(null);setPasswordError('');setSessionError('')}
  function preparePassword(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(operation.current)return;
    setPasswordError('');
    if(!validPassword(currentPassword)){setPasswordError('Введите текущий пароль.');return}
    if([...newPassword].length<8||new TextEncoder().encode(newPassword).length>72){setPasswordError('Новый пароль: минимум 8 символов и не более 72 байт UTF-8.');return}
    if(newPassword!==passwordConfirmation){setPasswordError('Пароли не совпадают. Повторите новый пароль.');return}
    confirm({kind:'password'},(event.nativeEvent as SubmitEvent).submitter??document.activeElement as HTMLElement|null);
  }
  async function changePassword(){
    if(operation.current)return;
    operation.current=true;setBusy('password');setPasswordError('');
    try{
      await apiPost('/auth/change-password',{currentPassword,newPassword});
    }catch(cause){
      setPasswordError(message(cause,'Не удалось сменить пароль. Попробуйте ещё раз.'));
      operation.current=false;setBusy(null);
      return;
    }
    // The server has already changed the password. Logout errors must never
    // be reported as a failed password change or invite an old-password retry.
    setCurrentPassword('');setNewPassword('');setPasswordConfirmation('');setConfirmation(null);
    try{
      await onLogout();
    }catch{
      setPasswordError('Пароль успешно изменён, но автоматический выход не удался. Выйдите из аккаунта вручную и войдите с новым паролем.');
    }finally{operation.current=false;setBusy(null)}
  }
  async function requestEmailChange(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(operation.current)return;
    setEmailError('');setEmailSuccess('');
    const normalizedEmail=newEmail.trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)||normalizedEmail.length>254){setEmailError('Укажите корректный новый email.');return}
    if(normalizedEmail===email.trim().toLowerCase()){setEmailError('Новый email совпадает с текущим.');return}
    if(!validPassword(emailPassword)){setEmailError('Текущий пароль должен содержать от 8 до 128 символов.');return}
    operation.current=true;setBusy('email');setConfirmation(null);
    try{
      await apiPost('/auth/request-email-change',{email:normalizedEmail,currentPassword:emailPassword});
      setEmailPassword('');setNewEmail(normalizedEmail);
      setEmailSuccess(`Мы отправили письмо для подтверждения на ${normalizedEmail}. Перейдите по ссылке в течение 30 минут. Если письма нет, проверьте «Спам». До подтверждения используется текущий email.`);
    }catch(cause){setEmailError(message(cause,'Не удалось запросить смену email. Попробуйте ещё раз.'))}
    finally{operation.current=false;setBusy(null)}
  }
  async function revokeSessions(target:Confirmation){
    if(operation.current||target.kind==='password')return;
    operation.current=true;setBusy('session');setSessionError('');setSessionSuccess(null);
    try{
      await apiDelete(target.kind==='all'?'/auth/sessions':'/auth/sessions/'+encodeURIComponent(target.session.id));
      // A list requested before this mutation must not restore a revoked row.
      sessionRequest.current++;setSessionState('ready');
      setConfirmation(null);
      if(target.kind==='all'||target.session.isCurrent===true){
        setSessions([]);
        try{await onLogout()}
        catch{setSessionError(target.kind==='all'?'Все сеансы завершены, но автоматический выход не удался. Выйдите из аккаунта вручную.':'Сеанс завершён, но автоматический выход не удался. Выйдите из аккаунта вручную.')}
      }else{
        setSessions(previous=>previous.filter(session=>session.id!==target.session.id));
        setSessionSuccess({index:Math.max(0,sessions.findIndex(session=>session.id===target.session.id)),id:target.session.id});
      }
    }catch(cause){setSessionError(message(cause,'Не удалось завершить сеанс. Попробуйте ещё раз.'))}
    finally{operation.current=false;setBusy(null)}
  }
  const currentIdentified=sessions.some(session=>session.isCurrent===true);
  const error=(text:string)=>text&&<p className="account-security-feedback is-error" role="alert"><AlertTriangle size={17}/><span>{text}</span></p>;
  const sessionRows:Array<AccountSession|null>=[...sessions];
  if(sessionSuccess)sessionRows.splice(sessionSuccess.index,0,null);

  function confirmationBlock(){
    if(!confirmation)return null;
    const target=confirmation;
    const password=target.kind==='password';
    const all=target.kind==='all';
    const current=target.kind==='session'&&target.session.isCurrent===true;
    return <ActionConfirmation dark trigger={trigger.current} busy={busy!==null} onCancel={cancel}
      title={password?'Сменить пароль и выйти?':all?'Завершить все сеансы и выйти?':current?'Выйти на этом устройстве?':'Завершить сеанс?'}
      description={password?'Для следующего входа понадобится новый пароль.':all||current?'Вы сразу выйдете из аккаунта на этом устройстве.':'Доступ может сохраняться до 15 минут.'}
      error={password?passwordError:sessionError}
      confirmLabel={busy==='password'?'Меняем пароль…':busy==='session'?'Завершаем…':password?'Сменить пароль и выйти':all?'Да, завершить все и выйти':current?'Да, завершить и выйти':'Завершить'}
      onConfirm={()=>void (password?changePassword():revokeSessions(target))}/>;
  }

  return <section className="participant-account-security" aria-labelledby="account-security-heading">
    <header className="account-security-heading"><span className="account-security-mark"><ShieldCheck size={24}/></span><div><span className="eyebrow">ДОСТУП К USD</span><h2 id="account-security-heading">{section==='sessions'?'Сеансы входа':'Безопасность аккаунта'}</h2><p>{section==='sessions'?'Проверяйте устройства и завершайте активные сеансы.':'Защитите вход: смените пароль или электронную почту.'}</p></div></header>
    {section!=='sessions'&&<div className="account-security-grid">
      <article className="account-security-card">
        <div className="account-security-card-title"><KeyRound size={20}/><h3>Пароль</h3></div>
        <p className="account-security-copy">После смены пароля вы выйдете из аккаунта на этом устройстве. На остальных устройствах текущий доступ может сохраняться до 15 минут. Затем потребуется повторный вход.</p>
        <form id="account-password-form" onSubmit={preparePassword} noValidate aria-busy={busy==='password'}>
          <fieldset disabled={busy!==null}>
            <label htmlFor="account-current-password">Текущий пароль<input id="account-current-password" type="password" autoComplete="current-password" minLength={8} maxLength={128} required value={currentPassword} onChange={event=>{setCurrentPassword(event.target.value);setConfirmation(null)}}/></label>
            <label htmlFor="account-new-password">Новый пароль<input id="account-new-password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required aria-describedby="account-password-hint" value={newPassword} onChange={event=>{setNewPassword(event.target.value);setConfirmation(null)}}/></label>
            <small id="account-password-hint">Не менее 8 символов (до 72 байт UTF-8). Используйте отдельную парольную фразу для USD.</small>
            <label htmlFor="account-password-confirmation">Повторите новый пароль<input id="account-password-confirmation" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={passwordConfirmation} onChange={event=>{setPasswordConfirmation(event.target.value);setConfirmation(null)}}/></label>
          </fieldset>
          {confirmation?.kind!=='password'&&error(passwordError)}
          <button type="submit" className="secondary-button" aria-expanded={confirmation?.kind==='password'} disabled={busy!==null}>Сменить пароль</button>
          {confirmation?.kind==='password'&&confirmationBlock()}
        </form>
      </article>
      <article className="account-security-card">
        <div className="account-security-card-title"><Mail size={20}/><h3>Электронная почта</h3></div>
        <p className="account-security-email"><span>Текущий email</span><strong>{email}</strong></p>
        <p className="account-security-copy">Подтвердите новый адрес по ссылке из письма в течение 30 минут. После подтверждения потребуется войти заново.</p>
        <form id="account-email-form" onSubmit={requestEmailChange} noValidate aria-busy={busy==='email'}>
          <fieldset disabled={busy!==null}>
            <label htmlFor="account-new-email">Новый email<input id="account-new-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required value={newEmail} onChange={event=>{setNewEmail(event.target.value);setEmailSuccess('')}}/></label>
            <label htmlFor="account-email-password">Текущий пароль<input id="account-email-password" type="password" autoComplete="current-password" minLength={8} maxLength={128} required value={emailPassword} onChange={event=>setEmailPassword(event.target.value)}/></label>
          </fieldset>
          {error(emailError)}
          {emailSuccess&&<p className="account-security-feedback is-success" role="status"><CheckCircle2 size={17}/><span>{emailSuccess}</span></p>}
          <button type="submit" className="secondary-button" disabled={busy!==null}>{busy==='email'?'Отправляем…':'Запросить смену email'}</button>
        </form>
      </article>
    </div>}
    {section!=='security'&&<article className="account-security-card account-security-sessions">
      <div className="account-security-sessions-heading"><div className="account-security-card-title"><Smartphone size={20}/><h3>Сеансы входа</h3></div><button type="button" className="secondary-button compact" onClick={()=>void loadSessions()} disabled={busy!==null||sessionState==='loading'||confirmation?.kind==='session'||confirmation?.kind==='all'}><RefreshCw size={15}/>Обновить сеансы</button></div>
      <p className="account-security-copy">Проверьте устройства, с которых выполнен вход. {currentIdentified?'Текущее устройство отмечено по подтверждённому сеансу.':'Без подтверждения текущего входа любой сеанс в списке может относиться к этому устройству.'} На других устройствах текущий доступ может сохраняться до 15 минут после завершения сеанса.</p>
      {sessionState==='loading'&&(confirmation?.kind==='session'?<p className="account-security-loading" role="status">Загружаем сеансы…</p>:<PageSkeleton layout="table" compact label="Загружаем сеансы"/>)}
      {(!confirmation||confirmation.kind==='password')&&error(sessionError)}
      {(sessionState==='ready'||sessionState==='loading'&&confirmation?.kind==='session')&&sessionRows.length>0&&<ul className="account-security-session-list">{sessionRows.map(session=>{
        if(!session)return <li key={'revoked-'+sessionSuccess?.id} className="account-security-session-result">
          <p ref={sessionFeedback} tabIndex={-1} className="account-security-feedback is-success" role="status"><CheckCircle2 size={17}/><span>Сеанс завершён. Доступ может сохраняться до 15 минут.</span></p>
        </li>;
        const label=sessionDeviceLabel(session.userAgent);
        const selected=confirmation?.kind==='session'&&confirmation.session.id===session.id;
        return <li key={session.id}>
          <div className="account-security-session-device"><Smartphone size={19}/><div><strong>{label}</strong>{session.isCurrent===true&&<span className="account-security-current-label">Это устройство</span>}<span>IP: {session.ipAddress||'Не указан'}</span></div></div>
          <dl><div><dt>Последняя активность</dt><dd>{date(session.updatedAt)}</dd></div><div><dt>Вход выполнен</dt><dd>{date(session.createdAt)}</dd></div><div><dt>Действует до</dt><dd>{date(session.expiresAt)}</dd></div></dl>
          <button type="button" className="secondary-button compact" aria-label={'Завершить сеанс: '+label} aria-expanded={selected} disabled={busy!==null||sessionState!=='ready'} onClick={event=>confirm({kind:'session',session},event.currentTarget)}>Завершить сеанс</button>
          {selected&&confirmationBlock()}
        </li>;
      })}</ul>}
      {sessionState==='ready'&&sessions.length===0&&<div className="account-security-empty"><ShieldCheck size={24}/><strong>Активных сеансов нет</strong><p>При следующем входе здесь появится устройство.</p></div>}
      <div className="account-security-session-footer">
        <p>Не узнаёте устройство? Завершите его сеанс и смените пароль.</p>
        <button type="button" className="secondary-button" aria-expanded={confirmation?.kind==='all'} disabled={busy!==null||sessionState!=='ready'||sessions.length===0} onClick={event=>confirm({kind:'all'},event.currentTarget)}>Завершить все сеансы</button>
        {confirmation?.kind==='all'&&confirmationBlock()}
      </div>
    </article>}
  </section>;
}
