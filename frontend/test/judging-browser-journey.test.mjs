import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../../scripts/'+p,import.meta.url),'utf8');

test('candidate browser QA follows SPL QR entry, visible search, plus transition and explicit save',async()=>{
 const source=await read('candidate-browser-qa.mjs');
 const start=source.indexOf("if(role==='ADMIN'&&route.startsWith('/admin/results')){");
 const end=source.indexOf("if(role==='ADMIN'&&['/admin/registrations'",start);
 assert.ok(start>=0&&end>start);
 const section=source.slice(start,end);
 assert.match(section,/\.spl-pair-editor/);
 assert.match(section,/same participant cannot occupy both lanes/);
 assert.match(section,/lane\.locator\('\.spl-auto-class'\)\.innerText/);
 assert.match(section,/lane\.getByRole\('textbox',\{name:'Результат, дБ'\}\)\.fill/);
 assert.match(section,/no duplicate protocol action/);
 assert.match(section,/Выбор направления/);
 assert.match(section,/query\.fill\('007'\)/);
 assert.match(section,/query\.fill\('Тестовый Иван'\)/);
 assert.match(section,/lane\.locator\('\.spl-search-option'\)\.click/);
 assert.match(section,/Участники не найдены/);
 assert.match(section,/Сохранить результат/);
 assert.match(section,/К протоколу/);
});

test('operator browser QA checks two searchable SPL values and still covers ordinary three-step entry',async()=>{
 const source=await read('admin-result-cards-browser-qa.mjs');
 const start=source.indexOf("const pair=page.locator('.spl-pair-editor')");
 const end=source.indexOf('await page.goto(url',start);
 assert.ok(start>=0&&end>start);
 const section=source.slice(start,end);
 assert.match(section,/first\.getByRole\('searchbox',\{name:'Поиск по номеру или ФИО'\}\)\.fill\('001'\)/);
 assert.match(section,/second\.getByRole\('searchbox',\{name:'Поиск по номеру или ФИО'\}\)\.fill\('2'\)/);
 assert.match(section,/first\.locator\('\.spl-search-option'\)\.click/);
 assert.match(section,/second\.locator\('\.spl-search-option'\)\.click/);
 assert.match(section,/Сохранить оба результата'\}\)\.isDisabled\(\),true/);
 assert.match(section,/Сохранить оба результата'\}\)\.isDisabled\(\),false/);
 assert.match(section,/Оба результата сохранены/);
 assert.match(section,/pair resets without leaving SPL/);
 assert.match(section,/other lane draft survives inspection/);
 assert.match(section,/edited class is refreshed before saving/);
 assert.match(section,/return blocked while class edit is unsaved/);
 assert.match(section,/name:\/\^BFSPL\//);
 assert.match(section,/unique class is not a visible selection/);
 assert.match(section,/Подтвердить и сохранить измерение/);
 assert.match(section,/single entry resets without leaving BFSPL/);
 assert.match(section,/pending-class-0','changed-registration-class','pending-class-2/);
});
