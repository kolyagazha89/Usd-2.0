import React, { act } from "react";
import assert from "node:assert/strict";
import { createRoot } from "react-dom/client";
import { AdminShell } from "../../src/admin/AdminShell";

export async function runSidebarWorkflow() {
  const root = createRoot(document.getElementById("root")!);
  let navigated = "";
  const props = {
    user: { id: "admin", role: "ADMIN", email: "admin@example.invalid" } as any,
    go: (path: string) => { navigated = path; },
    mobileOpen: false,
    setMobileOpen: () => {},
    onLogout: async () => {},
    PageContent: () => <div>Admin page</div>,
    roleName: { ADMIN: "Администратор", PARTICIPANT: "Участник" } as any,
  };
  const renderAt = async (path: string) => {
    await act(async () => root.render(<AdminShell {...props} path={path} />));
  };
  await renderAt("/admin/users");
  const menu=()=>document.querySelector<HTMLElement>('.sidebar > nav')!;
  const labels=()=>Array.from(menu().querySelectorAll('.nav-item'),i=>i.textContent?.trim());
  const switcher=()=>menu().querySelector<HTMLButtonElement>('.workspace-switch')!;
  const click=async(el:HTMLButtonElement)=>act(async()=>el.click());
  const selectSpace=async(name:string)=>{
    const el=menu().querySelector<HTMLButtonElement>(`.workspace-option[aria-label="${name}"]`)!;
    assert.ok(el,`workspace ${name} is visible`);await click(el);
  };
  assert.equal(menu().getAttribute('aria-label'),'Основное меню');
  assert.match(switcher().getAttribute('aria-label')!,/Система и настройки/);
  assert.match(menu().querySelector('[aria-current="page"]')!.textContent!,/Пользователи и доступы/);
  assert.ok(!labels().includes('Инспекции'),'unrelated destinations do not consume sidebar height');
  await click(switcher());
  assert.equal(menu().querySelectorAll('.workspace-option').length,7,'knowledge workspace is separate and pilot-off Market is omitted');
  assert.equal(labels().length,0,'workspace list replaces (does not expand above) all links');
  await selectSpace('Соревнования и судейство');
  assert.equal(navigated,'','browsing another workspace must not navigate away from a form');
  assert.equal(menu().querySelector('[aria-current="page"]'),null);
  const inspections=[...menu().querySelectorAll<HTMLButtonElement>('.nav-item')].find(i=>i.textContent==='Инспекции')!;
  inspections.focus();await click(inspections);assert.equal(navigated,'/admin/inspections');
  await renderAt('/admin/inspections?stageId=1');
  assert.equal(document.activeElement,inspections,'same-workspace navigation retains keyboard focus');
  assert.equal(menu().querySelector('[aria-current="page"]')!.textContent,'Инспекции');
  await renderAt('/admin/partners?queue=1&section=usd-pro');
  assert.equal(menu().querySelector('[aria-current="page"]')!.textContent,'Студии автозвука');
  assert.equal(menu().querySelectorAll('[aria-current="page"]').length,1);
  await renderAt('/admin/partners?queue=1');
  assert.equal(menu().querySelector('[aria-current="page"]')!.textContent,'Партнёры');
  await renderAt('/admin/wiki');
  assert.match(switcher().getAttribute('aria-label')!,/База знаний/);
  assert.deepEqual(labels(),['Статьи редакции','Заявки и редакция','Форум']);
  assert.equal(menu().querySelector('[aria-current="page"]')!.textContent,'Статьи редакции');
  await renderAt('/admin/wiki?tab=moderation');assert.equal(menu().querySelector('[aria-current="page"]')!.textContent,'Заявки и редакция');
  await renderAt('/admin/news?section=wiki');assert.equal(menu().querySelector('[aria-current="page"]')!.textContent,'Статьи редакции');
  await renderAt('/admin/wiki-forum');assert.equal(menu().querySelector('[aria-current="page"]')!.textContent,'Форум');
  await renderAt('/admin/news');assert.equal(menu().querySelector('[aria-current="page"]')!.textContent,'Новости');assert.ok(!labels().includes('Форум'));
  await renderAt('/admin/cars/configurations?carId=example');
  assert.match(switcher().textContent!,/Участники и автомобили/);
  assert.equal(menu().querySelector('[aria-current="page"]')!.textContent,'Автомобили');
  await renderAt('/admin/market?tab=orders');
  assert.equal(menu().querySelector('[aria-current="page"]')!.textContent,'USD Market','direct admin Market access retains existing gate exception');
  await act(async()=>root.render(<AdminShell {...props} path="/admin/inspections" user={{...props.user,role:'JUDGE',customRoleId:'judge',customRole:{permissions:{inspections:['view']}}}}/>));
  assert.deepEqual(labels(),['Инспекции'],'a restricted staff account sees no foreign destination');
  assert.equal(switcher(),null,'a staff account with one direction has no dead switch');
  await act(async()=>root.render(<AdminShell {...props} path="/admin/cars" user={{...props.user,role:'PARTICIPANT',customRoleId:'staff',customRole:{permissions:{cars:['*']}}}}/>));
  assert.ok(!labels().includes('Автомобили'),'cars grant alone cannot load the ParticipantsController car list');
  await act(async()=>root.render(<AdminShell {...props} path="/admin/participants" user={{...props.user,role:'PARTICIPANT',customRoleId:'staff',customRole:{permissions:{participants:['view'],cars:['*'],teams:['*']}}}}/>));
  assert.ok(labels().includes('Автомобили'),'cars wildcard plus participants:view allows the list');
  assert.ok(!labels().includes('Команды'),'team admin list is strictly ADMIN at service level');
  assert.ok(!labels().includes('Объединение автомобилей'),'car merges remain ADMIN-only');
  await act(async()=>root.render(<AdminShell {...props} path="/admin/statistics" user={{...props.user,role:'PARTICIPANT',customRoleId:'analytics',customRole:{permissions:{statistics:['view']}}}}/>));
  assert.ok(labels().includes('Отчёт по сезону'),'statistics:view delegates season report GET; public seasons require no additional permission');
  assert.ok(!labels().includes('Сезоны'),'view statistics must not grant editing seasons');
  (globalThis as any).__usdTestMarketStatus={enabled:false,stockOperations:true};
  try{
   await renderAt('/admin');await click(switcher());await selectSpace('USD Market');
   assert.equal(navigated,'/admin/market','closed storefront + open warehouse: enter Market in one action');
   await renderAt('/admin/market?tab=orders');await click(switcher());await selectSpace('USD Market');
   assert.equal(navigated,'/admin/market','reselecting current Market does not reset its internal route');
   assert.deepEqual(labels(),['USD Market']);
   navigated='';await click(menu().querySelector<HTMLButtonElement>('.nav-item')!);
   assert.equal(navigated,'','its active contextual link must not reset order/warehouse state or duplicate history');
  }finally{delete (globalThis as any).__usdTestMarketStatus;}

  await act(async () => root.unmount());
}

