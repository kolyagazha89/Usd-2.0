import {csvCell,stockReportFilter} from './market-report-policy';
test('report export protects user-entered spreadsheet text and escapes delimiters and quotes',()=>{
 expect(csvCell('=2+2')).toBe('"\'=2+2"');
 expect(csvCell('  +7')).toBe('"\'  +7"');
 expect(csvCell('Точка; "А"')).toBe('"Точка; ""А"""');
 expect(csvCell(5)).toBe('5');
});
test('report threshold is numeric and optional rather than interpreting zero as no filter',()=>{
 expect(stockReportFilter('0')).toBe(0);
 expect(stockReportFilter(undefined)).toBeNull();
 expect(()=>stockReportFilter('1e3')).toThrow();
 expect(()=>stockReportFilter('-1')).toThrow();
});
