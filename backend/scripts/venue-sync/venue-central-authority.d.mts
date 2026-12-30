export function postgresAuthorizedVenueAdapter(client:unknown,grant:{
 id:string;stageId:string;tokenHash:string;baselineSha256:string;venueFingerprint:string
},identityMode?:'shared'|'exclusive'):unknown;
