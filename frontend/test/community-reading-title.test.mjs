import test from 'node:test';
import assert from 'node:assert/strict';
import {communityTitle} from '../src/public/community-routes.ts';
test('reader edition has its own heading; partner and other routes stay unchanged',()=>{
 assert.equal(communityTitle('news',null,'garage'),'Бортжурналы USD');
 assert.equal(communityTitle('news',null,'wiki'),'База знаний USD');
 assert.equal(communityTitle('news',null,'unknown'),'Новости USD');
 assert.equal(communityTitle('partners','studios','wiki'),'Студии автозвука');
 assert.equal(communityTitle('teams',null,'wiki'),'Команды USD');
 assert.equal(communityTitle('usd-pro','studios','works'),'Работы студий');
});
