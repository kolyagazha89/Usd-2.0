import {IsIn,IsObject,IsString,IsUUID,Matches,MaxLength} from 'class-validator';
import {toolKinds,type AudioToolKind} from './calculation-engine';

export class AudioCalculationDto{
 @IsIn(toolKinds) kind!:AudioToolKind;
 @IsObject() inputs!:object;
}
export class SaveAudioCalculationDto extends AudioCalculationDto{
 @IsUUID('4') requestKey!:string;
 @IsString() @MaxLength(120) title!:string;
}

export class UpdateAudioCalculationDto extends AudioCalculationDto{
 @Matches(/^[a-f0-9]{64}$/) revision!:string;
 @IsString() @MaxLength(120) title!:string;
}
