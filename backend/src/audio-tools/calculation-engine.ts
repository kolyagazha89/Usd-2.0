import {BadRequestException} from '@nestjs/common';

export const toolKinds=['impedance','box-volume','port','energy'] as const;
export type AudioToolKind=typeof toolKinds[number];
type Wiring='series'|'parallel';
type NumericResult=Record<string,number|number[]>;
const version='usd-audio-v1';

function object(raw:unknown):Record<string,unknown>{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new BadRequestException('Укажите параметры расчёта');
 return raw as Record<string,unknown>;
}

function numberIn(value:unknown,label:string,min:number,max:number,defaultValue?:number){
 const n=value??defaultValue;
 if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw new BadRequestException(label+': от '+min+' до '+max);
 return n;
}
const rounded=(value:number)=>Math.round(value*1000)/1000;

function wiring(value:unknown):Wiring{
 if(value!=='series'&&value!=='parallel')throw new BadRequestException('Выберите последовательное или параллельное соединение');
 return value;
}
function combine(mode:Wiring,parts:number[]){
 return mode==='series'?parts.reduce((sum,value)=>sum+value,0):1/parts.reduce((sum,value)=>sum+1/value,0);
}

function impedance(input:Record<string,unknown>){
 const outer=wiring(input.wiring);
 if(!Array.isArray(input.groups)||input.groups.length<1||input.groups.length>16)throw new BadRequestException('Добавьте от 1 до 16 групп');
 const groups=input.groups.map(raw=>{
  const group=object(raw),mode=wiring(group.wiring);
  if(!Array.isArray(group.coils)||group.coils.length<1||group.coils.length>8)throw new BadRequestException('В группе должно быть от 1 до 8 катушек');
  const coils=group.coils.map(value=>numberIn(value,'Номинал катушки, Ом',0.1,64));
  return {wiring:mode,coils};
 });
 const impedances=groups.map(group=>combine(group.wiring,group.coils));
 return {inputs:{wiring:outer,groups},values:{ohms:rounded(combine(outer,impedances)),groupOhms:impedances.map(rounded)},
  assumption:'nominal-load' as const};
}

function volume(input:Record<string,unknown>){
 const widthCm=numberIn(input.widthCm,'Ширина, см',1,500),heightCm=numberIn(input.heightCm,'Высота, см',1,500);
 const depthCm=numberIn(input.depthCm,'Глубина, см',1,500),panelMm=numberIn(input.panelMm,'Толщина стенки, мм',1,100);
 const driverLitres=numberIn(input.driverLitres,'Вытеснение динамиков, л',0,2000,0);
 const portLitres=numberIn(input.portLitres,'Вытеснение порта, л',0,2000,0);
 const bracingLitres=numberIn(input.bracingLitres,'Вытеснение распорок, л',0,2000,0);
 const bothWalls=2*panelMm/10,width=widthCm-bothWalls,height=heightCm-bothWalls,depth=depthCm-bothWalls;
 if(Math.min(width,height,depth)<=0)throw new BadRequestException('Внутренние размеры должны быть положительными после вычета стенок');
 const gross=width*height*depth/1000,displaced=driverLitres+portLitres+bracingLitres;
 if(gross-displaced<0.001)throw new BadRequestException('Вытеснение не может занимать весь внутренний объём');
 return {inputs:{widthCm,heightCm,depthCm,panelMm,driverLitres,portLitres,bracingLitres},values:{
  widthInsideCm:rounded(width),heightInsideCm:rounded(height),depthInsideCm:rounded(depth),grossLitres:rounded(gross),
  displacedLitres:rounded(displaced),netLitres:rounded(gross-displaced),
 },assumption:'rectangular-net-volume' as const};
}

function port(input:Record<string,unknown>){
 const netLitres=numberIn(input.netLitres,'Чистый объём короба, л',1,2000),diameterCm=numberIn(input.diameterCm,'Внутренний диаметр, см',1,60);
 const frequencyHz=numberIn(input.frequencyHz,'Частота настройки, Гц',10,200);
 const radius=diameterCm/200,area=Math.PI*radius**2,speed=343,volumeM3=netLitres/1000;
 // Approximate straight, circular duct. One end at a baffle, one free.
 const correction=(0.85+0.61)*radius;
 const effective=area/(volumeM3*(2*Math.PI*frequencyHz/speed)**2);
 const physical=effective-correction;
 if(physical<0.001)throw new BadRequestException('При этих размерах положительную длину не получить: измените диаметр, частоту или объём короба');
 return {inputs:{netLitres,diameterCm,frequencyHz},values:{
  physicalLengthCm:rounded(physical*100),effectiveLengthCm:rounded(effective*100),
  endCorrectionCm:rounded(correction*100),portAreaCm2:rounded(area*10000),airColumnLitres:rounded(area*physical*1000),
 },assumption:'one-flanged-round-port' as const};
}

function energy(input:Record<string,unknown>){
 const outputWatts=numberIn(input.outputWatts,'Выходная мощность RMS, Вт',1,100000);
 const voltage=numberIn(input.voltage,'Напряжение источника, В',6,60);
 const efficiencyPct=numberIn(input.efficiencyPct,'КПД, %',1,100);
 const runHours=numberIn(input.runHours,'Время работы, ч',0,24);
 const inputPower=outputWatts/(efficiencyPct/100),current=inputPower/voltage;
 return {inputs:{outputWatts,voltage,efficiencyPct,runHours},values:{inputWatts:rounded(inputPower),
  currentAmps:rounded(current),energyWh:rounded(inputPower*runHours),chargeAh:rounded(current*runHours)},
  assumption:'continuous-output' as const};
}

export function calculateAudioTool(kind:string,raw:unknown):{
 kind:AudioToolKind;formulaVersion:string;inputs:object;values:NumericResult;assumption:string;
}{
 const input=object(raw);
 switch(kind){
  case 'impedance':return {kind,formulaVersion:version,...impedance(input)};
  case 'box-volume':return {kind,formulaVersion:version,...volume(input)};
  case 'port':return {kind,formulaVersion:version,...port(input)};
  case 'energy':return {kind,formulaVersion:version,...energy(input)};
  default:throw new BadRequestException('Калькулятор не найден');
 }
}
