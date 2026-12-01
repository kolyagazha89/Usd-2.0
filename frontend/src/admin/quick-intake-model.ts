/** Deterministic suggestions only: never create or silently choose identities. */
import {isValidPlate,formatPlateInput} from '../profile-validation.ts';
import {defaultAliasesByName} from './vehicle-alias-defaults.ts';

export type IntakeFields={lastName:string;firstName:string;middleName:string;brand:string;model:string;plate:string};
export type IntakeCatalog={makes:string[];modelsFor:(make:string)=>string[];brandAliasesFor?:(make:string)=>string[];modelAliasesFor?:(make:string,model:string)=>string[]};
const norm=(s:unknown)=>String(s??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
const tokens=(s:string):string[]=>norm(s).match(/[\p{L}\d]+/gu)??[];
const digits:Record<string,number>={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ноль:0,нуль:0,один:1,одна:1,два:2,две:2,три:3,четыре:4,пять:5,шесть:6,семь:7,восемь:8,девять:9};
const numbers:Record<string,number>={...digits,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90,десять:10,одиннадцать:11,двенадцать:12,тринадцать:13,четырнадцать:14,пятнадцать:15,шестнадцать:16,семнадцать:17,восемнадцать:18,девятнадцать:19,двадцать:20,тридцать:30,сорок:40,пятьдесят:50,шестьдесят:60,семьдесят:70,восемьдесят:80,девяносто:90,сто:100,двести:200,триста:300,четыреста:400,пятьсот:500,шестьсот:600,семьсот:700,восемьсот:800,девятьсот:900};
const letters:Record<string,string>={а:'А',a:'А',в:'В',вэ:'В',b:'В',е:'Е',e:'Е',к:'К',ка:'К',k:'К',м:'М',эм:'М',m:'М',н:'Н',эн:'Н',h:'Н',о:'О',o:'О',р:'Р',эр:'Р',p:'Р',с:'С',эс:'С',c:'С',т:'Т',тэ:'Т',t:'Т',у:'У',y:'У',х:'Х',ха:'Х',x:'Х',эй:'А',ay:'А',би:'В',bee:'В',и:'Е',ee:'Е',кей:'К',kay:'К',em:'М',эйч:'Н',aitch:'Н',оу:'О',oh:'О',пи:'Р',pee:'Р',си:'С',cee:'С',ти:'Т',tee:'Т',уай:'У',why:'У',икс:'Х',экс:'Х',ex:'Х',анна:'А',антон:'А',alpha:'А',альфа:'А',василий:'В',виктор:'В',bravo:'В',браво:'В',елена:'Е',echo:'Е',эхо:'Е',константин:'К',kilo:'К',кило:'К',мария:'М',михаил:'М',mike:'М',майк:'М',николай:'Н',hotel:'Н',отель:'Н',олег:'О',oscar:'О',оскар:'О',роман:'Р',papa:'Р',папа:'Р',семен:'С',сергей:'С',charlie:'С',чарли:'С',тамара:'Т',тимофей:'Т',tango:'Т',танго:'Т',ульяна:'У',yankee:'У',янки:'У',харитон:'Х',xray:'Х',иксрей:'Х'};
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
export type PlateSuggestion={plate:string;draft:string};
/** Decode only exact legal glyphs, including English names of Latin
 * lookalikes. Unknown or ambiguous symbols remain ?; never guess them. */
function plateLetter(word:string):string{
 return Object.hasOwn(letters,word)?letters[word]:'?';
}
function platePair(words:string[]):string[]{
 if(words.length===0)return ['??'];
 if(words.length===2)return [words.map(plateLetter).join('')];
 if(words.length!==1)return [];
 const word=words[0],matches=new Set<string>();
 for(let i=1;i<word.length;i++){
  const left=plateLetter(word.slice(0,i)),right=plateLetter(word.slice(i));
  if(left!=='?'&&right!=='?')matches.add(left+right);
 }
 if(matches.size)return [...matches];
 // A single unrecognized combined word provides no reliable letter boundary.
 return ['??'];
}
function consensus(values:string[]):string{
 if(!values.length)return '';
 if(values.some(v=>v.length!==values[0].length))return '';
 return [...values[0]].map((ch,i)=>values.every(v=>v[i]===ch)?ch:'?').join('');
}
export function suggestRussianPlate(text:string):PlateSuggestion{
 const raw=norm(text).replace(/^(?:государственный\s+номер|гос\s+номер|госномер|номер|plate)\s+/,'').replace(/\bregion\b/g,' ').replace(/регион/g,' ');
 const literal=raw.toUpperCase().replace(/[\s.,\-]/g,'');
 if(/^[А-ЯA-Z?]\d{3}[А-ЯA-Z?]{2}\d{2,3}$/.test(literal)){
  const draft=plateLetter(literal[0].toLowerCase())+literal.slice(1,4)+plateLetter(literal[4].toLowerCase())+plateLetter(literal[5].toLowerCase())+literal.slice(6);
  return {plate:!draft.includes('?')&&isValidPlate('RU',draft)?formatPlateInput('RU',draft):'',draft};
 }
 const words=tokens(raw)
  // Prefer full phonetic words to acoustically fragile individual sounds.
  .join(' ').replace(/\b(?:x ray)\b/g,'xray')
  .replace(/(?:^|\s)([\p{L}]+) как ([\p{L}]+)(?=\s|$)/gu,(phrase,short,full)=>{
   const a=plateLetter(short),b=plateLetter(full);
   return a!=='?'&&a===b?' '+full:phrase;
  }).trim().split(/\s+/).filter(Boolean);
 if(words.length<3||words.length>24)return {plate:'',draft:''};
 const first=plateLetter(words[0]);
 // Unknown leading glyph must itself look like an isolated letter.
 if(first==='?'&&!/^[\p{L}]$/u.test(words[0]))return {plate:'',draft:''};
 const exact=new Set<string>(),partial=new Set<string>();
 for(let i=2;i<words.length;i++){
  const n=numberWords(words.slice(1,i));if(!/^\d{3}$/.test(n))continue;
  for(const size of [0,1,2]){
   const region=numberWords(regionWords(words.slice(i+size)));
   if(!/^\d{2,3}$/.test(region))continue;
   const pairWords=words.slice(i,i+size);
   if(pairWords.length!==size||pairWords.some(w=>!(/^[\p{L}]+$/u.test(w))||Object.hasOwn(numbers,w)))continue;
   for(const pair of platePair(pairWords)){
    const value=first+n+pair+region;
    if(!value.includes('?')&&isValidPlate('RU',value))exact.add(value);
    else partial.add(value);
   }
  }
 }
 if(exact.size===1){const plate=[...exact][0];return {plate,draft:plate}}
 if(exact.size>1)return {plate:'',draft:consensus([...exact])};
 return {plate:'',draft:consensus([...partial])};
}
export function parseRussianPlate(text:string):string{
 return suggestRussianPlate(text).plate;
}
const compact=(s:string)=>tokens(s).join(' ');
/** Match a catalog numeric token against spoken digits, exact digit groups,
 * or a full thousands phrase. No implicit zeros or arbitrary fuzzy numbers. */
function numericModelMatch(words:string[],target:string):number[]{
 const matches=new Set<number>();
 function walk(index:number,offset:number){
  if(offset===target.length){matches.add(index);return}
  if(index>=words.length||index>=10)return;
  for(let end=index+1;end<=Math.min(words.length,index+4,10);end++){
   const part=numberWords(words.slice(index,end));
   if(part&&target.startsWith(part,offset))walk(end,offset+part.length);
  }
 }
 walk(0,0);
 // "две тысячи сто семь" is a single cardinal; preserve internal zeros.
 for(let end=2;end<=Math.min(words.length,8);end++){
  const chunk=words.slice(0,end);
  if(!['тысяча','тысячи','тысяч'].includes(chunk[1]))continue;
  const thousands=numberWords(chunk.slice(0,1)),rest=chunk.length===2?'0':numberWords(chunk.slice(2));
  if(/^[1-9]$/.test(thousands)&&rest&&Number(rest)<1000&&String(Number(thousands)*1000+Number(rest))===target)matches.add(end);
 }
 return [...matches];
}
function matchVehicleForm(parts:string[],words:string[],index=0,offset=0):number[]{
 if(index===parts.length)return [offset];
 if(offset>=words.length)return [];
 const part=parts[index];
 const sizes=/^\d{2,6}$/.test(part)?numericModelMatch(words.slice(offset),part):part===words[offset]?[1]:[];
 return sizes.flatMap(size=>matchVehicleForm(parts,words,index+1,offset+size));
}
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
export function parseQuickIntake(text:string,catalog:IntakeCatalog):{fields:IntakeFields;warnings:string[];plateDraft:string}{
 const fields:IntakeFields={lastName:'',firstName:'',middleName:'',brand:'',model:'',plate:''},warnings:string[]=[];
 let plateDraft='';
 if(typeof text!=='string'||text.length>500)return {fields,warnings:['Слишком длинная фраза. Введите ФИО, автомобиль и госномер.'],plateDraft};
 let body=text.normalize('NFKC').trim();
 // A literal or spoken plate is parsed independently of names and vehicles.
 // Keep recognized digits even when the remaining letters are uncertain.
 const literal=body.match(/(?:^|[\s,;])([А-ЯA-Z?]\s*\d{3}\s*[А-ЯA-Z?]\s*[А-ЯA-Z?]\s*\d{2,3})[.,;!\s]*$/iu);
 if(literal){
  const found=suggestRussianPlate(literal[1]);fields.plate=found.plate;plateDraft=found.draft;
  if(plateDraft)body=body.slice(0,literal.index).trim();
 }
 if(!plateDraft){
  const starts=[...body.matchAll(/[\p{L}\d]+/gu)];
  for(const match of starts.slice(-16)){
   const found=suggestRussianPlate(body.slice(match.index));
   if(found.plate||found.draft){fields.plate=found.plate;plateDraft=found.draft;body=body.slice(0,match.index).trim();break}
  }
 }
 if(!fields.plate)warnings.push(plateDraft?'Уточните госномер. Распознанные символы сохранены.':'Уточните госномер вручную.');
 body=body.replace(/[\s,;]*(?:госномер|номер|регион)[\s,;:]*$/iu,'').trim();
 const words=[...body.matchAll(/[\p{L}\d-]+/gu)];
 const validNames=(names:string[])=>names.length>=2&&names.length<=3&&names.every(w=>/^[\p{L}]+(?:-[\p{L}]+)*$/u.test(w));
 const candidates=[2,3].flatMap(count=>{
  const names=words.slice(0,count).map(w=>w[0]),tail=words[count];
  return tail&&validNames(names)?[{count,words:tokens(body.slice(tail.index))}]:[];
 });
 const matches:{brand:string;model:string;start:number;length:number}[]=[];
 const makeMatches:{brand:string;start:number;length:number}[]=[];
 for(const brand of catalog.makes){
  const brandKey=norm(brand);const brands=[brand,...(catalog.brandAliasesFor?.(brand)??defaultAliasesByName('brand',brand))].map(compact).filter(Boolean);
  for(const candidate of candidates)for(const form of new Set(brands)){
   const parts=form.split(' ');
   if(parts.length<=candidate.words.length&&parts.every((word,index)=>word===candidate.words[index]))
    makeMatches.push({brand,start:candidate.count,length:parts.length});
  }
  for(const model of catalog.modelsFor(brand)){
   const models=[model,...(catalog.modelAliasesFor?.(brand,model)??defaultAliasesByName('model',brand,model))].map(compact).filter(Boolean);
   const qualified=brands.flatMap(b=>models.map(m=>b+' '+m));
   const unqualified=models.filter(m=>m!==compact(model)||brandKey==='лада'||brandKey==='lada');
   for(const candidate of candidates){
    // Do not swallow an unrecognized car make as a patronymic merely to
    // match a later nickname. Full make+model matches remain available.
    const explicitNameBoundary=candidate.count===2||/(?:ович|евич|ич|овна|евна|ична)$/iu.test(words[2]?.[0]??'')||/[,;]/.test(body.slice((words[2]?.index??0)+(words[2]?.[0].length??0),words[3]?.index??0));
    const forms=explicitNameBoundary?[...qualified,...unqualified]:qualified;
    for(const form of new Set(forms)){
    const parts=form.split(' ');
    for(const consumed of matchVehicleForm(parts,candidate.words))
     if(looksLikePlateTail(candidate.words.slice(consumed)))
      matches.push({brand,model,start:candidate.count,length:consumed});
    }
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
  // A known make is also an independent boundary, even for an unknown model.
  if(!best&&makeMatches.length){
   const longest=Math.max(...makeMatches.map(m=>m.length));
   const possible=makeMatches.filter(m=>m.length===longest),first=possible[0];
   if(possible.every(m=>m.start===first.start)){
    setNames(words.slice(0,first.start).map(w=>w[0]));
    if(possible.every(m=>m.brand===first.brand))fields.brand=first.brand;
   }
  }
  // Common Russian patronymic endings are useful only as a boundary, not
  // a basis for inventing a missing or misheard name.
  if(!fields.lastName&&words.length>=3&&validNames(words.slice(0,3).map(w=>w[0]))&&/(?:ович|евич|ич|овна|евна|ична)$/iu.test(words[2][0]))
   setNames(words.slice(0,3).map(w=>w[0]));
  // A comma/semicolon explicitly separates the name from an unknown car.
  // Never infer names from an unstructured, ambiguous phrase.
  const separator=body.search(/[,;]/);
  if(!fields.lastName&&separator>0){
   const names=body.slice(0,separator).trim().split(/\s+/);
   if(validNames(names))setNames(names);
  }
  warnings.push(fields.brand?'Уточните модель автомобиля.':'Уточните автомобиль.');
 }
 if(!fields.lastName||!fields.firstName)warnings.push('Проверьте фамилию и имя.');
 return {fields,warnings,plateDraft};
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

export type IntakeCorrectionScope='name'|'car'|'plate';
export function parseIntakeCorrection(scope:IntakeCorrectionScope,text:string,catalog:IntakeCatalog):Partial<IntakeFields>|null{
 if(typeof text!=='string'||!text.trim()||text.length>500)return null;
 if(scope==='plate'){
  const plate=parseRussianPlate(text);return plate?{plate}:null;
 }
 if(scope==='name'){
  const parts=text.normalize('NFKC').trim().replace(/[.,;!]+$/,'').split(/\s+/);
  if(parts.length<2||parts.length>3||parts.some(part=>!/^[\p{L}]+(?:-[\p{L}]+)*$/u.test(part)))return null;
  const [lastName,firstName,middleName='']=parts.map(part=>namePart(part.toLocaleLowerCase('ru')));
  return {lastName,firstName,middleName};
 }
 // An explicit name boundary reuses the same exact, alias-aware catalog
 // resolver without interpreting car words as personal identity.
 const {fields}=parseQuickIntake('Тестовый Участник, '+text,catalog);
 return fields.brand&&fields.model?{brand:fields.brand,model:fields.model}:null;
}
