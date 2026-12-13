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
 const keys=Object.hasOwn(values,mainKeys[kind])?[mainKeys[kind],...Object.keys(values).filter(key=>key!==mainKeys[kind])]:Object.keys(values);
 return keys.flatMap(key=>{
  const label=valueLabels[key],value=values[key];
  if(!label||value===undefined)return [];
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
