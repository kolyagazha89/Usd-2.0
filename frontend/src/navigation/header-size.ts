/** Reserve the rendered border-box, including iOS safe-area padding. */
export function observeHeaderSize(header: HTMLElement, property: string) {
 const shell=header.closest<HTMLElement>('.usd-live,.usd-member');
 if(!shell)return ()=>{};
 const previous=shell.style.getPropertyValue(property);
 const view=header.ownerDocument.defaultView;
 let frame:number|null=null;
 const measure=()=>{
  const height=Math.ceil(header.getBoundingClientRect().height);
  const value=`${height}px`;
  if(height>0&&shell.style.getPropertyValue(property)!==value)shell.style.setProperty(property,value);
 };
 // Reserve space before the first paint. Subsequent changes must not modify
 // ancestor layout inside ResizeObserver delivery: reading progress and scroll
 // restoration also observe the root/body, including on Safari.
 measure();
 const scheduleMeasure=()=>{
  if(!view){measure();return;}
  if(frame!==null)return;
  frame=view.requestAnimationFrame(()=>{frame=null;measure()});
 };
 const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(scheduleMeasure);
 observer?.observe(header);
 view?.addEventListener('resize',scheduleMeasure);
 return ()=>{
  observer?.disconnect();
  view?.removeEventListener('resize',scheduleMeasure);
  if(frame!==null)view?.cancelAnimationFrame(frame);
  if(previous)shell.style.setProperty(property,previous);
  else shell.style.removeProperty(property);
 };
}
