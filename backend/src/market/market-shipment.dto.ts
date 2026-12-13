import {IsIn,IsInt,IsUUID,Max,Min} from 'class-validator';
import type {ShipmentAction} from './market-shipment-policy';
export class MarketShipmentDto{
 @IsIn(['PACK','SEND','DELIVER']) action!:ShipmentAction;
 @IsInt() @Min(0) @Max(2) revision!:number;
 @IsUUID('4') requestKey!:string;
}
