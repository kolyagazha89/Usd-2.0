import {attachMarketPhoto,isMarketPhotoTarget,marketPhotoProduct} from './market-photo-policy';
const id='149a95c0-1462-4cba-961b-12b280bd17da',photo='1337b41b-6e9a-4f34-8896-26442b0ed364';
test('each merch image is scoped to an existing product UUID and a unique upload slot',()=>{
 const key='market-product-'+id+'-'+photo;
 expect(marketPhotoProduct(key)).toBe(id);
 expect(isMarketPhotoTarget(key)).toBe(true);
 expect(()=>attachMarketPhoto(id,key)).not.toThrow();
 expect(()=>attachMarketPhoto(photo,key)).toThrow();
 expect(marketPhotoProduct(key+'/../public')).toBeNull();
 expect(marketPhotoProduct('market-product-invalid')).toBeNull();
});
