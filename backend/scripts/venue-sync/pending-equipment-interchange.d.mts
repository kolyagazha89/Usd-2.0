export function verifyPendingEquipmentBaseline(
  signed:unknown,centralPublicPem:string,
  options:{stageId:string;baselineSha256:string;now?:number},
):Readonly<{stageId:string;sha256:string;awaitingDocumentation:number;documentedLater:number;registrations:number;baselineFormat:2;returnFormat:3}>;
