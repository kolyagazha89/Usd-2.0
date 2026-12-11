import {useEffect,useState} from 'react';
import {getPrivateMediaObjectUrl, releasePrivateMediaUrl} from '../api';

const target = 'EXTERNAL_ACHIEVEMENT_PROOF';
const extensions:Record<string,string> = {'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'};

export default function ExternalProof({achievementId,contentType}:{achievementId:string;contentType:string}){
 const [url,setUrl]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>()=>{if(url)releasePrivateMediaUrl(url)},[url]);
 async function open(){
  setBusy(true);
  setError('');
  try{
   setUrl(await getPrivateMediaObjectUrl(target,achievementId));
  }catch(problem){
   setError(problem instanceof Error?problem.message:'Не удалось получить подтверждение');
  }finally{setBusy(false)}
 }
 return <div className="external-proof">
  {!url
   ? <button className="secondary-button" type="button" disabled={busy} onClick={()=>void open()}>
      {busy?'Открываем подтверждение…':'Открыть файл подтверждения'}
     </button>
   : <>
      {contentType.startsWith('image/')&&<img src={url} alt="Закрытое подтверждение достижения"/>}
      <a className="secondary-button" href={url} download={'usd-proof.'+(extensions[contentType]??'bin')}>Скачать документ</a>
      <button className="secondary-button" type="button" onClick={()=>setUrl('')}>Закрыть файл</button>
     </>}
  {error&&<p role="alert">{error}</p>}
 </div>;
}
