import {ValidationPipe} from '@nestjs/common';
import {MarketReceiptDocumentDto} from './market-receiving.dto';
import {documentInput} from './market-receipt-document';

const body = {
  requestKey: 'd897419b-7d77-4aeb-a163-0478a7723670',
  supplierId: 'supplier', warehouseId: 'warehouse', batchCode: ' t-1 ', receivedOn: '2025-01-01',
  lines: [{skuId: 'shirt-blue-l', quantity: 3, unitCostMinor: 12505}],
};
const parse = (input: unknown) =>
  new ValidationPipe({whitelist: true, forbidNonWhitelisted: true, transform: true})
    .transform(input, {type: 'body', metatype: MarketReceiptDocumentDto});

it('validates every nested line through the HTTP validation pipe and normalizes the received document', async () => {
  const clean = await parse(body) as MarketReceiptDocumentDto;
  expect(documentInput(clean)).toEqual({identity: {warehouseId:'warehouse',supplierId:'supplier',
    batchCode:'T-1',receivedOn:'2025-01-01'},lines:[{...body.lines[0],position:0}]});
  for (const lines of [
    [{...body.lines[0],unitCostMinor:1.75}], [{...body.lines[0],quantity:'2'}],
    [{...body.lines[0],stockAfter:100}], [null], [], Array(31).fill(body.lines[0]),
  ]) await expect(parse({...body,lines})).rejects.toThrow();
  expect(() => documentInput({...clean,lines:[...clean.lines,...clean.lines]})).toThrow();
});
