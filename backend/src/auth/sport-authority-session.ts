/**
 * Temporary fail-closed boundary during the scoped authority rollout.
 *
 * Only a value read freshly from the User row, never a JWT/body claim,
 * can retain legacy global role authority. SCOPED accounts keep ordinary
 * participant/self-service access, but no global staff privileges until
 * every corresponding handler validates a canonical target grant.
 */
export function sessionAuthority<T>(user:{
  role:'ADMIN'|'PARTICIPANT';
  sportAuthorityMode?:unknown;
  customRoleId?:string|null;
  customRole?:T|null;
}):{
  role:'ADMIN'|'PARTICIPANT';
  sportAuthorityMode:'LEGACY_RU'|'SCOPED';
  customRoleId:string|null;
  customRole:T|null;
}{
  if(user.sportAuthorityMode!=='LEGACY_RU')return {
    role:'PARTICIPANT',sportAuthorityMode:'SCOPED',customRoleId:null,customRole:null,
  };
  return {
    role:user.role,sportAuthorityMode:'LEGACY_RU',
    customRoleId:user.customRoleId??null,customRole:user.customRole??null,
  };
}
