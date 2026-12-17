import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const marker='<!-- usd-market-entry-assets -->';
const moduleEntry=/<script type="module" crossorigin src="\/assets\/[\w.-]+\.js"><\/script>/g;
const assetLinks=/<link rel="(?:modulepreload|stylesheet)" crossorigin href="\/assets\/[\w.-]+\.(?:js|css)">/g;

export function renderMarketShell(template,builtSportsDocument){
 const scripts=builtSportsDocument.match(moduleEntry)??[];
 const links=builtSportsDocument.match(assetLinks)??[];
 if(scripts.length!==1||!links.some(link=>link.includes('rel="stylesheet"'))){
  throw new Error('Expected the compiled USD entry and stylesheet');
 }
 if(template.split(marker).length!==2)throw new Error('Expected one Market asset marker');
 return template.replace(marker,[...links,...scripts].join('\n    '));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const template=await readFile(new URL('../market-shell.html',import.meta.url),'utf8');
 const distIndex=new URL('../dist/index.html',import.meta.url);
 const sportsDocument=await readFile(distIndex,'utf8');
 await writeFile(new URL('market-shell.html',distIndex),renderMarketShell(template,sportsDocument),'utf8');
}
