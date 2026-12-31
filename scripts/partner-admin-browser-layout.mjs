/** Shared actual-browser layout guard for light national administration.
 * Color alone is insufficient: a static header's absolute glass decoration
 * once painted an entire viewport while all DOM interaction tests passed. */
export async function assertPartnerAdminLayout(page){
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.waitForFunction(()=>{
  const root=document.querySelector('.participant-portal.partner-admin-scope.usd-member.regional-calendar-workspace');
  const header=root?.querySelector('.participant-portal-header'),main=root?.querySelector('.regional-calendar-content'),hero=main?.querySelector('.participant-section'),title=hero?.querySelector('h1,h2');
  if(!root||!header||!main||!hero||!title)return false;
  const h=header.getBoundingClientRect(),m=main.getBoundingClientRect(),b=hero.getBoundingClientRect(),t=title.getBoundingClientRect();
  const white='rgb(255, 255, 255)',style=getComputedStyle(header),mobile=matchMedia('(max-width:760px)').matches;
  const pseudoAbsent=['::before','::after'].every(p=>{const s=getComputedStyle(header,p);return s.content==='none'&&s.display==='none'});
  const within=[...header.children].every(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.left>=h.left-1&&r.right<=h.right+1&&r.top>=h.top-1&&r.bottom<=h.bottom+1});
  const tx=t.left+Math.min(16,t.width/2),ty=t.top+Math.min(12,t.height/2);
  const titleHit=tx>=0&&tx<innerWidth&&ty>=0&&ty<innerHeight&&title.contains(document.elementFromPoint(tx,ty));
  const heroHit=hero.contains(document.elementFromPoint(b.left+Math.min(10,b.width/2),b.top+Math.min(16,b.height/2)));
  return style.position==='fixed'&&style.boxSizing==='border-box'&&Math.abs(h.top)<=1&&Math.abs(h.left)<=1&&Math.abs(h.right-innerWidth)<=1&&
   h.height>=(mobile?90:56)&&h.height<=(mobile?160:120)&&header.scrollWidth<=header.clientWidth+1&&within&&pseudoAbsent&&
   style.backgroundColor===white&&getComputedStyle(hero).backgroundColor===white&&
   m.top>=h.bottom-1&&m.top<=h.bottom+3&&b.top>=h.bottom+8&&b.top<=h.bottom+45&&b.left>=12&&b.right<=innerWidth-12&&titleHit&&heroHit&&
   document.documentElement.scrollWidth<=innerWidth+1;
 },null,{timeout:5000});
}
