import {BadRequestException} from '@nestjs/common';
import {projectDelta,normalizeProjectStep} from './project-measurement';

const input={title:'  Новая передняя панель  ',happenedOn:'2026-12-13',note:'  Готово  ',beforeVersionId:'old',
 afterVersionId:'new',before:{value:150.1,unit:'DB',frequency:41,device:'Term-LAB',conditions:'Двери закрыты'},
 after:{value:152.38,unit:'DB',frequency:41,device:'Term-LAB',conditions:'Двери закрыты'}};

test('saves versioned personal readings and presents the comparable delta',()=>{
 const prepared=normalizeProjectStep(input);
 expect(prepared).toEqual({...input,title:'Новая передняя панель',note:'Готово'});
 expect(projectDelta(prepared.before,prepared.after)).toEqual({value:2.28,unit:'DB'});
});

test('allows an unmeasured build step without inventing results',()=>{
 const step=normalizeProjectStep({title:'Переделать крепления',happenedOn:'2026-12-14'});
 expect(step).toMatchObject({before:null,after:null,beforeVersionId:null,afterVersionId:null});
 expect(projectDelta(step.before,step.after)).toBeNull();
});

test.each([
 {...input,happenedOn:'2026-02-31'},
 {...input,beforeVersionId:null},
 {...input,before:{...input.before,value:'150.1'}},
 {...input,after:{...input.after,unit:'RPM'}},
 {...input,after:{...input.after,value:NaN}},
 {...input,after:{...input.after,value:152.12345}},
 {...input,after:{...input.after,device:'   '}},
 {...input,before:{...input.before,frequency:0}},
])(' rejects bad dates, unversioned readings or invalid data',value=>{
 expect(()=>normalizeProjectStep(value)).toThrow(BadRequestException);
});

test.each([
 {...input.after,unit:'MPS'},
 {...input.after,frequency:50},
 {...input.after,frequency:null},
 {...input.after,device:'Other meter'},
 {...input.after,conditions:'Открыта левая дверь'},
])('never subtracts incompatible data',after=>{
 expect(projectDelta(input.before as any,after as any)).toBeNull();
});

test('does not show a comparison without recorded conditions or frequency for dB',()=>{
 const reading={...input.before,conditions:'',frequency:null} as const;
 expect(projectDelta(reading as any,{...reading,value:154} as any)).toBeNull();
});
