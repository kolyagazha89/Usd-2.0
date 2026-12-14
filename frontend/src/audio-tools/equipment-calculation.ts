import type {ToolKind} from './audio-tool-model';
import type {WikiTopic} from '../wiki/wiki-model';

const resistance={kind:'impedance',action:'Рассчитать сопротивление'} as const;
const power={kind:'energy',action:'Оценить потребление системы'} as const;
export function equipmentCalculation(category:string){
 switch(category){
  case 'SUBWOOFER':case 'AUDIO_COMPONENT':return resistance;
  case 'AMPLIFIER':case 'BATTERY':case 'GENERATOR':return power;
  default:return null;
 }
}

export const calculationGuideTopic={
 impedance:'COMPONENTS',
 'box-volume':'INSTALLATION',
 port:'INSTALLATION',
 energy:'INSTALLATION',
} as const satisfies Record<ToolKind,WikiTopic>;