export async function runVenueSidebarWorkflow() {
  (window as Window & {__USD_VENUE_MODE__?:boolean}).__USD_VENUE_MODE__=true;
  const root=createRoot(document.getElementById("root")!);
  let navigated="";
  const user={id:"staff",role:"ADMIN",email:"staff@example.invalid"} as any;
  const props={
    user,go:(path:string)=>{navigated=path;},mobileOpen:false,
    setMobileOpen:()=>{},onLogout:async()=>{},
    PageContent:()=> <div>Event day workspace</div>,
    roleName:{ADMIN:"Администратор",PARTICIPANT:"Участник"} as any,
  };
  try {
    await act(async()=>root.render(<AdminShell {...props} path="/admin/event-day"/>));
    assert.match(document.querySelector(".venue-admin-banner")?.textContent??"",/ЛОКАЛЬНЫЙ ЭТАП/);
    assert.equal(document.querySelector(".admin-site-switch"),null,"no public site switch during offline judging");
    assert.equal(document.querySelector(".admin-member-switch"),null,"no participant workspace switch");
    assert.equal(document.querySelector(".topbar .role-pill")?.textContent,"Администратор");
    const nav=document.querySelector(".sidebar > nav")!;
    assert.equal(nav.querySelector('.workspace-switch'),null,'no extra hop on the local network');
    assert.equal(nav.querySelector('.workspace-title')!.textContent,'Локальный этап');
    const items=[...nav.querySelectorAll<HTMLButtonElement>(".nav-item")];
    const labels=items.map(item=>item.textContent?.trim());
    assert.deepEqual(labels,[
      "День соревнований","Регистрации","Инспекции","Результаты","Участники","Автомобили",
    ]);
    const brand=document.querySelector<HTMLButtonElement>(".brand-button")!;
    await act(async()=>brand.click());
    assert.equal(navigated,"/admin/event-day","logo must stay inside event desk on LAN");
  } finally {
    await act(async()=>root.unmount());
    delete (window as Window & {__USD_VENUE_MODE__?:boolean}).__USD_VENUE_MODE__;
  }
}

