// Match the public model ID grammar, not API resources such as /equipment/brands.
export function isPublicEquipmentEntry(pathname:string):boolean{
 if(pathname==='/equipment'||pathname==='/equipment/')return true;
 const id=/^\/equipment\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})\/?$/.exec(pathname)?.[1];
 return Boolean(id&&!/^(admin|brands)$/i.test(id));
}
