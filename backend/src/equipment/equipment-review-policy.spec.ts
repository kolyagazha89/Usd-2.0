import {normalizeEquipmentReview,publicEquipmentReview} from './equipment-review-policy';

test('equipment reviews require opted-in plain text, an integer rating and a minimum description',()=>{
 expect(normalizeEquipmentReview({rating:4,body:'  Установил в передние двери.  ',consent:true})).toEqual({rating:4,body:'Установил в передние двери.'});
 expect(()=>normalizeEquipmentReview({rating:6,body:'Достаточно длинный текст об установке.',consent:true})).toThrow();
 expect(()=>normalizeEquipmentReview({rating:3,body:'Коротко',consent:true})).toThrow();
 expect(()=>normalizeEquipmentReview({rating:3,body:'Достаточно длинный текст об установке.',consent:false})).toThrow();
});
test('public review projection does not expose a user id or internal moderation reason',()=>{
 const row={id:'review',rating:5,body:'Текст отзыва',publishedAt:new Date(),userId:'private',reason:'internal'};
 expect(publicEquipmentReview(row)).toEqual({id:'review',rating:5,body:'Текст отзыва',publishedAt:row.publishedAt});
});
