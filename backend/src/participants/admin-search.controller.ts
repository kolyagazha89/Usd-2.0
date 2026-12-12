import {Controller,ForbiddenException,Get,Header,Query,Req} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
const limit=10;
export const adminSearchTerms=(input:unknown)=>typeof input==='string'?input.normalize('NFKC').toLocaleLowerCase('ru').replace(/[^\p{L}\p{N}\s]/gu,' ').trim().split(/\s+/).filter(Boolean).slice(0,6).map(x=>x.slice(0,64)):[];
const filter=(s:string)=>({contains:s,mode:'insensitive' as const});
const cyr=(s:string)=>s.replace(/[abcehkmoptxy]/g,x=>(({a:'а',b:'в',c:'с',e:'е',h:'н',k:'к',m:'м',o:'о',p:'р',t:'т',x:'х',y:'у'} as Record<string,string>)[x]??x));
const lat=(s:string)=>s.replace(/[авсенкмортаху]/g,x=>(({а:'a',в:'b',с:'c',е:'e',н:'h',к:'k',м:'m',о:'o',р:'p',т:'t',х:'x',у:'y'} as Record<string,string>)[x]??x));
const personSelect={id:true,firstName:true,lastName:true,middleName:true,city:true,team:true} as const;
const personTerm=(word:string):Prisma.ParticipantWhereInput=>({OR:[{firstName:filter(word)},{lastName:filter(word)},{middleName:filter(word)},{city:filter(word)},{team:filter(word)},...(word.includes('е')?[{firstName:filter(word.replace(/е/g,'ё'))},{lastName:filter(word.replace(/е/g,'ё'))}]:[]),...(word.includes('ё')?[{firstName:filter(word.replace(/ё/g,'е'))},{lastName:filter(word.replace(/ё/g,'е'))}]:[])]});
const carTerm=(word:string):Prisma.CarWhereInput=>({OR:[{brand:filter(word)},{model:filter(word)},{registrationNumber:filter(word)},{registrationNumber:filter(cyr(word))},{registrationNumber:filter(lat(word))},{participant:personTerm(word)}]});
const stageTerm=(word:string):Prisma.StageWhereInput=>({OR:[{name:filter(word)},{city:filter(word)}]});
const empty=()=>({participants:[],cars:[],teams:[],stages:[],registrations:[]});
@Controller('admin/search')
@Roles('ADMIN')
export class AdminSearchController{
 constructor(private readonly db:PrismaService){}
 @Get()
 @Header('Cache-Control','no-store')
 async search(@Req() req:AuthenticatedRequest,@Query('q') input?:string){
  // A custom permission module cannot grant access to this cross-resource directory.
  if(req.user?.role!=='ADMIN')throw new ForbiddenException('Глобальный поиск доступен только ADMIN');
  const raw=typeof input==='string'?input.trim().slice(0,120):'';
  const numbered=/^[№#]?\s*(\d{1,9})$/.exec(raw);
  if(/^([a-f0-9]{48}|[a-f0-9-]{36})$/i.test(raw)){
   const participants=await this.db.participant.findMany({where:{mergeAsSource:{is:null},OR:[{id:raw},{usdIdToken:raw.toLowerCase()}]},take:limit,select:personSelect});
   return {...empty(),participants};
  }
  const words=adminSearchTerms(raw);
  if(!words.length||(!numbered&&words.join('').length<2))return empty();
  const selectRegistration={id:true,stageId:true,participantNumber:true,participant:{select:personSelect},car:{select:{brand:true,model:true,registrationNumber:true}},stage:{select:{name:true}},numbers:{select:{number:true}},classes:{select:{number:{select:{number:true}},class:{select:{name:true,code:true,direction:{select:{name:true}}}}}}} as const;
  if(numbered){
   const number=Number(numbered[1]);if(!Number.isSafeInteger(number)||number<1)return empty();
   const registrations=await this.db.registration.findMany({where:{stage:{isDeleted:false},OR:[{participantNumber:number},{numbers:{some:{number}}}]},take:limit,orderBy:[{stage:{date:'desc'}},{id:'asc'}],select:selectRegistration});
   return {...empty(),registrations};
  }
  const [participants,cars,teams,stages,registrations]=await Promise.all([
   this.db.participant.findMany({where:{mergeAsSource:{is:null},AND:words.map(personTerm)},take:limit,orderBy:[{lastName:'asc'},{firstName:'asc'},{id:'asc'}],select:personSelect}),
   this.db.car.findMany({where:{isActive:true,AND:words.map(carTerm)},take:limit,orderBy:[{brand:'asc'},{model:'asc'},{id:'asc'}],select:{id:true,brand:true,model:true,registrationNumber:true,participant:{select:personSelect}}}),
   this.db.team.findMany({where:{AND:words.map(word=>({name:filter(word)}))},take:limit,orderBy:{name:'asc'},select:{id:true,name:true}}),
   this.db.stage.findMany({where:{isDeleted:false,AND:words.map(stageTerm)},take:limit,orderBy:[{date:'desc'},{id:'asc'}],select:{id:true,name:true,city:true,stageNumber:true}}),
   this.db.registration.findMany({where:{stage:{isDeleted:false},AND:words.map(word=>({OR:[{participant:personTerm(word)},{car:carTerm(word)},{stage:stageTerm(word)},{classes:{some:{class:{name:filter(word)}}}}]}))},take:limit,orderBy:[{stage:{date:'desc'}},{id:'asc'}],select:selectRegistration})
  ]);
  return {participants,cars,teams,stages,registrations};
 }
}
