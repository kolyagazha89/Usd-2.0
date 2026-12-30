import type {Prisma} from '../generated/prisma/client';

// Read projections for proving exact FK coherence without exposing any owner,
// credential, measurement metadata or equipment snapshot. Scope predicates alone
// cannot compare the IDs of related rows in Prisma; verify the selected proof.
export const sportStageProofSelect={id:true,seasonId:true,season:{select:{id:true,seriesCode:true}}} as const satisfies Prisma.StageSelect;
export const sportClassProofSelect={id:true,registrationId:true,classId:true,class:{select:{id:true}},numberId:true,number:{select:{id:true,registrationId:true,stageId:true}}} as const satisfies Prisma.RegistrationClassSelect;
export const sportResultProofSelect={id:true,registrationId:true,registrationClassId:true,registrationClass:{select:sportClassProofSelect}} as const satisfies Prisma.ResultSelect;

type RegistrationProof={id:string;stageId:string;stage:{id:string;seasonId:string;season:{id:string;seriesCode:string|null}}};
type ClassProof={id:string;registrationId:string;classId:string;class:{id:string};numberId:string;number:{id:string;registrationId:string;stageId:string}};
type ResultProof={id:string;registrationId:string;registrationClassId:string;registrationClass:ClassProof};
const id=(value:unknown):value is string=>typeof value==='string'&&value.length>0;

/** Host country is independent. A loaded explicit NULL is legacy RU; an
 * omitted/unknown series or contradictory stage/season FK fails closed. */
export function isRussianRegistrationProof(row:RegistrationProof):boolean {
  return !!row&&id(row.id)&&id(row.stageId)&&row.stage?.id===row.stageId&&id(row.stage.seasonId)&&
    row.stage.season?.id===row.stage.seasonId&&(row.stage.season.seriesCode==='RU'||row.stage.season.seriesCode===null);
}
export function isCanonicalSportClass(registration:RegistrationProof,row:ClassProof):boolean {
  return isRussianRegistrationProof(registration)&&!!row&&id(row.id)&&row.registrationId===registration.id&&
    id(row.classId)&&row.class?.id===row.classId&&id(row.numberId)&&row.number?.id===row.numberId&&
    row.number.registrationId===registration.id&&row.number.stageId===registration.stageId;
}
export function isCanonicalSportResult(registration:RegistrationProof,row:ResultProof):boolean {
  return !!row&&id(row.id)&&row.registrationId===registration.id&&id(row.registrationClassId)&&
    row.registrationClass?.id===row.registrationClassId&&isCanonicalSportClass(registration,row.registrationClass);
}
