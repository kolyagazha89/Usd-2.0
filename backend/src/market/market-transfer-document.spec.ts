import {ValidationPipe} from '@nestjs/common';
import {MarketTransferDocumentDto,MarketTransferOperationDto} from './market-transfer-document.dto';

const pipe=new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true});
const requestKey='0f87c087-5519-4ad0-9dbb-2adddd1dd9f5';
const base={requestKey,reason:'Сборка к отгрузке'};
const post={...base,fromId:'origin',toId:'dest',lines:[{skuId:'shirt-m',quantity:1}]};
const receive={...base,kind:'RECEIVE',lines:[{lineId:'line',quantity:1}]};
it('validates quantities and blocks clients from passing a physical target or balance',async()=>{
 const dispatch=(value:unknown)=>pipe.transform(value,{type:'body',metatype:MarketTransferDocumentDto});
 const operate=(value:unknown)=>pipe.transform(value,{type:'body',metatype:MarketTransferOperationDto});
 await expect(dispatch(post)).resolves.toMatchObject(post);
 await expect(operate(receive)).resolves.toMatchObject(receive);
 await expect(operate({...receive,kind:'LOSS'})).rejects.toThrow();
 await expect(operate({...receive,warehouseId:'not-the-target'})).rejects.toThrow();
 await expect(operate({...receive,lines:[{...receive.lines[0],onHand:99}]})).rejects.toThrow();
 await expect(operate({...receive,lines:[{...receive.lines[0],quantity:0}]})).rejects.toThrow();
 await expect(operate({...receive,lines:[{...receive.lines[0],quantity:1.9}]})).rejects.toThrow();
 await expect(operate({...receive,lines:[null]})).rejects.toThrow();
 await expect(dispatch({...post,lines:Array.from({length:21},(_,i)=>({skuId:'sku-'+i,quantity:1}))})).rejects.toThrow();
});
