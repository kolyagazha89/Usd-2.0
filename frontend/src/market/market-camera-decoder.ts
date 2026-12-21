// Local, lazy-loaded fallback; frames never leave this browser.
// Import only the barcode readers used by USD, not every ZXing symbology.
import BinaryBitmapModule from '@zxing/library/cjs/core/BinaryBitmap.js';
import RGBLuminanceSourceModule from '@zxing/library/cjs/core/RGBLuminanceSource.js';
import HybridBinarizerModule from '@zxing/library/cjs/core/common/HybridBinarizer.js';
import Code128ReaderModule from '@zxing/library/cjs/core/oned/Code128Reader.js';
import EAN13ReaderModule from '@zxing/library/cjs/core/oned/EAN13Reader.js';
import jsQR from 'jsqr';
import type {MarketScanFormat} from './market-product-scan';

// The pinned package's native ESM files use extensionless internal imports.
// CJS subpaths work in both Vite and Node's externalized ESM test harness;
// Node and Vite expose the CJS default at different depths.
function interopDefault<T>(value:T):T{
 return typeof value==='function'?value:(value as {default:T}).default;
}
const BinaryBitmap=interopDefault(BinaryBitmapModule),RGBLuminanceSource=interopDefault(RGBLuminanceSourceModule);
const HybridBinarizer=interopDefault(HybridBinarizerModule),Code128Reader=interopDefault(Code128ReaderModule),EAN13Reader=interopDefault(EAN13ReaderModule);

export type CameraCode={rawValue:string;format:Exclude<MarketScanFormat,'manual'>};
const readers=[[new Code128Reader(),'code_128'],[new EAN13Reader(),'ean_13']] as const;
export function decodeMarketPixels({data,width,height}:ImageData):CameraCode|null{
 const grey=new Uint8ClampedArray(width*height);
 for(let i=0,p=0;i<grey.length;i++,p+=4)grey[i]=(data[p]+2*data[p+1]+data[p+2])>>>2;
 const bitmap=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(grey,width,height)));
 for(const [reader,format] of readers){
  try{return {rawValue:reader.decode(bitmap).getText(),format}}catch{/* Not this format in this frame. */}
  finally{reader.reset()}
 }
 const qr=jsQR(data,width,height,{inversionAttempts:'dontInvert'});
 return qr?{rawValue:qr.data,format:'qr_code'}:null;
}
