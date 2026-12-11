import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');

test('legacy administration feature layouts are lazy, not in the public entry styles',()=>{
 const publicStyles=['styles.css','ui-consistency.css','premium-ui.css'].map(read).join('\n');
 const staffStyles=read('admin/legacy-feature-styles.css');
 for(const selector of ['.roles-workspace','.media-library-grid','.email-template-layout','.normalization-audit-panel','.event-ops-confirm-config','.event-ops-page .stage-picker']){
  assert.ok(staffStyles.includes(selector),selector+' is missing from staff styles');
  assert.ok(!publicStyles.includes(selector),selector+' leaked back into common styles');
 }
 assert.doesNotMatch(read('main.tsx'),/legacy-feature-styles/);
 const staff=read('StaffPortal.tsx');
 assert.match(staff,/import ["']\.\/admin\/legacy-feature-styles\.css["']/);
 assert.ok(staff.indexOf('legacy-feature-styles.css')<staff.indexOf('admin-shell-layout.css'));
});
