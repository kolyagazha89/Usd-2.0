/** Deterministic suggestions only: never create or silently choose identities. */
import {isValidPlate,formatPlateInput} from '../profile-validation.ts';

export type IntakeFields={lastName:string;firstName:string;middleName:string;brand:string;model:string;plate:string};
export type IntakeCatalog={makes:string[];modelsFor:(make:string)=>string[]};
const norm=(s:unknown)=>String(s??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
const tokens=(s:string):string[]=>norm(s).match(/[\p{L}\d]+/gu)??[];
const digits:Record<string,number>={ноль:0,нуль:0,один:1,одна:1,два:2,две:2,три:3,четыре:4,пять:5,шесть:6,семь:7,восемь:8,девять:9};
const numbers:Record<string,number>={...digits,десять:10,одиннадцать:11,двенадцать:12,тринадцать:13,четырнадцать:14,пятнадцать:15,шестнадцать:16,семнадцать:17,восемнадцать:18,девятнадцать:19,двадцать:20,тридцать:30,сорок:40,пятьдесят:50,шестьдесят:60,семьдесят:70,восемьдесят:80,девяносто:90,сто:100,двести:200,триста:300,четыреста:400,пятьсот:500,шестьсот:600,семьсот:700,восемьсот:800,девятьсот:900};
const letters:Record<string,string>={а:'А',a:'А',в:'В',вэ:'В',b:'В',е:'Е',e:'Е',к:'К',ка:'К',k:'К',м:'М',эм:'М',m:'М',н:'Н',эн:'Н',h:'Н',о:'О',o:'О',р:'Р',эр:'Р',p:'Р',с:'С',эс:'С',c:'С',т:'Т',тэ:'Т',t:'Т',у:'У',y:'У',х:'Х',ха:'Х',x:'Х'};
const ordinals:Record<string,string>={первый:'один',второй:'два',третий:'три',четвертый:'четыре',пятый:'пять',шестой:'шесть',седьмой:'семь',восьмой:'восемь',девятый:'девять',десятый:'десять',одиннадцатый:'одиннадцать',двенадцатый:'двенадцать',тринадцатый:'тринадцать',четырнадцатый:'четырнадцать',пятнадцатый:'пятнадцать',шестнадцатый:'шестнадцать',семнадцатый:'семнадцать',восемнадцатый:'восемнадцать',девятнадцатый:'девятнадцать',двадцатый:'двадцать',тридцатый:'тридцать',сороковой:'сорок',пятидесятый:'пятьдесят',шестидесятый:'шестьдесят',семидесятый:'семьдесят',восьмидесятый:'восемьдесят',девяностый:'девяносто',сотый:'сто',двухсотый:'двести',трехсотый:'триста'};
function regionWords(words:string[]):string[]{
 const last=words.at(-1);
 return last&&Object.hasOwn(ordinals,last)?[...words.slice(0,-1),ordinals[last]]:words;
}
function numberWords(words:string[]):string{
 if(!words.length)return '';
 if(words.every(w=>/^\d+$/.test(w)||Object.hasOwn(digits,w)))return words.map(w=>Object.hasOwn(digits,w)?String(digits[w]):w).join('');
 if(!words.every(w=>Object.hasOwn(numbers,w)))return '';
 // Strict descending hundreds, tens/teens, units; never pad or truncate.
 let sum=0,previous=1000;
 for(const word of words){const v=numbers[word];const rank=v>=100?100:v>=10?10:1;if(rank>=previous||v===0)return '';previous=rank;sum+=v;if(v>=10&&v<20)previous=1}
 return String(sum);
}
export function parseRussianPlate(text:string):string{
 const raw=norm(text).replace(/^(?:госномер|номер)\s+/,'').replace(/\bregion\b/g,' ').replace(/регион/g,' ');
 const literal=raw.toUpperCase().replace(/[\s.,\-]/g,'');
 if(/^[АВЕКМНОРСТУХABEKMHOPCTYX]\d{3}[АВЕКМНОРСТУХABEKMHOPCTYX]{2}\d{2,3}$/.test(literal)&&isValidPlate('RU',literal))return formatPlateInput('RU',literal);
 const words=tokens(raw);if(words.length<4||words.length>15||!Object.hasOwn(letters,words[0]))return '';
 const plates=new Set<string>();
 for(let i=2;i<words.length-1;i++){
  const n=numberWords(words.slice(1,i));if(!/^\d{3}$/.test(n))continue;
  const combinations:{value:string;end:number}[]=[];
  // ASR sometimes joins two valid letter names (вэе). Split only into
  // exact allowed names: never substitute an invalid Б or Я by a lookalike.
  const joined=words[i];
  for(let k=1;k<joined.length;k++){
   const left=joined.slice(0,k),right=joined.slice(k);
   if(Object.hasOwn(letters,left)&&Object.hasOwn(letters,right))
    combinations.push({value:letters[left]+letters[right],end:i+1});
  }
  if(Object.hasOwn(letters,words[i])&&Object.hasOwn(letters,words[i+1]))combinations.push({value:letters[words[i]]+letters[words[i+1]],end:i+2});
  for(const p of combinations){const region=numberWords(regionWords(words.slice(p.end)));const value=letters[words[0]]+n+p.value+region;if(/^\d{2,3}$/.test(region)&&isValidPlate('RU',value))plates.add(value)}
 }
 return plates.size===1?[...plates][0]:'';
}
const brandAliases:Record<string,string[]>={лада:['lada','ваз','vaz'],toyota:['тойота','тоета','тойота'],hyundai:['хендай','хендэ','хундай'],kia:['киа'],bmw:['бмв','бэ эм вэ'],volkswagen:['фольксваген','фольцваген'],nissan:['ниссан'],renault:['рено'],ford:['форд'],chevrolet:['шевроле'],mitsubishi:['митсубиси','митсубиши'],honda:['хонда'],skoda:['шкода'],audi:['ауди'],mercedes:['мерседес']};
const modelAliases:Record<string,string[]>={приора:['priora'],гранта:['granta'],веста:['vesta'],калина:['kalina'],'2114 самара':['2114','четырка','четырнадцатая','четырнадцатая самара','две тысячи сто четырнадцать'],'2113 самара':['2113','тринашка'],'2115 самара':['2115','пятнашка'],'2110':['десятка'],'2112':['двенашка'],'2107':['семерка'],camry:['камри','кэмри'],corolla:['королла','корола'],solaris:['солярис','соларис'],rio:['рио'],'3-series':['тройка','3 серия']};
const compact=(s:string)=>tokens(s).join(' ');
/** A malformed or incomplete registration number is a separate field. It
 * must not prevent an exact make/model prefix from identifying the car.
 * Do not interpret arbitrary trailing descriptions as a number. */
function looksLikePlateTail(words:string[]):boolean{
 if(!words.length)return true;
 if(['номер','госномер','гос','государственный'].includes(words[0]))return true;
 if(/^[\p{L}]\d{1,3}[\p{L}\d]*$/u.test(words[0]))return true;
 const first=words[0],second=words[1];
 return Boolean(second&&(Object.hasOwn(letters,first)||/^\p{L}$/u.test(first))&&(/^\d+$/.test(second)||Object.hasOwn(numbers,second)));
}
const namePart=(s:string)=>s.split('-').map(x=>x?x[0].toLocaleUpperCase('ru')+x.slice(1):'').join('-');
export function matchingIntakeProfiles<T extends {lastName?:string;firstName?:string;middleName?:string}>(people:T[],fields:Pick<IntakeFields,'lastName'|'firstName'|'middleName'>):T[]{
 if(!fields.lastName||!fields.firstName)return [];
 return people.filter(p=>norm(p.lastName)===norm(fields.lastName)&&norm(p.firstName)===norm(fields.firstName));
}
export function parseQuickIntake(text:string,catalog:IntakeCatalog):{fields:IntakeFields;warnings:string[]}{
 const fields:IntakeFields={lastName:'',firstName:'',middleName:'',brand:'',model:'',plate:''},warnings:string[]=[];
 if(typeof text!=='string'||text.length>500)return {fields,warnings:['Слишком длинная фраза. Введите ФИО, автомобиль и госномер.']};
 let body=text.normalize('NFKC').trim();
 // A literal plate can be concatenated (А123ВЕ93) or contain spaces.
 const literal=body.match(/(?:^|[\s,;])([АВЕКМНОРСТУХABEKMHOPCTYX]\s*\d{3}\s*[АВЕКМНОРСТУХABEKMHOPCTYX]\s*[АВЕКМНОРСТУХABEKMHOPCTYX]\s*\d{2,3})[.,;!\s]*$/iu);
 if(literal){const p=parseRussianPlate(literal[1]);if(p){fields.plate=p;body=body.slice(0,literal.index).trim()}}
 if(!fields.plate){
  const starts=[...body.matchAll(/[\p{L}\d]+/gu)];
  for(const match of starts.slice(-16)){
   const p=parseRussianPlate(body.slice(match.index));if(p){fields.plate=p;body=body.slice(0,match.index).trim();break}
  }
 }
 if(!fields.plate)warnings.push('Проверьте госномер. Распознаются российские номера; остальные вводятся вручную.');
 body=body.replace(/[\s,;]*(?:госномер|номер|регион)[\s,;:]*$/iu,'').trim();
 const words=[...body.matchAll(/[\p{L}\d-]+/gu)];
 const validNames=(names:string[])=>names.length>=2&&names.length<=3&&names.every(w=>/^[\p{L}]+(?:-[\p{L}]+)*$/u.test(w));
 const candidates=[2,3].flatMap(count=>{
  const names=words.slice(0,count).map(w=>w[0]),tail=words[count];
  return tail&&validNames(names)?[{count,words:tokens(body.slice(tail.index))}]:[];
 });
 const matches:{brand:string;model:string;start:number;length:number}[]=[];
 for(const brand of catalog.makes){
  const brandKey=norm(brand);const brands=[brand,...(Object.hasOwn(brandAliases,brandKey)?brandAliases[brandKey]:[]),...(brandKey==='lada'?['лада','ваз']:[])].map(compact);
  for(const model of catalog.modelsFor(brand)){
   const modelKey=norm(model);const models=[model,...(Object.hasOwn(modelAliases,modelKey)?modelAliases[modelKey]:[])].map(compact);
   const forms=[...brands.flatMap(b=>models.map(m=>b+' '+m)),...models.filter(m=>m!==compact(model)||brandKey==='лада'||brandKey==='lada')];
   for(const candidate of candidates)for(const form of new Set(forms)){
    const parts=form.split(' ');
    if(parts.length<=candidate.words.length&&parts.every((word,index)=>word===candidate.words[index])&&looksLikePlateTail(candidate.words.slice(parts.length)))
     matches.push({brand,model,start:candidate.count,length:parts.length});
   }
  }
 }
 matches.sort((a,b)=>b.length-a.length);
 const best=matches[0],top=best?matches.filter(m=>m.length===best.length):[];
 const setNames=(names:string[])=>{[fields.lastName,fields.firstName,fields.middleName='']=names.map(n=>namePart(n.toLocaleLowerCase('ru')))};
 // A shared name boundary remains trustworthy even when vehicle variants
 // are ambiguous. A bad plate never erases a known name or car.
 if(best&&top.every(m=>m.start===best.start))setNames(words.slice(0,best.start).map(w=>w[0]));
 if(best&&top.every(m=>m.brand===best.brand&&m.model===best.model&&m.start===best.start)){
  fields.brand=best.brand;fields.model=best.model;
 }else{
  // A comma/semicolon explicitly separates the name from an unknown car.
  // Never infer names from an unstructured, ambiguous phrase.
  const separator=body.search(/[,;]/);
  if(!fields.lastName&&separator>0){
   const names=body.slice(0,separator).trim().split(/\s+/);
   if(validNames(names))setNames(names);
  }
  warnings.push('Марка или модель не распознана однозначно. Выберите автомобиль из справочника и проверьте ФИО.');
 }
 if(!fields.lastName||!fields.firstName)warnings.push('Проверьте фамилию и имя.');
 return {fields,warnings};
}
export function pcm16Base64(chunks:Float32Array[],sampleRate:number):string{
 if(!Number.isFinite(sampleRate)||sampleRate<16000||sampleRate>192000)throw new Error('Неподдерживаемая частота записи');
 const count=chunks.reduce((n,c)=>n+c.length,0);if(count>sampleRate*15)throw new Error('Слишком длинная запись');
 const size=Math.floor(count*16000/sampleRate);if(!size)return '';
 const input=new Float32Array(count);let offset=0;for(const c of chunks){input.set(c,offset);offset+=c.length}
 const bytes=new Uint8Array(size*2),view=new DataView(bytes.buffer),ratio=sampleRate/16000;
 for(let i=0;i<size;i++){const start=Math.floor(i*ratio),end=Math.min(count,Math.floor((i+1)*ratio));let sum=0;for(let j=start;j<end;j++)sum+=input[j];const v=Math.max(-1,Math.min(1,sum/Math.max(1,end-start)));view.setInt16(i*2,Math.round(v<0?v*32768:v*32767),true)}
 let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary);
}
