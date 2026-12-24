import test from 'node:test';
import assert from 'node:assert/strict';
import {routeCssFiles} from './built-route-css.mjs';
const manifest={
 'index.html':{css:['assets/index.css'],dynamicImports:['src/StaffPortal.tsx']},
 'shared':{css:['assets/premium-member.css']},
 'src/StaffPortal.tsx':{imports:['shared'],css:['assets/staff.css'],dynamicImports:['src/admin/AdminRoutes.tsx']},
 'src/admin/AdminRoutes.tsx':{imports:['shared'],css:['assets/admin.css']},
};
test('guest loads only startup CSS, while staff also loads the separate shared member chunk',()=>{
 assert.deepEqual(routeCssFiles(manifest,['index.html']),['assets/index.css']);
 assert.deepEqual(routeCssFiles(manifest,['index.html','src/StaffPortal.tsx']),['assets/index.css','assets/premium-member.css','assets/staff.css']);
});
test('admin route includes its own styles without duplicating member dependencies',()=>{
 assert.deepEqual(routeCssFiles(manifest,['index.html','src/StaffPortal.tsx','src/admin/AdminRoutes.tsx']),['assets/index.css','assets/premium-member.css','assets/staff.css','assets/admin.css']);
 assert.throws(()=>routeCssFiles(manifest,['missing']),/Cannot resolve built route/);
});

test('virtual facades resolve to the uniquely named emitted route and still load shared dependencies',()=>{
 const virtual={'index.html':manifest['index.html'],shared:manifest.shared,'_StaffPortal-random.js':{file:'assets/StaffPortal-random.js',imports:['shared'],css:['assets/staff.css']}};
 assert.deepEqual(routeCssFiles(virtual,['index.html','src/StaffPortal.tsx']),['assets/index.css','assets/premium-member.css','assets/staff.css']);
 assert.throws(()=>routeCssFiles(virtual,['src/Unknown.tsx']),/Cannot resolve built route/);
});
