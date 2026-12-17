import assert from 'node:assert/strict';

// Measure the painted SVG and text, not their layout sizes: the link itself
// must stay put and fully tappable while everything inside contracts.
export const readIsland=dock=>dock.evaluate(nav=>{
 const box=node=>{
  const r=node.getBoundingClientRect();
  return [r.x,r.y,r.width,r.height].map(n=>Math.round(n*100)/100);
 };
 const animated=(node,part)=>getComputedStyle(node,part).transitionDuration
  .split(',').some(t=>parseFloat(t)>0.001);
 return {
  nav:box(nav),
  items:[...nav.querySelectorAll('a')].map(a=>{
   const icon=a.querySelector('svg'),label=a.querySelector('span'),r=a.getBoundingClientRect();
   const hit=(dx,dy)=>a.contains(document.elementFromPoint(r.x+dx,r.y+dy));
   return {name:label.textContent,button:box(a),icon:box(icon),label:box(label),
    hit:hit(r.width/2,2)&&hit(r.width/2,r.height-2)&&hit(r.width/2,r.height/2),
    animated:animated(nav,'::before')||animated(a,'::before')||animated(icon)||animated(label)};
  }),
 };
});

export function checkCompactIsland(before,after,motion){
 assert.deepEqual(after.nav,before.nav,'stationary dock');
 assert.equal(after.items.length,before.items.length);
 for(const [index,b] of after.items.entries()){
  const a=before.items[index];
  assert.equal(b.name,a.name);
  assert.deepEqual(b.button,a.button,b.name+' hit target moved');
  assert.ok(b.button[2]>=44&&b.button[3]>=44&&b.hit,b.name+' must stay tappable');
  for(const key of ['icon','label']){
   const ratio=b[key][2]/a[key][2];
   assert.ok(ratio>=.77&&ratio<.98,b.name+' '+key+' ratio: '+ratio);
   assert.ok(b[key][3]<a[key][3],b.name+' '+key+' did not shrink vertically');
  }
  if(motion==='reduce')assert.ok(!b.animated,'compact without motion: '+b.name);
 }
}
