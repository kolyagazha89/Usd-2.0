import type {RequestHandler} from 'express';
import type {PrismaService} from '../../prisma/prisma.service';

// A large request must first prove possession of a live device capability.
// This is ONLY resource admission, not authority to apply a journal: the
// controller still independently validates stage, expiry, pinned key, sealed
// package signature, replay and all journal operations.
export function createVenueSyncBodyGuard(prisma:Pick<PrismaService,'venueSyncAuthorization'>):RequestHandler {
  const maxLookups=8, maxInFlight=2;
  let lookups=0, inFlight=0;
  return async (request,response,next)=>{
    if(process.env.USD_VENUE_LAN_MODE==='true'){
      response.status(403).json({message:'Недопустимо на площадке'});return;
    }
    const match=/^Venue ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization??'');
    if(!match){response.status(401).json({message:'Требуется ключ площадки'});return;}
    if(!request.is('application/json')){
      response.status(415).json({message:'Требуется application/json'});return;
    }
    if(lookups>=maxLookups){
      response.setHeader('Retry-After','5');
      response.status(503).json({message:'Сайт занят. Повторите отправку позже.'});return;
    }
    let grant: {id:string}|null;
    lookups++;
    try{
      // Same hashing algorithm as the definitive post-parse authority check.
      // acceptedAt intentionally isn't filtered: identical signed replays are
      // needed after the central write succeeded but the ACK was lost.
      const {tokenHash}=await import('../../../scripts/venue-sync/authority.mjs');
      grant=await prisma.venueSyncAuthorization.findUnique({
        where:{tokenHash:tokenHash(match[1]),revokedAt:null,expiresAt:{gt:new Date()}},
        select:{id:true},
      });
    }catch{
      if(!request.aborted&&!response.destroyed&&!response.writableEnded)
        response.status(503).json({message:'Центральная база недоступна. Повторите отправку позже.'});
      return;
    }finally{lookups--;}
    if(request.aborted||response.destroyed||response.writableEnded)return;
    if(!grant){response.status(401).json({message:'Площадка не авторизована'});return;}
    if(inFlight>=maxInFlight){
      response.setHeader('Retry-After','5');
      response.status(503).json({message:'Сайт занят. Повторите отправку позже.'});return;
    }
    inFlight++;
    let released=false;
    const release=()=>{
      if(released)return;
      released=true;inFlight--;
      response.off('finish',release);response.off('close',release);
    };
    response.once('finish',release);
    response.once('close',release);
    next();
  };
}
