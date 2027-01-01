import test from 'node:test';
import assert from 'node:assert/strict';
import {externalAchievementCalendar} from '../src/achievements/external-achievement-model.ts';

test('calendar tracks actual UTC instant on both sides of New Year',()=>{
  assert.deepEqual(externalAchievementCalendar(new Date('2027-01-01T04:59:59+05:00')),{year:2026,maxDate:'2026-12-31'});
  assert.deepEqual(externalAchievementCalendar(new Date('2026-12-31T16:00:00-08:00')),{year:2027,maxDate:'2027-01-01'});
  assert.deepEqual(externalAchievementCalendar(new Date('2027-01-01T00:00:00Z')),{year:2027,maxDate:'2027-01-01'});
});
