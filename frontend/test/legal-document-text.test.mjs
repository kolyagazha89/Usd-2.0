import test from 'node:test';
import assert from 'node:assert/strict';
import {legalDocumentParagraphs} from '../src/public/legal-document-text.ts';

test('approved legal text keeps its wording and exposes numbered sections', () => {
  const paragraphs=legalDocumentParagraphs('Редакция 2.0\n\n1. Общие положения\nУсловия действуют.\n\n2. Согласие\n\nТекст согласия.');
  assert.deepEqual(paragraphs.map(p=>p.heading),[false,true,false,true,false]);
  assert.deepEqual(paragraphs.map(p=>p.text),['Редакция 2.0','1. Общие положения','Условия действуют.','2. Согласие','Текст согласия.']);
});
