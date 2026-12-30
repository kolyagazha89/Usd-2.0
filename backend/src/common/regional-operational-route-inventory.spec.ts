import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {join,relative} from 'node:path';
import ts from 'typescript';

// Deliberate security-review fence. No production import, runtime permission,
// request handling or auto-generated acceptance of a changed route.
const sourceRoot=existsSync(join(process.cwd(),'src','registrations'))?join(process.cwd(),'src'):join(process.cwd(),'backend','src');
const reviewFile=join(sourceRoot,'common','regional-operational-route-inventory.json');
const modules=['registrations','inspections','results'] as const;
const httpDecorators=new Set(['Get','Post','Put','Patch','Delete','Options','Head','All','RequestMapping','Search','Trace','Connect']);
const knownVerbs=new Set(['Get','Post','Put','Patch','Delete','Options','Head']);
type Route={controller:string;handler:string;verb:string;path:string;controllerRoles:string[];handlerRoles:string[];public:boolean;calls:string[]};
type ReviewRoute=Route&{decision:string;target:string;operation:string|null;scopeAndLocks:string;blocker:string};
type Review={version:number;activationAuthorized:boolean;files:Record<string,string>;routes:ReviewRoute[]};
const review=JSON.parse(readFileSync(reviewFile,'utf8')) as Review;
function decorators(node:ts.Node){return ts.canHaveDecorators(node)?ts.getDecorators(node)??[]:[];}
function info(dec:ts.Decorator){
 if(!ts.isCallExpression(dec.expression)||!ts.isIdentifier(dec.expression.expression))throw Error('Non-canonical decorator requires review: '+dec.getText());
 return {name:dec.expression.expression.text,args:dec.expression.arguments};
}
function stringArg(node:ts.Expression|undefined){if(!node)return '';if(!ts.isStringLiteral(node))throw Error('Nonliteral route/role requires review: '+node.getText());return node.text;}
function decoRoles(nodes:readonly ts.Decorator[]){return nodes.map(info).filter(v=>v.name==='Roles').flatMap(v=>v.args.map(stringArg));}
function directCalls(node:ts.Node){const calls=new Set<string>();const walk=(n:ts.Node)=>{
 if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&ts.isPropertyAccessExpression(n.expression.expression)&&n.expression.expression.expression.kind===ts.SyntaxKind.ThisKeyword)
  calls.add(n.expression.expression.name.text+'.'+n.expression.name.text);
 else if(ts.isCallExpression(n)&&ts.isIdentifier(n.expression)&&['prepareOnSiteVoice','transcribeOnSiteVoice'].includes(n.expression.text))calls.add(n.expression.text);
 ts.forEachChild(n,walk);
 };walk(node);return [...calls].sort();}
function scan(file:string,source:string):Route[]{
 const f=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
 const routes:Route[]=[];
 for(const c of f.statements){
  if(!ts.isClassDeclaration(c))continue;
  const classDec=decorators(c),meta=classDec.map(info).filter(v=>v.name==='Controller');
  if(!meta.length)continue;
  if(meta.length!==1||!c.name||meta[0].args.length!==1)throw Error('Ambiguous Controller metadata: '+file);
  const prefix=stringArg(meta[0].args[0]),controllerRoles=decoRoles(classDec);
  for(const m of c.members){
   if(!ts.isMethodDeclaration(m))continue;
   const methodDec=decorators(m),values=methodDec.map(info),http=values.filter(d=>httpDecorators.has(d.name));
   if(!http.length)continue;
   if(http.length!==1||!knownVerbs.has(http[0].name)||http[0].args.length>1||!ts.isIdentifier(m.name)||!m.body)throw Error('Ambiguous HTTP mapping requires manual review: '+file+':'+m.getText());
   const suffix=stringArg(http[0].args[0]);
   routes.push({controller:c.name.text,handler:m.name.text,verb:http[0].name.toUpperCase(),path:'/'+[prefix,suffix].filter(Boolean).join('/'),controllerRoles,handlerRoles:decoRoles(methodDec),public:values.some(d=>d.name==='Public')||classDec.map(info).some(d=>d.name==='Public'),calls:directCalls(m.body)});
  }
 }
 return routes;
}
function sourceFiles(dir:string):string[]{return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?sourceFiles(join(dir,entry.name)):entry.isFile()&&entry.name.endsWith('.ts')&&!entry.name.endsWith('.spec.ts')?[join(dir,entry.name)]:[]);}
const routeKey=(r:Route)=>`${r.controller}.${r.handler}`;
const sortRoutes=(r:Route[])=>r.sort((a,b)=>routeKey(a).localeCompare(routeKey(b)));
const current=()=>sortRoutes(modules.flatMap(name=>sourceFiles(join(sourceRoot,name)).flatMap(p=>scan(relative(sourceRoot,p),readFileSync(p,'utf8')))));
function reviewedRouteShape(r:ReviewRoute):Route{return {controller:r.controller,handler:r.handler,verb:r.verb,path:r.path,controllerRoles:r.controllerRoles,handlerRoles:r.handlerRoles,public:r.public,calls:r.calls};}
describe('regional operational route audit inventory (always HOLD; no runtime rights)',()=>{
 it('every actual route is in the reviewed inventory with exact verb, path, roles, public marker and service calls',()=>{
  const actual=current(),expected=sortRoutes(review.routes.map(reviewedRouteShape));
  expect(new Set(actual.map(routeKey)).size).toBe(actual.length);
  expect(new Set(actual.map(r=>`${r.verb} ${r.path.toLowerCase().replace(/\/+$/,'')}`)).size).toBe(actual.length);
  expect(actual).toEqual(expected);
 });
 it('all reviewed source boundaries match the exact security review; changed code requires explicit re-review',()=>{
  const expectedFiles=Object.keys(review.files).sort();
  expect(expectedFiles.length).toBeGreaterThanOrEqual(15);
  const changes=expectedFiles.flatMap(file=>{const actual=createHash('sha256').update(readFileSync(join(sourceRoot,file))).digest('hex');return actual===review.files[file]?[]:[file];});
  expect(changes).toEqual([]);
 });
 it('every operational route has a reasoned explicit HOLD or EXCLUDED decision; no mutation/public flags activate',()=>{
  expect(review.version).toBe(1);expect(review.activationAuthorized).toBe(false);
  for(const r of review.routes){expect(['HOLD','EXCLUDED']).toContain(r.decision);expect(r.target.length).toBeGreaterThan(0);expect(r.scopeAndLocks.length).toBeGreaterThan(20);expect(r.blocker.length).toBeGreaterThan(20);if(r.decision==='HOLD'){expect(r.operation).not.toBeNull();expect(r.public).toBe(false);}}
  expect(review.routes.filter(r=>r.decision==='HOLD'&&r.operation==='results.create').map(routeKey)).toEqual(['ResultsController.create']);
 });
 it('scanner discovers newly added write routes; wildcard and dynamic mappings require review',()=>{
  const extra=scan('synthetic.ts',"@Controller('registrations') class Synthetic { @Post('unreviewed') newWrite(){} }");
  expect(extra).toEqual([{controller:'Synthetic',handler:'newWrite',verb:'POST',path:'/registrations/unreviewed',controllerRoles:[],handlerRoles:[],public:false,calls:[]}]);
  for(const raw of ["@Controller('x') class X { @All('unsafe') foo(){} }","@Controller('x') class X { @Post(path) foo(){} }","@Controller('x') class X { @Get() @Post() foo(){} }"])expect(()=>scan('synthetic.ts',raw)).toThrow();
 });
});
