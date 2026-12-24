type VerticalRect={top:number;bottom:number};

/** Keep a focused field within the visual viewport and outside the reserved
 * cabinet chrome. Zero means no correction: ordinary manual scrolling is untouched. */
export function memberFocusScrollDelta(field:VerticalRect,viewport:VerticalRect,headerBottom:number,dockTop:number):number{
 const top=Math.max(viewport.top,headerBottom)+12,bottom=Math.min(viewport.bottom,dockTop)-12;
 if(bottom<=top)return 0;
 if(field.top>=top&&field.bottom<=bottom)return 0;
 return (field.bottom-field.top>bottom-top)?field.top-top:(field.top+field.bottom-top-bottom)/2;
}
