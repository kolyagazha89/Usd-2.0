import {jest} from '@jest/globals';
import express from 'express';
import request from 'supertest';
import {createHash} from 'node:crypto';
import {createVenueSyncBodyGuard} from './venue-sync-body-guard';

const path='/stages/venue/sync';
const token='a'.repeat(43), hash=createHash('sha256').update(token).digest('hex');

function fixture(lookup: (args:any)=>Promise<any>){
  const findUnique=jest.fn(async(sql:TemplateStringsArray,digest:string)=>{const row=await lookup({sql:sql.join("?"),digest});return row?[row]:[];});
  const app=express();
  const parser=express.json({limit:'44mb',strict:true});
  const parsed=jest.fn();
  app.post(path,createVenueSyncBodyGuard({$queryRaw:findUnique} as any),(req,res,next)=>{
    parsed();parser(req,res,next);
  });
  app.use(express.json({limit:'5mb',strict:true}));
  app.post(path,(req,res)=>res.json({size:req.body.envelope.length}));
  app.post(path+'/other',(req,res)=>res.json({size:req.body.envelope.length}));
  app.use((err:any,_req:any,res:any,_next:any)=>res.status(err.status??500).json({message:'Parse error'}));
  return {app,findUnique,parsed};
}

describe('venue sync resource admission before large body parsing',()=>{
  it('rejects invalid header, unsupported content type and unknown grant without reaching the parser',async()=>{
    const {app,findUnique,parsed}=fixture(async()=>null);
    await request(app).post(path).set('Authorization','Bearer invalid').send({envelope:'x'}).expect(401);
    await request(app).post(path).set('Authorization','Venue '+token).type('text').send('x').expect(415);
    expect(findUnique).not.toHaveBeenCalled();
    await request(app).post(path).set('Authorization','Venue '+token).set('Content-Type','application/json').send('{').expect(401);
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(findUnique).toHaveBeenCalledWith(expect.anything(),hash);
    expect(findUnique.mock.calls[0][0].join("?")).toContain('"tokenHash"=? AND "revokedAt" IS NULL AND "expiresAt">clock_timestamp()');
    expect(parsed).not.toHaveBeenCalled();
  });

  it('admits a valid capability with a body larger than the normal limit on the exact sync route',async()=>{
    const {app,findUnique,parsed}=fixture(async ({digest,sql})=>digest===hash && /clock_timestamp\(\)/.test(sql)?{id:'grant'}:null);
    const envelope='x'.repeat(6*1024*1024);
    await request(app).post(path).set('Authorization','Venue '+token).send({envelope}).expect(200,{size:envelope.length});
    expect(parsed).toHaveBeenCalledTimes(1);
    // Replayed signed journal must still be admitted; downstream validates it.
    expect(findUnique.mock.calls[0][0].join('')).not.toContain('acceptedAt');
    await request(app).post(path+'/other').set('Authorization','Venue '+token).send({envelope}).expect(413);
    expect(parsed).toHaveBeenCalledTimes(1);
    expect(findUnique).toHaveBeenCalledTimes(1);
  });

  it('fails closed without leaking a database error or consuming the body parser',async()=>{
    const {app,parsed}=fixture(async()=>{throw new Error('private database credentials');});
    const res=await request(app).post(path).set('Authorization','Venue '+token).send({envelope:'x'}).expect(503);
    expect(JSON.stringify(res.body)).not.toContain('private database');
    expect(parsed).not.toHaveBeenCalled();
  });

  it('limits concurrent admitted requests and releases capacity on completion',async()=>{
    // Hold responses after parsing to exercise concurrent request admission.
    const guarded=express();
    const findUnique=jest.fn(async()=>[{id:'grant'}]);
    let release!:()=>void, reached!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const two=new Promise<void>(resolve=>{reached=resolve;});
    let active=0;
    guarded.post(path,createVenueSyncBodyGuard({$queryRaw:findUnique} as any),express.json({limit:'44mb'}),async (_req,res)=>{
      if(++active===2)reached();
      await gate;res.json({ok:true});
    });
    const send=()=>request(guarded).post(path).set('Authorization','Venue '+token).send({envelope:'x'});
    const one=send().then(res=>res.status), other=send().then(res=>res.status);
    await two;
    try{await send().expect(503).expect('Retry-After','5');}finally{release();}
    expect(await Promise.all([one,other])).toEqual([200,200]);
    await send().expect(200);
  });

  it('does not admit an aborted request after its capability lookup completes',async()=>{
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const findUnique=jest.fn(async()=>{await gate;return [{id:'grant'}];});
    const guard=createVenueSyncBodyGuard({$queryRaw:findUnique} as any);
    const req:any={headers:{authorization:'Venue '+token},is:()=>true,aborted:false};
    const res:any={destroyed:false,writableEnded:false,status:jest.fn(),once:jest.fn(),off:jest.fn()};
    const next=jest.fn();const pending=guard(req,res,next);
    req.aborted=true;release();await pending;
    expect(next).not.toHaveBeenCalled();expect(res.status).not.toHaveBeenCalled();expect(res.once).not.toHaveBeenCalled();
  });

  it('bounds pending database lookups even when malformed package requests use valid-shaped keys',async()=>{
    let release!:()=>void, reached!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const eight=new Promise<void>(resolve=>{reached=resolve;});
    let checks=0;
    const {app,findUnique,parsed}=fixture(async()=>{
      if(++checks===8)reached();
      await gate;return null;
    });
    const send=()=>request(app).post(path).set('Authorization','Venue '+token).send({envelope:'x'});
    const waiting=Array.from({length:8},()=>send().then(res=>res.status));
    await eight;
    try{await send().expect(503).expect('Retry-After','5');}finally{release();}
    expect(await Promise.all(waiting)).toEqual(Array(8).fill(401));
    expect(findUnique).toHaveBeenCalledTimes(8);
    await send().expect(401);
    expect(parsed).not.toHaveBeenCalled();
  });
});
