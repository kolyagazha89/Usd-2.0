export const wikiTopics=['BASICS','COMPONENTS','INSTALLATION','MEASUREMENTS'] as const;
type WikiTopic=typeof wikiTopics[number];

function cleanText(value:unknown,max:number){
 return typeof value==='string'&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value)?value.trim():'';
}
function reviewedDate(value:unknown,now:number){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '';
 const ms=Date.parse(value+'T00:00:00Z');
 return Number.isFinite(ms)&&ms<=now&&new Date(ms).toISOString().slice(0,10)===value?value:'';
}
export function readWikiEditorial(value:unknown,now=Date.now()){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const row=value as Record<string,unknown>,author=cleanText(row.author,100),reviewedOn=reviewedDate(row.reviewedOn,now);
 if(!wikiTopics.some(topic=>topic===row.topic)||!author||!reviewedOn||
    !Array.isArray(row.sources)||row.sources.length<1||row.sources.length>5)return null;
 const sources:{label:string;href:string}[]=[],seen=new Set<string>();
 for(const raw of row.sources){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const label=cleanText(raw.label,120),href=cleanText(raw.href,2048);
  if(!label||!href||/\s|\\/.test(href))return null;
  try{
   const url=new URL(href);
   if(url.protocol!=='https:'||!url.hostname||url.username||url.password||seen.has(url.href))return null;
   seen.add(url.href);
  }catch{return null}
  sources.push({label,href});
 }
 return {topic:row.topic as WikiTopic,author,reviewedOn,sources};
}
export function visibleWikiArticle(post:Record<string,unknown>,now=Date.now()){
 return post.isPublished===true&&typeof post.publishedAt==='string'&&Number.isFinite(Date.parse(post.publishedAt))&&
  Date.parse(post.publishedAt)<=now&&typeof post.body==='string'&&!!post.body.trim()&&!!readWikiEditorial(post.wiki,now);
}

// The editorial CMS stores both news and knowledge entries in one JSON array.
// A malformed non-null marker or old explicit type must remain private to the
// permanent ADMIN rather than being reinterpreted as ordinary news.
export function isWikiCmsRow(value:unknown):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const row=value as Record<string,unknown>;
 if(row.wiki!==null&&row.wiki!==undefined)return true;
 return ['type','kind','category','section'].some(key=>typeof row[key]==='string'&&
  ['wiki','knowledgebase','knowledge-base','knowledge_base'].includes((row[key] as string).trim().toLowerCase()));
}
