import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');

test('athlete begins with competition and result before submitting the proof',()=>{
 const form=read('participant/ParticipantExternalAchievements.tsx');
 assert.match(form,/SportFormSteps/);
 assert.match(form,/step<2/);
 assert.match(form,/hasProof/);
 assert.match(form,/setSubmitted/);
 assert.match(form,/responseBody\?\.existing/);
});

test('the admin opens applications by default and verifies a named podium before publishing',()=>{
 const form=read('admin/ExternalAchievementsPage.tsx');
 assert.match(form,/usePublicQuery\('view','applications'\)/);
 assert.match(form,/openReview===row.id/);
 assert.match(form,/Отправить решение/);
 const titles=read('admin/SeasonClassificationPanel.tsx');
 assert.match(titles,/AthletePicker/);
 assert.match(titles,/'Сохранить черновик и проверить'/);
 assert.match(titles,/Продолжить черновик/);
});

test('recent dashboard results use the same disqualification exclusion as the sport profile',()=>{
 assert.match(read('participant/MemberDashboard.tsx'),/memberSportEntries\(registrations,disqualifications\)/);
});
