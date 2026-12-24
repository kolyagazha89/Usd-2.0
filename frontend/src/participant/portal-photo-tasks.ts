/** Stop scheduling work when the account or refresh generation changes.
 * A slow or broken photo must not block other metadata or photos. */
export async function runBoundedTasks(tasks:readonly (()=>Promise<void>)[],concurrency:number,isCurrent:()=>boolean){
 if(!Number.isInteger(concurrency)||concurrency<1)throw Error('Invalid media concurrency');
 let cursor=0;
 const worker=async()=>{while(isCurrent()&&cursor<tasks.length){const task=tasks[cursor++];try{await task()}catch{/* A failed photo retains its placeholder. */}}};
 await Promise.all(Array.from({length:Math.min(concurrency,tasks.length)},worker));
}
