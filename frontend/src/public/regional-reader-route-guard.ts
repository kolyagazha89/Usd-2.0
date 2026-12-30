/** Explicit new reader markers are never ordinary legacy sporting queries.
 * Reject wrong path, ambiguous marker keys or mixed capabilities before either
 * dedicated reader or the existing RU reader can mount. The markers are
 * reserved on every PublicSite path; unrelated queries remain unchanged. */
export function invalidRegionalReaderMarkerRoute(path:string):boolean{
 let url:URL;try{url=new URL(path,'https://reader.invalid')}catch{return false;}
 const keys=[...url.searchParams.keys()];
 const calendar=keys.filter(key=>/^calendar(?:$|\[|\.)/i.test(key));
 const performance=keys.filter(key=>/^performance(?:$|\[|\.)/i.test(key));
 if(!calendar.length&&!performance.length)return false;
 if(!path.startsWith('/')||path.startsWith('//')||path.includes('\\')||url.origin!=='https://reader.invalid'||url.hash||calendar.length+performance.length!==1)return true;
 const key=calendar.length?calendar[0]:performance[0];
 const pathname=url.pathname.replace(/\/$/,'')||'/';
 if(calendar.length)return key!=='calendar'||url.searchParams.get(key)!=='regional'||pathname!=='/stages';
 return key!=='performance'||url.searchParams.get(key)!=='regional'||(pathname!=='/results'&&pathname!=='/records');
}
