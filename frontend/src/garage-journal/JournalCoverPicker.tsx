import {useState} from 'react';
import {JournalPhoto} from './ArticleBody';
import './journal-story.css';
import type {ArticleBlock} from './journal-api';

export default function JournalCoverPicker({blocks,disabled,offline,onChange}:{
 blocks:readonly ArticleBlock[];disabled?:boolean;offline?:boolean;onChange:(assetId:string|null)=>void;
}){
 const [loaded,setLoaded]=useState(false);
 const photos=blocks.filter(block=>block.kind==='image');
 if(!photos.length)return null;
 const chosen=photos.findIndex(photo=>photo.cover===true);
 return <details className="journal-cover-picker" onToggle={event=>{if(event.currentTarget.open)setLoaded(true)}}>
  <summary>Обложка для ленты <small>{chosen<0?'Первое фото автоматически':`Выбрано фото №${chosen+1}`}</small></summary>
  {loaded&&<><div role="group" aria-label="Выбрать обложку">
   {photos.map((photo,index)=><button type="button" className="journal-cover-choice" key={photo.assetId}
    aria-label={`Фото №${index+1}${photo.alt?': '+photo.alt:''}`} aria-pressed={index===chosen}
    disabled={disabled} onClick={()=>onChange(photo.assetId)}>
    {!offline&&<span className="journal-cover-thumbnail"><JournalPhoto block={{...photo,alt:'',caption:''}} privatePreview thumbnail/></span>}
    <span>Фото №{index+1}{index===chosen&&' · обложка'}</span>
   </button>)}
  </div>
  {chosen>=0&&<button type="button" className="secondary-button" disabled={disabled} onClick={()=>onChange(null)}>Использовать первое фото</button>}</>}
 </details>;
}
