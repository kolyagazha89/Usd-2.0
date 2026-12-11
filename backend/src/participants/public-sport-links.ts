import type {PrismaService} from '../prisma/prisma.service';
import {mayPublish, publicationVersion} from './publication-consent';

type Identity = {id?: string; isPublic?: boolean; publicProfileAvailable?: boolean};
type Registration = {participant?: Identity | null; car?: (Identity & {isActive?: boolean}) | null};

/** A published protocol and an independently published profile have distinct consent. */
export async function publishSportLinks(prisma: PrismaService, registrations: readonly (Registration | null | undefined)[]) {
  const ids = [...new Set(registrations.flatMap(row => row?.participant?.id && row.participant.isPublic === true ? [row.participant.id] : []))];
  if (!ids.length) return;
  const settings = await prisma.siteSettings.findUnique({where: {id: 'default'}, select: {legal: true}});
  const version = publicationVersion(settings?.legal);
  if (!version) return;
  const byId = new Map<string, {profile: boolean; garage: boolean}>();
  for (let start=0; start<ids.length; start+=500) {
    const rows = await prisma.participant.findMany({
      where: {id: {in: ids.slice(start,start+500)}, isPublic: true, mergeAsSource: {is: null}},
      select: {id: true, isPublic: true, publicationConsent: true, publicationConsentAt: true, publicationConsentVersion: true, publicationRestrictions: true},
    });
    for (const row of rows) {
      byId.set(row.id, {profile: mayPublish(row, 'identity', version), garage: mayPublish(row, 'car', version)});
    }
  }
  for (const registration of registrations) {
    const person = registration?.participant;
    if (!person?.id) continue;
    const visibility = byId.get(person.id);
    person.publicProfileAvailable = visibility?.profile === true;
    const car = registration?.car;
    if (car) car.publicProfileAvailable = person.publicProfileAvailable && visibility?.garage === true && car.isPublic === true && car.isActive === true;
  }
}
