/** A sibling's completion must not release another durable operation's lock.
 * Parent row actions are disabled synchronously until the last lane settles. */
export type RegionalStaffBusyLane='draft'|'hold'|'calendar'|'inspection'|'partner'|'measurement'|'national-stage-admin';
export function updateRegionalStaffBusyLane(lanes:Set<RegionalStaffBusyLane>,lane:RegionalStaffBusyLane,busy:boolean):boolean{
 if(busy)lanes.add(lane);else lanes.delete(lane);
 return lanes.size>0;
}
