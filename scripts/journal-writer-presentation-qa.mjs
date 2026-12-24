import assert from 'node:assert/strict';

/** Run against the same isolated, synthetic owner fixture as the journal writer acceptance suite. */
export async function verifyJournalWriterPresentation(createFixture,browser,width,origin,write){
 const {page,context}=await createFixture(browser,width);
 try{
  await page.goto(origin+write);
  const title=page.getByLabel('Заголовок статьи'),p=i=>page.getByLabel('Абзац '+i,{exact:true});
  await title.waitFor();
  const geometry=()=>page.evaluate(()=>{
   const position=el=>Math.round(el.getBoundingClientRect().top+scrollY);
   return [position(document.querySelector('.journal-writer-header')),position(document.querySelector('[aria-label="Заголовок статьи"]')),
    ...Array.from(document.querySelectorAll('.garage-editor-row-text'),position)];
  });
  const clean=await geometry();
  const command=page.locator('.journal-fragment-menu > button');
  assert.equal(await command.isDisabled(),true,'no fragment action before choosing a block');
  await title.fill('Весенний замер');await page.getByText('Копия черновика в этой вкладке',{exact:true}).waitFor();
  assert.deepEqual(await geometry(),clean,'first keystroke must not move header, title or manuscript');
  await p(1).fill('Питание');await p(1).press('End');await p(1).press('Enter');await p(2).fill('Проводка');
  const filled=await geometry();await title.focus();assert.equal(await command.isDisabled(),true,'headline must not retain an old destructive target');await p(1).focus();assert.deepEqual(await geometry(),filled,'focusing a different fragment does not move lines');
  const more=page.getByRole('button',{name:'Действия с фрагментом',exact:true});
  await more.click();const down=page.getByRole('button',{name:'Переместить блок 1 ниже',exact:true});
  await down.waitFor();assert.deepEqual(await geometry(),filled,'opening the popover does not move the manuscript');
  const fits=await page.locator('.journal-fragment-sheet').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&document.documentElement.scrollWidth<=innerWidth+1});
  assert.equal(fits,true,'menu fits small viewport');await down.click();
  assert.equal(await p(1).inputValue(),'Проводка');assert.equal(await p(2).inputValue(),'Питание');
  await more.click();await page.getByRole('button',{name:'Удалить блок 2',exact:true}).click();
  await page.getByText('Абзац: Питание',{exact:true}).waitFor();await page.getByRole('button',{name:'Оставить',exact:true}).click();assert.equal(await p(2).inputValue(),'Питание');
  await more.click();await more.press('Escape');assert.equal(await more.getAttribute('aria-expanded'),'false');
  await more.click();await title.click({position:{x:4,y:8}});assert.equal(await command.getAttribute('aria-expanded'),'false');assert.equal(await command.isDisabled(),true);
  const settings=page.getByText('О черновике и редакторе',{exact:true}),keep=page.getByRole('checkbox',{name:'Хранить копию 7 дней на этом устройстве'});
  await settings.click();await keep.check();await page.getByText('Копия черновика на этом устройстве',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Предпросмотр',exact:true}).click();assert.equal(await settings.isVisible(),false);
  await page.getByRole('button',{name:'К редактированию',exact:true}).click();assert.equal(await keep.isChecked(),true);
  // A restored existing manuscript is long, but no last/off-screen fragment is implicitly selected.
  await page.goto(origin+write+'&entryId=second-page-story');await title.waitFor();
  assert.equal(await command.isDisabled(),true,'opening an existing story must not target its last paragraph');
 }finally{await context.close()}
}