export async function runSingleHopFocusWorkflow(){
 const root=createRoot(document.getElementById('root')!);
 (globalThis as any).__usdTestMarketStatus={enabled:true};
 let allow=false;
 function Host(){
  const [path,setPath]=React.useState('/admin');
  return <AdminShell user={{id:'staff',role:'ADMIN',email:'staff@example.invalid'} as any} path={path}
   go={target=>{if(allow)setPath(target)}} mobileOpen={false} setMobileOpen={()=>{}} onLogout={async()=>{}}
   PageContent={()=> <button>Рабочий экран</button>} roleName={{ADMIN:'Администратор'} as any}/>;
 }
 try{
  await act(async()=>root.render(<Host/>));
  const el=(selector:string)=>document.querySelector<HTMLButtonElement>(selector)!;
  await act(async()=>el('.workspace-switch').click());
  const market=el('.workspace-option[aria-label="USD Market"]');market.focus();
  await act(async()=>market.click());
  assert.equal(document.activeElement,market,'declining to leave a form does not steal focus');
  allow=true;await act(async()=>market.click());
  assert.equal(document.activeElement,el('.nav-item[aria-current="page"]'),'keyboard focus follows successful direct entry to Market');
 }finally{await act(async()=>root.unmount());delete (globalThis as any).__usdTestMarketStatus;}
}

export async function runDrawerFocusWorkflow(){
 const root=createRoot(document.getElementById('root')!);
 const resize=async(width:number)=>act(async()=>{
  Object.defineProperty(window,'innerWidth',{value:width,configurable:true});
  window.dispatchEvent(new window.Event('resize'));
 });
 function Host(){
  const [mobileOpen,setMobileOpen]=React.useState(false);
  const [path,go]=React.useState('/admin/results');
  return <AdminShell user={{id:'staff',role:'ADMIN',email:'staff@example.invalid'} as any} path={path} go={go}
   mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} onLogout={async()=>{}}
   PageContent={()=> <button>Рабочий экран</button>} roleName={{ADMIN:'Администратор'} as any}/>;
 }
 const el=(selector:string)=>document.querySelector<HTMLElement>(selector)!;
 const click=async(selector:string)=>act(async()=>el(selector).click());
 const key=async(key:string,shiftKey=false)=>act(async()=>{document.dispatchEvent(new window.KeyboardEvent('keydown',{key,shiftKey,cancelable:true}))});
 const initial=window.innerWidth;
 try{
  await resize(390);await act(async()=>root.render(<Host/>));
  const sidebar=el('#usd-admin-sidebar'),main=el('.app-shell>.main'),opener=el('.menu-button');
  assert.ok(sidebar.hasAttribute('inert'));
  await click('.menu-button');assert.equal(sidebar.hasAttribute('inert'),false);
  assert.ok(main.hasAttribute('inert'));assert.equal(document.activeElement,el('.mobile-close'));
  el('.logout-button').focus();await key('Tab');assert.equal(document.activeElement,el('.brand-button'));
  await key('Tab',true);assert.equal(document.activeElement,el('.logout-button'));
  await key('Escape');assert.ok(sidebar.hasAttribute('inert'));assert.equal(document.activeElement,opener);
  assert.equal(main.hasAttribute('inert'),false);
  await click('.menu-button');await click('.workspace-switch');
  const focused=document.activeElement!;assert.ok(focused.classList.contains('workspace-option'));
  await act(async()=>{focused.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))});
  assert.ok(sidebar.hasAttribute('inert'));assert.equal(document.activeElement,opener);
  await click('.menu-button');await click('.mobile-backdrop');assert.equal(document.activeElement,opener);
  await click('.menu-button');assert.ok(el('.workspace-detail'));await click('.workspace-switch');assert.ok(el('.workspace-index'));await click('.workspace-option[aria-label="Соревнования и судейство"]');assert.equal(document.activeElement,el('.nav-item.active'));await click('.nav-item:not(.active)');assert.ok(sidebar.hasAttribute('inert'));assert.equal(document.activeElement,opener);
  await click('.menu-button');await resize(1440);
  assert.equal(sidebar.hasAttribute('inert'),false);assert.equal(main.hasAttribute('inert'),false);
  assert.equal(document.body.style.overflow,'');
  el('.brand-button').focus();await resize(800);
  assert.ok(sidebar.hasAttribute('inert'));assert.equal(document.activeElement,opener);
 }finally{await act(async()=>root.unmount());await resize(initial)}
}
