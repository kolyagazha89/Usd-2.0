import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogFilters,catalogParams,availableCatalogVariants,cartSkuAvailable} from '../src/market/market-model.ts';

test('point-filter deep links survive paging while arbitrary or invalid parameters are discarded',()=>{
 const filters=catalogFilters('/market?point=club-1&inStock=1&q=XL&page=3&category=CLOTHING&ignored=yes');
 assert.deepEqual(filters,{q:'XL',category:'CLOTHING',point:'club-1',inStock:false,page:3});
 assert.deepEqual(catalogParams(filters),{q:'XL',category:'CLOTHING',point:'club-1',inStock:null,page:'3'});
 assert.deepEqual(catalogFilters('/market?point=../x&inStock=no&category=INVALID&page=100'),{q:'',category:'',point:'',inStock:false,page:0});
 assert.deepEqual(catalogParams(catalogFilters('/market?inStock=1')),{q:null,category:null,point:null,inStock:'1',page:null});
});

test('matching SKU preference follows the selected point and never treats another point as in-stock',()=>{
 const skus=[
  {id:'m',code:'TEE-M',variant:'Чёрный M',priceMinor:9000,points:[{id:'club',available:0},{id:'office',available:4}]},
  {id:'xl',code:'TEE-XL',variant:'Чёрный XL',priceMinor:13000,points:[{id:'club',available:2}]},
 ];
 assert.deepEqual(availableCatalogVariants(skus,{point:'club',inStock:false}),[skus[1]]);
 assert.deepEqual(availableCatalogVariants(skus,{point:'office',inStock:false}),[skus[0]]);
 assert.deepEqual(availableCatalogVariants(skus,{point:'stage',inStock:false}),[]);
 assert.deepEqual(availableCatalogVariants(skus,{point:'',inStock:true}),skus);
 assert.deepEqual(availableCatalogVariants(skus,{point:'',inStock:false}),skus);
});

test('detail availability keeps the chosen pickup point and rejects absent stock without summing across warehouses',()=>{
 const sku={id:'m',code:'TEE-M',variant:'Чёрный M',priceMinor:9000,points:[{id:'club',available:1},{id:'office',available:10}]};
 assert.equal(cartSkuAvailable(sku,'club'),1);
 assert.equal(cartSkuAvailable(sku,'office'),10);
 assert.equal(cartSkuAvailable(sku,'other'),0);
 assert.equal(cartSkuAvailable(sku),10);
});
