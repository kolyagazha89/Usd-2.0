import {asStudioObject} from './studio-photo-registry';
import {readStudioWorks,storedStudioAlias} from './studio-profile';
import type {Prisma} from '../generated/prisma/client';
import type {CanonicalWork} from './studio-portfolio-repository';

/** Active portfolio authority never reads the frozen source's work array. */
export function studioMetadataOnly(payload:unknown){
 const row=asStudioObject(payload),profile=row.studioProfile;
 if(!profile||typeof profile!=='object'||Array.isArray(profile))return row;
 const {works:_frozen,...metadata}=asStudioObject(profile);
 return {...row,studioProfile:metadata};
}
/** Database identity/alias and existing exact public work validation must
 * agree. Validate one work only; never impose the old global portfolio cap. */
export function canonicalListedWork(entry:CanonicalWork|null|undefined){
 if(!entry||entry.membership!=='LISTED')return null;
 const stored=asStudioObject(entry.payload);
 if(typeof stored.id!=='string'||stored.id.toLowerCase()!==entry.id)return null;
 const alias=entry.legacyAlias;
 if(alias!==null&&storedStudioAlias(alias)!==alias)return null;
 if(alias===null?stored.legacyKey!==undefined:stored.legacyKey!==alias)return null;
 const work=readStudioWorks([stored])?.[0];
 if(!work||work.id!==entry.id)return null;
 return {...work,id:alias??entry.id};
}
export function canonicalWorkSummary(entry:CanonicalWork){
 const work=canonicalListedWork(entry);
 if(!work)return null;
 const excerpt=work.description||work.articleBlocks?.flatMap(block=>'text' in block&&typeof block.text==='string'?[block.text]:[]).join(' ')||'';
 return {id:work.id,workId:entry.id,title:work.title,description:excerpt.slice(0,240),
  ...(work.photos?.[0]?{photos:[work.photos[0]]}:{}),publishedAt:entry.firstPublishedAt?.toISOString()??null};
}

/** Exact DB existence probe is safe for historical non-UUID studio IDs. A
 * malformed key cannot select a frozen source when an active authority exists. */
export async function activePublicPortfolio(tx:Prisma.TransactionClient,studioId:string){
 const rows=await tx.$queryRaw<{active:boolean}[]>`SELECT active FROM "StudioPortfolioAuthority" WHERE "studioId"=${studioId} AND active`;
 return rows.length===1;
}
