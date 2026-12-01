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
 assert.match(section,/lane\.getByRole\('combobox',\{name:'Класс SPL'\}\)\.inputValue\(\),'rc1'/);
 assert.match(section,/lane\.getByRole\('textbox',\{name:'Результат, дБ'\}\)\.fill/);
 assert.match(section,/no duplicate protocol action/);
 assert.match(section,/Перейти к вводу SPL/);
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
 assert.match(section,/Внести результат/);
 const wizard=section.slice(section.indexOf("const wizard=page.locator('.judging-entry-wizard')"));
 const next=wizard.indexOf("await wizard.getByRole('button',{name:'Продолжить'}).click();");
 const klass=wizard.indexOf("await wizard.getByRole('combobox',{name:'Доступный класс'}).selectOption('pending-class-2')");
 const value=wizard.indexOf("await wizard.getByRole('spinbutton',{name:'Значение результата'}).fill");
 assert.ok(next>=0&&klass>next&&value>klass,'select participant, advance, select class, advance, then enter value');
 assert.match(wizard,/Подтвердить и сохранить измерение/);
 assert.match(wizard,/name:'Назад'/);
 assert.match(wizard,/inputValue\(\),'151.1'/);
});
