import {Allow,IsBoolean,IsString,MaxLength,Equals,IsIn,ValidateIf} from 'class-validator';

export const MAX_VOICE_PCM_BYTES=16000*2*15;
export const MAX_VOICE_BASE64_LENGTH=Math.ceil(MAX_VOICE_PCM_BYTES/3)*4;

export class OnSiteVoiceDto {
 @Allow()
 scope?:unknown;
 @IsBoolean()
 @Equals(true)
 consent!:boolean;

 @ValidateIf((_object,value)=>value!==undefined)
 @IsIn(['full','plate'])
 mode?:VoiceIntakeMode;

 @IsString()
 @MaxLength(MAX_VOICE_BASE64_LENGTH)
 pcm!:string;
}

export type VoiceIntakeMode='full'|'plate';
