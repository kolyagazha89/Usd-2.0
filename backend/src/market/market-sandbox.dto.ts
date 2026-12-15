import {IsBoolean,IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,Min} from 'class-validator';
import {sandboxDestinations,sandboxMethods,type SandboxDestination,type SandboxMethod} from './market-sandbox-policy';

export class MarketSandboxPlanDto{
 @IsIn(sandboxMethods) method!:SandboxMethod;
 @IsOptional() @IsIn(Object.keys(sandboxDestinations)) destination?:SandboxDestination;
 @IsInt() @Min(1) @Max(100_100_000) expectedTotalMinor!:number;
 @IsOptional() @IsString() @Matches(/^[a-z0-9_-]{1,128}$/i) expectedEventId?:string;
}
export class MarketSandboxPayDto{
 @IsUUID('4') requestKey!:string;
 @IsInt() @Min(1) version!:number;
 @IsIn(['APPROVE','DECLINE']) status!:'APPROVE'|'DECLINE';
 @IsBoolean() confirmed!:boolean;
 @IsInt() @Min(1) @Max(100_100_000) totalMinor!:number;
 @IsString() @IsIn(['RUB']) currency!:'RUB';
}
