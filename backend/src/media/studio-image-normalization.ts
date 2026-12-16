import {BadRequestException} from '@nestjs/common';
import {validateImageBytes} from './media-format-validation';

const bad=()=>{throw new BadRequestException('Файл повреждён или не соответствует заявленному формату');};
const pngSafe=new Set(['IHDR','PLTE','IDAT','IEND','tRNS','gAMA','cHRM','sRGB','pHYs','sBIT']);
const webpSafe=new Set(['VP8 ','VP8L','VP8X','ALPH']);

function jpeg(bytes:Buffer){
 const output=[bytes.subarray(0,2)];
 let offset=2,sawEnd=false;
 while(offset<bytes.length){
  const start=offset;
  if(bytes[offset++]!==0xff)bad();
  while(bytes[offset]===0xff)offset++;
  const marker=bytes[offset++];
  if(marker===0xd9){
   if(offset!==bytes.length)bad();
   output.push(bytes.subarray(start,offset));sawEnd=true;break;
  }
  if(!marker||marker===0xd8||marker>=0xd0&&marker<=0xd7||offset+2>bytes.length)bad();
  const length=bytes.readUInt16BE(offset);
  if(length<2||offset+length>bytes.length)bad();
  const end=offset+length;
  // Adobe's fixed APP14 transform is needed for some CMYK images. Other
  // application and comment segments are not needed to decode the pixels.
  const adobe=marker===0xee&&length===14&&bytes.toString('ascii',offset+2,offset+7)==='Adobe';
  if(!(marker>=0xe0&&marker<=0xef||marker===0xfe)||adobe)output.push(bytes.subarray(start,end));
  offset=end;
  if(marker===0xda){
   const entropy=offset;
   while(offset<bytes.length){
    if(bytes[offset]!==0xff){offset++;continue;}
    const boundary=offset++;
    while(bytes[offset]===0xff)offset++;
    const next=bytes[offset++];
    if(next===0||next>=0xd0&&next<=0xd7)continue;
    offset=boundary;break;
   }
   output.push(bytes.subarray(entropy,offset));
  }
 }
 if(!sawEnd)bad();
 return Buffer.concat(output);
}

export function normalizeStudioImage(bytes:Buffer,contentType:string){
 validateImageBytes(bytes,contentType);
 let output:Buffer;
 if(contentType==='image/jpeg')output=jpeg(bytes);
 else if(contentType==='image/png'){
  const chunks=[bytes.subarray(0,8)];
  for(let offset=8;offset<bytes.length;){
   const end=offset+12+bytes.readUInt32BE(offset);
   const name=bytes.toString('ascii',offset+4,offset+8);
   if(name==='acTL'||name==='fcTL'||name==='fdAT')bad();
   if(pngSafe.has(name))chunks.push(bytes.subarray(offset,end));
   else if((bytes[offset+4]&32)===0)bad();
   offset=end;
  }
  output=Buffer.concat(chunks);
 }else{
  const header=Buffer.from(bytes.subarray(0,12)),chunks=[header];
  for(let offset=12;offset<bytes.length;){
   const length=bytes.readUInt32LE(offset+4),end=offset+8+length+(length&1);
   const name=bytes.toString('ascii',offset,offset+4);
   if(name==='ANIM'||name==='ANMF')bad();
   if(webpSafe.has(name)){
    const chunk=Buffer.from(bytes.subarray(offset,end));
    if(name==='VP8X'){
     if(length!==10||(chunk[8]&0x02))bad();
     chunk[8]&=~0x2c;
    }
    if(length&1)chunk[chunk.length-1]=0;
    chunks.push(chunk);
   }
   offset=end;
  }
  output=Buffer.concat(chunks);
  output.writeUInt32LE(output.length-8,4);
 }
 validateImageBytes(output,contentType);
 return output;
}
