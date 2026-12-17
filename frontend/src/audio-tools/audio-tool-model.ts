export const tools={
 impedance:{title:'Сопротивление',summary:'Номинальная нагрузка при последовательном, параллельном или смешанном подключении.',source:'https://openstax.org/books/university-physics-volume-2/pages/10-key-equations'},
 'box-volume':{title:'Объём короба',summary:'Внутренний объём прямоугольного короба с учётом стенок, динамиков, порта и распорок.',source:null},
 port:{title:'Фазоинвертор',summary:'Оценка длины прямого круглого порта по чистому объёму и частоте настройки.',source:'https://phys.unsw.edu.au/jw/Helmholtz.html'},
 energy:{title:'Энергопотребление',summary:'Оценка входной мощности, тока и энергии при заданном напряжении, КПД и времени.',source:'https://openstax.org/books/physics/pages/19-key-equations'},
} as const;
export type ToolKind=keyof typeof tools;
export type Wiring='series'|'parallel';
export type ToolResult={kind:ToolKind;formulaVersion:string;inputs:object;values:Record<string,number|number[]>;assumption:string};
export type SavedTool={id:string;kind:ToolKind;title:string;formulaVersion:string;input:object;output:ToolResult['values'];assumption:string;createdAt:string};
export const supportedAudioFormula='usd-audio-v1';
export const toolOrder=Object.keys(tools) as ToolKind[];
export const toolKind=(raw:string|null):ToolKind=>raw&&Object.hasOwn(tools,raw)?raw as ToolKind:'impedance';
export const toolLink=(kind:ToolKind,car?:string)=>'/tools?tool='+kind+(car?'&car='+encodeURIComponent(car):'');
export const descriptions:Record<ToolKind,string>={
 impedance:'Номинал не равен фактическому сопротивлению динамика на всех частотах. Проверьте минимальную нагрузку по паспорту усилителя.',
 'box-volume':'Введите наружные размеры. Вытеснение учитывается только для деталей внутри короба.',
 port:'Один прямой круглый порт: один конец во фланце, другой свободный. Это расчётная настройка, не замена измерению готового короба.',
 energy:'Модель непрерывной выходной мощности. Музыка и просадка напряжения меняют реальное потребление.',
};
export const fields={
 'box-volume':[
  ['widthCm','Ширина, см','50'],['heightCm','Высота, см','40'],['depthCm','Глубина, см','30'],['panelMm','Толщина стенки, мм','18'],
  ['driverLitres','Вытеснение динамиков, л','0'],['portLitres','Вытеснение порта, л','0'],['bracingLitres','Вытеснение распорок, л','0'],
 ],
 port:[['netLitres','Чистый объём короба, л','70'],['diameterCm','Внутренний диаметр, см','10'],['frequencyHz','Частота настройки, Гц','35']],
 energy:[['outputWatts','Выходная мощность RMS, Вт','1000'],['voltage','Напряжение источника, В','12,5'],
  ['efficiencyPct','КПД, %','80'],['runHours','Время работы, ч','0,5']],
} as const;
const valueLabels:Record<string,[string,string]>={
 ohms:['Номинальная нагрузка','Ом'],groupOhms:['Нагрузка групп','Ом'],
 widthInsideCm:['Ширина внутри','см'],heightInsideCm:['Высота внутри','см'],depthInsideCm:['Глубина внутри','см'],
 grossLitres:['Внутренний объём','л'],displacedLitres:['Вытеснение','л'],netLitres:['Чистый объём','л'],
 physicalLengthCm:['Физическая длина порта','см'],effectiveLengthCm:['Эффективная длина','см'],endCorrectionCm:['Поправка концов','см'],
 portAreaCm2:['Площадь сечения','см²'],airColumnLitres:['Воздух в трубе','л'],
 inputWatts:['Мощность на входе','Вт'],currentAmps:['Расчётный ток','А'],energyWh:['Энергия за время работы','Вт·ч'],
 chargeAh:['Заряд за время работы','А·ч'],
};
const mainKeys:Record<ToolKind,string>={impedance:'ohms','box-volume':'netLitres',port:'physicalLengthCm',energy:'currentAmps'};
const numberFormat=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});
export function orderedToolValues(kind:ToolKind,values:ToolResult['values']){
 if(!values||typeof values!=='object'||Array.isArray(values))return [];
 // JSONB does not preserve the calculation engine's key order. Keep comparable
 // values on the same row before and after the explicit save and reload.
 const main=mainKeys[kind];
 const keys=[main,...Object.keys(valueLabels).filter(key=>key!==main)].filter(key=>Object.hasOwn(values,key));
 return keys.flatMap(key=>{
  const label=valueLabels[key],value=values[key];
  if(!label||!(Array.isArray(value)?value.every(item=>typeof item==='number'&&Number.isFinite(item)):typeof value==='number'&&Number.isFinite(value)))return [];
  const text=Array.isArray(value)?value.map(item=>numberFormat.format(item)).join(' / '):numberFormat.format(value);
  return [{key,label:label[0],value:text+' '+label[1],main:key===mainKeys[kind]}];
 });
}
export function audioDecimal(value:string,label:string){
 const trimmed=value.trim();
 if(!/^\d+(?:[.,]\d+)?$/.test(trimmed))throw new Error('Проверьте поле «'+label+'».');
 const result=Number(trimmed.replace(',','.'));
 if(!Number.isFinite(result))throw new Error('Слишком большое значение в поле «'+label+'».');
 return result;
}

