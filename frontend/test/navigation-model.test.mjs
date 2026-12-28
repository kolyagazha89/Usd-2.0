import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_PUBLIC_NAVIGATION,editablePublicNavigationItems,footerPublicNavigationGroups,mobileDockNavigationItems,publicHeaderNavigationItems,publicNavigationActive,publicNavigationGroups,visiblePublicNavigationItems} from '../src/public/navigation-model.ts';

test('legacy navigation defaults to all USD public sections',()=>{
 assert.equal(visiblePublicNavigationItems({items:[]}).length,DEFAULT_PUBLIC_NAVIGATION.filter(item=>item.enabled).length);
 assert.equal(visiblePublicNavigationItems({items:[]}).some(([path])=>path==='/partners'),false);
 assert.deepEqual(visiblePublicNavigationItems(undefined)[0],['/','Главная']);
});
test('CMS can hide all menu links without silently restoring defaults',()=>{
 const rows=DEFAULT_PUBLIC_NAVIGATION.map(item=>({...item,enabled:false}));
 assert.deepEqual(visiblePublicNavigationItems({items:rows}),[]);
 assert.equal(editablePublicNavigationItems({items:rows}).length,rows.length);
});
test('CMS menu preserves renamed labels and custom order, and rejects unknown links in the public view',()=>{
 const rows=[
 {id:'news',path:'/news',label:'Журнал',enabled:true,sortOrder:2},
 {id:'bad',path:'javascript:alert(1)',label:'Bad',enabled:true,sortOrder:0},
 {id:'stages',path:'/stages',label:'Афиша',enabled:true,sortOrder:1},
 {id:'duplicate',path:'/stages',label:'Подмена',enabled:true,sortOrder:0},
 {id:'rules',path:'/rules',label:'Правила',enabled:false,sortOrder:3},
 ];
 assert.deepEqual(visiblePublicNavigationItems({items:rows}),[['/stages','Афиша'],['/news','Журнал']]);
 const editable=editablePublicNavigationItems({items:rows});
 assert.equal(editable.length,DEFAULT_PUBLIC_NAVIGATION.length);
 assert.equal(editable.find(item=>item.path==='/')?.enabled,false);
});


test('footer uses CMS labels, order and visibility instead of hard-coded extra routes',()=>{
 const rows=[
  {id:'partners',path:'/partners',label:'Наши спонсоры',enabled:false,sortOrder:0},
  {id:'news',path:'/news',label:'Журнал USD',enabled:true,sortOrder:1},
  {id:'results',path:'/results',label:'Таблица результатов',enabled:true,sortOrder:2},
  {id:'stages',path:'/stages',label:'Календарь',enabled:true,sortOrder:3},
  {id:'rules',path:'/rules',label:'Правила',enabled:false,sortOrder:4},
  {id:'contacts',path:'/contacts',label:'Связаться',enabled:true,sortOrder:5},
 ];
 assert.deepEqual(footerPublicNavigationGroups({items:rows},{features:{usdPro:false}}),{
  competitions:[['/results','Таблица результатов'],['/stages','Календарь']],
  community:[['/news','Журнал USD']],
  information:[['/contacts','Связаться']],
 });
 const hidden=DEFAULT_PUBLIC_NAVIGATION.map(item=>({...item,enabled:false}));
 assert.deepEqual(footerPublicNavigationGroups({items:hidden},{features:{usdPro:false}}),{competitions:[],community:[],information:[]});
 const legacy=footerPublicNavigationGroups({items:[]});
 assert.equal(legacy.community.some(([path])=>path==='/partners'),false);
 assert.equal(legacy.competitions.some(([path])=>path==='/stages'),true);
});

test('public footer renders CMS menu groups without hiding mandatory legal documents',async()=>{
 const {readFile}=await import('node:fs/promises');
 const shell=await readFile(new URL('../src/public/PremiumShell.tsx',import.meta.url),'utf8');
 assert.match(shell,/footerPublicNavigationGroups\(settings\?\.navigation,settings\)/);
 for(const group of ['competitions','community','information'])assert.match(shell,new RegExp('footerLinks\\.'+group+'\\.map'));
 for(const legal of ['/privacy','/terms','/consent'])assert.ok(shell.includes("'"+legal+"'"));
 assert.doesNotMatch(shell,/const mainLinks=visiblePublicNavigationItems/);
});

