export const validPhoto=(file:File)=>['image/jpeg','image/png','image/webp'].includes(file.type)&&file.size>0&&file.size<=10*1024*1024;

export async function preparePhoto(file:File,maxSide=1920){
 const image=await createImageBitmap(file);
 try{
  const scale=Math.min(1,maxSide/Math.max(image.width,image.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
  const context=canvas.getContext('2d');
  if(!context)throw new Error('Не удалось подготовить фотографию.');
  context.drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/webp',.88));
  if(!blob||blob.size>5*1024*1024)throw new Error('Не удалось подготовить фотографию.');
  return new File([blob],blob.type==='image/webp'?'portfolio.webp':'portfolio.png',{type:blob.type});
 }finally{image.close();}
}