export type AudioCar={id:string;brand:string;model:string;registrationNumber?:string;isActive?:boolean};
// Optional during a compatible rollout. Only the authenticated detail includes the vehicle.
export type SavedToolDetail=SavedTool&{revision:string;editable:boolean;car?:AudioCar};
export type CoilGroup={wiring:Wiring;coils:string[]};
type InputSnapshot={values:Record<string,string>;groups:CoilGroup[];wiring:Wiring;lines:{label:string;value:string}[]};

export const audioKey=(raw:string|null)=>raw&&/^[a-z0-9_-]{1,128}$/i.test(raw)?raw:undefined;
export const savedToolPath=(carId:string,id:string)=>'/audio-tools/cars/'+encodeURIComponent(carId)+'/saved/'+encodeURIComponent(id);
export const savedToolLink=(kind:ToolKind,carId:string,id:string)=>toolLink(kind,carId)+'&calculation='+encodeURIComponent(id);

const record=(raw:unknown)=>raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:null;
const readWiring=(raw:unknown):Wiring|null=>raw==='parallel'||raw==='series'?raw:null;
const wiringLabel=(value:Wiring)=>value==='parallel'?'Параллельно':'Последовательно';
const finite=(raw:unknown):raw is number=>typeof raw==='number'&&Number.isFinite(raw)&&raw>=0;
// Preserve the exact decimal input for supported values without scientific notation;
// a legacy value too long for the editable field is left read-only, not truncated.
function decimalInput(value:number){
 const [digits,part]=String(value).split('e-');
 if(!part)return digits.replace('.',',');
 const coefficient=digits.replace('.','');
 return '0,'+'0'.repeat(Number(part)-1)+coefficient;
}
export function readAudioSnapshot(kind:ToolKind,raw:unknown):InputSnapshot|null{
 const input=record(raw);
 if(!input)return null;
 if(kind==='impedance'){
  const wiring=readWiring(input.wiring);
  if(!wiring||!Array.isArray(input.groups)||!input.groups.length||input.groups.length>16)return null;
  const lines=[{label:'Соединение групп',value:wiringLabel(wiring)}],groups:CoilGroup[]=[];
  for(const [index,rawGroup] of input.groups.entries()){
   const group=record(rawGroup),mode=readWiring(group?.wiring);
   if(!mode||!Array.isArray(group?.coils)||!group.coils.length||group.coils.length>8||!group.coils.every(finite))return null;
   const coils=group.coils.map(decimalInput);
   if(coils.some(coil=>coil.length>9))return null;
   groups.push({wiring:mode,coils});
   lines.push({label:'Группа '+(index+1),value:wiringLabel(mode)+': '+coils.join(' / ')+' Ом'});
  }
  return {values:{},groups,wiring,lines};
 }
 const lines:InputSnapshot['lines']=[],values:Record<string,string>={};
 for(const [key,label] of fields[kind]){
  const value=input[key];
  if(!finite(value))return null;
  const text=decimalInput(value);
  if(text.length>12)return null;
  values[key]=text;
  lines.push({label,value:text});
 }
 return {values,groups:[],wiring:'series',lines};
}
