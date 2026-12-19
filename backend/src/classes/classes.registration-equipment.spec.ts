import { jest } from '@jest/globals';
import { ClassesService } from './classes.service';

it('previews the same equipment zone used for admission when only the legacy class code identifies BFSPL',async()=>{
 const row={class:{name:'Gate 1–6',code:'BFSPL-1',direction:{name:'SPL'}}};
 const db={stage:{findFirst:jest.fn().mockResolvedValue({id:'stage'})},stageClass:{findMany:jest.fn().mockResolvedValue([row])}};
 const service=new ClassesService(db as any,{} as any);
 await expect(service.findStageClasses('stage')).resolves.toEqual([{...row,registrationEquipmentZone:'FRONT'}]);
});
