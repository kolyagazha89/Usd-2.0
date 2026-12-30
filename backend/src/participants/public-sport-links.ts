import type {PrismaService} from '../prisma/prisma.service';
import {mayPublish, publicationVersion, type PublicationConsentKey} from './publication-consent';

type Identity = {id?: string; isPublic?: boolean; publicProfileAvailable?: boolean;
  city?: string | null; team?: string | null; photoUrl?: string | null};
type Car = Identity & {isActive?: boolean; brand?: string; model?: string; color?: string | null};
type Registration = {participant?: Identity | null; car?: Car | null};

/** Official protocol names and values are independent of revocable profile metadata. */
export async function publishSportLinks(prisma: PrismaService, registrations: readonly (Registration | null | undefined)[]) {
  const ids = [...new Set(registrations.flatMap(row => row?.participant?.id && row.participant.isPublic === true ? [row.participant.id] : []))];
  const byId = new Map<string, Set<PublicationConsentKey>>();
  const ownerByCar = new Map<string, string>();
  if (ids.length) {
    const settings = await prisma.siteSettings.findUnique({where:{id:'default'},select:{legal:true}});
    const version = publicationVersion(settings?.legal);
    if (version) {
      for (let start=0; start<ids.length; start+=500) {
        const rows = await prisma.participant.findMany({
          where:{id:{in:ids.slice(start,start+500)},isPublic:true,mergeAsSource:{is:null}},
          select:{id:true,isPublic:true,publicationConsent:true,publicationConsentAt:true,publicationConsentVersion:true,publicationRestrictions:true},
        });
        for (const row of rows) {
          const keys: PublicationConsentKey[] = ['identity','city','team','profilePhoto','car','carPhoto'];
          byId.set(row.id,new Set(keys.filter(key=>mayPublish(row,key,version))));
        }
      }
      const carIds = [...new Set(registrations.flatMap(row => {
        const p = row?.participant, c = row?.car;
        const allowed = p?.id && p.isPublic === true ? byId.get(p.id) : undefined;
        return c?.id && c.isPublic === true && c.isActive === true && allowed?.has('identity') && allowed.has('car') ? [c.id] : [];
      }))];
      for (let start=0; start<carIds.length; start+=500) {
        const cars = await prisma.car.findMany({
          where:{id:{in:carIds.slice(start,start+500)},isPublic:true,isActive:true},
          select:{id:true,participantId:true},
        });
        for (const car of cars) ownerByCar.set(car.id,car.participantId);
      }
    }
  }
  for (const registration of registrations) {
    const person = registration?.participant;
    const allowed = person?.id && person.isPublic === true ? byId.get(person.id) : undefined;
    const identity = allowed?.has('identity') === true;
    if (person) {
      person.publicProfileAvailable = identity;
      if (!identity || !allowed?.has('city')) person.city = null;
      if (!identity || !allowed?.has('team')) person.team = null;
      if (!identity || !allowed?.has('profilePhoto')) person.photoUrl = null;
    }
    const car = registration?.car;
    if (car) {
      const visible = Boolean(identity && allowed?.has('car') && person?.id && car.id &&
        car.isPublic === true && car.isActive === true && ownerByCar.get(car.id) === person.id);
      car.publicProfileAvailable = visible;
      if (!visible) {
        car.brand = 'Автомобиль скрыт';
        car.model = '';
        car.color = null;
      }
      if (!visible || !allowed?.has('carPhoto')) car.photoUrl = null;
    }
  }
}
