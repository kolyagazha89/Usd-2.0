import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../../scripts/'+p,import.meta.url),'utf8');

test('candidate browser QA follows SPL QR entry, validates unique participants and explicit save',async()=>{
 const source=await read('candidate-browser-qa.mjs');
 const start=source.indexOf("if(role==='ADMIN'&&route.startsWith('/admin/results')){");
 const end=source.indexOf("if(role==='ADMIN'&&['/admin/registrations'",start);
 assert.ok(start>=0&&end>start);
 const section=source.slice(start,end);
 assert.match(section,/\.spl-pair-editor/);
 assert.match(section,/same participant cannot occupy both lanes/);
 assert.match(section,/lane\.getByRole\('combobox',\{name:'Класс SPL'\}\)\.inputValue\(\),'rc1'/);
 assert.match(section,/lane\.getByRole\('textbox',\{name:'Результат, дБ'\}\)\.fill/);
 assert.match(section,/Сохранить результат/);
 assert.match(section,/К протоколу/);
});

test('operator browser QA checks two SPL values and still covers ordinary three-step entry',async()=>{
 const source=await read('admin-result-cards-browser-qa.mjs');
 const start=source.indexOf("const pair=page.locator('.spl-pair-editor')");
 const end=source.indexOf('await page.goto(url',start);
 assert.ok(start>=0&&end>start);
 const section=source.slice(start,end);
 assert.match(section,/first\.getByRole\('combobox',\{name:'Участник',exact:true\}\)\.selectOption\('paging-reg-1'\)/);
 assert.match(section,/second\.getByRole\('combobox',\{name:'Участник',exact:true\}\)\.selectOption\('paging-reg-2'\)/);
 assert.match(section,/Сохранить оба результата'\}\)\.isDisabled\(\),true/);
 assert.match(section,/Сохранить оба результата'\}\)\.isDisabled\(\),false/);
 assert.match(section,/Другие направления · один участник/);
 const wizard=section.slice(section.indexOf("const wizard=page.locator('.judging-entry-wizard')"));
 const next=wizard.indexOf("await wizard.getByRole('button',{name:'Продолжить'}).click();");
 const klass=wizard.indexOf("await wizard.getByRole('combobox',{name:'Доступный класс'}).selectOption('pending-class-2')");
 const value=wizard.indexOf("await wizard.getByRole('spinbutton',{name:'Значение результата'}).fill");
 assert.ok(next>=0&&klass>next&&value>klass,'select participant, advance, select class, advance, then enter value');
 assert.match(wizard,/Подтвердить и сохранить измерение/);
 assert.match(wizard,/name:'Назад'/);
 assert.match(wizard,/inputValue\(\),'151.1'/);
});
