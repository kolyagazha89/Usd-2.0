export function isVenueLan():boolean{return (window as Window&{__USD_VENUE_MODE__?:unknown}).__USD_VENUE_MODE__===true}