test('mobile dock respects CMS visibility, labels and order while reserving an account slot',()=>{
 assert.deepEqual(mobileDockNavigationItems(undefined),[['/','Главная'],['/stages','Этапы'],['/results','Результаты']]);
 const rows=[
  {path:'/news',label:'Журнал',enabled:true,sortOrder:2},
  {path:'/results',label:'Скрытый результат',enabled:false,sortOrder:0},
  {path:'/partners',label:'Партнёры',enabled:true,sortOrder:1},
  {path:'/stages',label:'Календарь',enabled:true,sortOrder:3},
  {path:'/rules',label:'Правила',enabled:true,sortOrder:4},
  {path:'javascript:alert(1)',label:'Небезопасный пункт',enabled:true,sortOrder:0},
 ];
 assert.deepEqual(mobileDockNavigationItems({items:rows}),[['/partners','Партнёры'],['/news','Журнал'],['/stages','Календарь']]);
 assert.deepEqual(mobileDockNavigationItems({items:DEFAULT_PUBLIC_NAVIGATION.map(item=>({...item,enabled:false}))}),[]);
});

test('mobile dock uses CMS entries and an independent account action instead of hardcoded shortcuts',async()=>{
 const {readFile}=await import('node:fs/promises');
 const shell=await readFile(new URL('../src/public/PremiumShell.tsx',import.meta.url),'utf8');
 const css=await readFile(new URL('../src/public/premium-public.css',import.meta.url),'utf8');
 assert.match(shell,/mobileDockNavigationItems\(settings\?\.navigation,settings\)/);
 assert.match(shell,/dockItems\.map/);
 assert.match(shell,/<Link to=\{account\} className=\{dockRouteActive/);
 assert.doesNotMatch(shell,/\[\[Home,'\/'/);
 assert.match(css,/grid-template-columns:repeat\(var\(--usd-dock-columns,4\)/);
});

test('Hall of Fame follows records in defaults and existing published menus',()=>{
 const published={items:[{path:'/records',label:'Наши рекорды',enabled:true,sortOrder:3},{path:'/participants',enabled:true,sortOrder:4}]};
 const expected=[['/records','Наши рекорды'],['/hall-of-fame','Зал славы'],['/participants','Участники']];
 assert.deepEqual(visiblePublicNavigationItems(published),expected);
 const defaults=visiblePublicNavigationItems(undefined);
 assert.deepEqual(defaults[defaults.findIndex(([path])=>path==='/records')+1],expected[1]);
 assert.equal(editablePublicNavigationItems(published).find(item=>item.path==='/hall-of-fame')?.enabled,true);
 assert.deepEqual(visiblePublicNavigationItems({items:[...published.items,{path:'/hall-of-fame',enabled:false,sortOrder:5}]}),[expected[0],expected[2]]);
});

const available={features:{marketPilot:true,audioTools:true,publicEquipment:true,usdPro:false}};
const links=[['/equipment','Оборудование'],['/tools','Калькуляторы'],['/market','USD Market']];
test('legacy menus keep gated footer defaults without automatically adding header or dock links',()=>{
 for(const old of [undefined,{items:[]},{items:[{path:'/stages',enabled:true}]}]){
  assert.deepEqual(footerPublicNavigationGroups(old,available).community.slice(-3),links);
  assert.deepEqual(visiblePublicNavigationItems(old,available),visiblePublicNavigationItems(old));
  assert.deepEqual(mobileDockNavigationItems(old,available),mobileDockNavigationItems(old));
  assert.deepEqual(footerPublicNavigationGroups(old,{}).community.filter(([url])=>links.some(([path])=>path===url)),[]);
 }
});
test('explicit route settings outrank fallback, flags and pause outrank explicit rows before dock truncation',()=>{
 const custom={items:[
  {path:'/cars',label:'Гаражи',enabled:true,sortOrder:3},
  {path:'/equipment',label:'Справочник',enabled:true,sortOrder:2},
  {path:'/tools',label:'Расчёты',enabled:false,sortOrder:1},
  {path:'/market',label:'Мерч',enabled:true,sortOrder:0},
  {path:'/news',label:'Пресса',enabled:true,sortOrder:4},
 ]};
 const expected=[['/market','Мерч'],['/equipment','Справочник'],['/cars','Гаражи'],['/news','Пресса']];
 assert.deepEqual(visiblePublicNavigationItems(custom,available),expected);
 assert.deepEqual(footerPublicNavigationGroups(custom,available).community,expected);
 assert.deepEqual(mobileDockNavigationItems(custom,{...available,market:{storefrontPaused:true}}),expected.slice(1));
 assert.deepEqual(footerPublicNavigationGroups(custom,{...available,market:{storefrontPaused:true}}).community,expected.slice(1));
 assert.deepEqual(visiblePublicNavigationItems(custom),expected.slice(2));
 assert.deepEqual(footerPublicNavigationGroups(custom,{features:{marketPilot:'true',usdPro:false}}).community,expected.slice(2));
});
test('editing another title preserves implicit footer links, an explicit disabled row suppresses fallback',async()=>{
 const {publishedMenuRows}=await import('../src/public/navigation-model.ts');
 const draft=editablePublicNavigationItems({items:[{path:'/news',enabled:true}]});
 draft[0].label='События';
 const published=publishedMenuRows(draft);
 assert.equal(published.some(row=>links.some(([url])=>url===row.path)),false);
 assert.deepEqual(footerPublicNavigationGroups({items:published},available).community,[['/news','События'],...links]);
 const hidden=publishedMenuRows(draft.map(row=>row.path==='/market'?{...row,implicit:false,enabled:false}:row));
 assert.equal(hidden.some(row=>'implicit' in row),false);
 assert.deepEqual(footerPublicNavigationGroups({items:hidden},available).community,[['/news','События'],...links.slice(0,2)]);
});

test('independent studios obey the publication gate while retaining legacy aliases and dock CMS order',()=>{
 const rows={items:[{path:'/partners',label:'Наши партнёры',enabled:true,sortOrder:1},{path:'/news',label:'Новости',enabled:true,sortOrder:2},{path:'/results',enabled:true,sortOrder:3}]};
 const items=publicHeaderNavigationItems(rows,{features:{usdPro:true}});
 const groups=publicNavigationGroups(items);
 assert.deepEqual(groups.map(g=>g.id),['competitions','community','information']);
 assert.deepEqual(groups[1].items,[['/usd-pro','Студии'],['/news','Новости']]);
 assert.deepEqual(groups[2].items,[['/partners','Наши партнёры']]);
 assert.equal(publicHeaderNavigationItems(rows,{features:{usdPro:false}}).some(([p])=>p==='/usd-pro'),false);
 assert.equal(footerPublicNavigationGroups(rows,{features:{usdPro:true}}).community[0][0],'/usd-pro');
 assert.equal(mobileDockNavigationItems(rows,{features:{usdPro:true}}).some(([p])=>p==='/usd-pro'),false);
 assert.equal(publicNavigationActive('/partners?view=studios&studio=test','/usd-pro'),true);
 assert.equal(publicNavigationActive('/partners?view=studios','/partners'),false);
 assert.equal(publicNavigationActive('/usd-pro/studio/works/project','/usd-pro'),true);
 assert.equal(publicNavigationActive('/partners','/partners'),true);
});

test('separate commercial authority opens a paused legacy navigation only for an explicitly admitted Market',()=>{
 const custom={items:[{path:'/market',enabled:true,sortOrder:0},{path:'/news',enabled:true,sortOrder:1}]};
 const stock={...available,market:{storefrontPaused:true,commercialStorefrontOpen:false}};
 const open={...stock,market:{storefrontPaused:true,commercialStorefrontOpen:true}};
 for(const get of [visiblePublicNavigationItems,publicHeaderNavigationItems,mobileDockNavigationItems,(n,a)=>footerPublicNavigationGroups(n,a).community]){
  assert.ok(!get(custom,stock).some(([p])=>p==='/market'));
  assert.ok(get(custom,open).some(([p])=>p==='/market'));
  assert.ok(!get(custom,{...open,features:{...open.features,marketPilot:false}}).some(([p])=>p==='/market'));
  assert.ok(!get({items:[{path:'/market',enabled:false,sortOrder:0}]},open).some(([p])=>p==='/market'));
  assert.ok(!get(custom,{...stock,market:{...stock.market,commercialStorefrontOpen:'true'}}).some(([p])=>p==='/market'));
 }
});
