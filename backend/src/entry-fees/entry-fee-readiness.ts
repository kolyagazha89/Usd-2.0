/** Central fees are opt-in only; signed venue/LAN v1 carries no money. Scope
 * authorization (currently RU-only) and fresh DB readiness are caller checks. */
export function entryFeeCentralReady(env:Readonly<Record<string,string|undefined>>=process.env):boolean {
  return env.USD_ENTRY_FEES_ENABLED === '1' && env.USD_VENUE_LAN_MODE !== 'true';
}
