/** Static reviewer evidence only. No DB or deployment rights. */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const repo=path.resolve(process.argv[2]??'..');
const roots=['backend/src','backend/prisma','backend/scripts','scripts','deploy','tools'];
const ignore=new Set(['node_modules','generated','dist','test','fixtures','.git']);
const methods=new Set(['findUnique','findUniqueOrThrow','upsert','update','delete']);
const uniqueCalls=[],review=[];
function walk(dir){
 if(!fs.existsSync(dir))return;
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const file=path.join(dir,entry.name);
  if(entry.isDirectory()){if(!ignore.has(entry.name))walk(file);continue;}
  if(!entry.isFile()||!/\.(tsx?|mjs|cjs|js)$/.test(entry.name)||/\.(spec|test)\.[^.]+$/.test(entry.name))continue;
  const source=fs.readFileSync(file,'utf8'),sf=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
  function visit(n){
   if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&ts.isPropertyAccessExpression(n.expression.expression)&&n.expression.expression.name.text==='season'){
    const method=n.expression.name.text;
    const loc=sf.getLineAndCharacterOfPosition(n.getStart(sf));
    const rec={file:path.relative(repo,file),line:loc.line+1,method,call:n.getText(sf).slice(0,2500)};
    if(methods.has(method)){
     const arg=n.arguments[0],where=arg&&ts.isObjectLiteralExpression(arg)?arg.properties.find(p=>ts.isPropertyAssignment(p)&&p.name.getText(sf)==='where'):undefined;
     const keys=where&&ts.isObjectLiteralExpression(where.initializer)?where.initializer.properties.map(p=>p.name?.getText(sf)):null;
     uniqueCalls.push({...rec,keys,safe:!!keys?.some(k=>k==='id'||k==='legacyId')&&!keys.includes('year')});
    }else if(['findFirst','findFirstOrThrow','findMany','updateMany','deleteMany','count'].includes(method)&&/\byear\b/.test(n.getText(sf)))review.push(rec);
   }
   ts.forEachChild(n,visit);
  }
  visit(sf);
 }
}
for(const dir of roots)walk(path.join(repo,dir));
console.log(JSON.stringify({uniqueCalls,yearReadReview:review},null,2));
if(uniqueCalls.some(c=>!c.safe))process.exitCode=1;
