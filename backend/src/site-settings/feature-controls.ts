import {BadRequestException} from '@nestjs/common';
import type {PrismaService} from '../prisma/prisma.service';

const legacyFlags={
 sportShowcase:null,
 sportPosters:null,
 wiki:null,
 automaticSeasonChampions:null,
 communityFollows:'USD_GARAGE_JOURNAL_ENABLED',
 garageArticleEditorV2:null,
 publicEquipment:'USD_PUBLIC_EQUIPMENT_ENABLED',
 audioTools:'USD_AUDIO_TOOLS_ENABLED',
 marketPilot:'USD_MARKET_PILOT_ENABLED',
 usdPro:null,
} as const;
export type ControlledFeature=keyof typeof legacyFlags;
export type FeatureControls=Partial<Record<ControlledFeature,boolean>>;
const keys=Object.keys(legacyFlags) as ControlledFeature[];
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};

export function readFeatureControls(value:unknown):FeatureControls {
 const raw=object(value);
 const out:FeatureControls={};
 for(const key of keys)if(typeof raw[key]==='boolean')out[key]=raw[key];
 return out;
}

export function patchFeatureControls(current:FeatureControls,value:unknown):FeatureControls {
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([key,flag])=>!Object.hasOwn(legacyFlags,key)||typeof flag!=='boolean'))
  throw new BadRequestException('Некорректные переключатели разделов USD.');
 return {...readFeatureControls(current),...readFeatureControls(value)};
}

export function featureEnabled(key:ControlledFeature,controls:FeatureControls,env:Record<string,string|undefined>=process.env):boolean {
 const flag=legacyFlags[key];
 return env.USD_VENUE_LAN_MODE!=='true'&&(controls[key]??((key==='automaticSeasonChampions'||key==='garageArticleEditorV2')?false:(flag===null||env[flag]==='true')));
}

export function effectiveFeatures(controls:FeatureControls):Record<ControlledFeature,boolean> {
 return Object.fromEntries(keys.map(key=>[key,featureEnabled(key,controls)])) as Record<ControlledFeature,boolean>;
}

export function featureControlsFromNavigation(navigation:unknown){
 return readFeatureControls(object(navigation).featureControls);
}

export async function siteFeatureEnabled(db:Pick<PrismaService,'siteSettings'>,key:ControlledFeature) {
 if(process.env.USD_VENUE_LAN_MODE==='true')return false;
 const row=await db.siteSettings.findUnique({where:{id:'default'},select:{navigation:true}});
 return featureEnabled(key,featureControlsFromNavigation(row?.navigation));
}
