// Run from the repository root with frontend's TypeScript compiler. This check is
// deliberately outside frontend/: its Docker build context contains no backend.
import type {CommercialOperatorOrderRow as ClientRow,CommercialOperatorOrderDetail as ClientDetail} from '../frontend/src/market/market-commercial-operator-wire.ts';
import type {CommercialOperatorOrderRow as ServerRow,CommercialOperatorOrderDetail as ServerDetail} from '../backend/src/market/market-commercial-operator-model.ts';
type Assert<T extends true>=T;
type SameKeys<A,B> = [Exclude<keyof A,keyof B>,Exclude<keyof B,keyof A>] extends [never,never] ? true : false;
export type CommercialOrderWireContract=[Assert<ServerRow extends ClientRow?true:false>,Assert<ServerDetail extends ClientDetail?true:false>,Assert<SameKeys<ServerRow,ClientRow>>,Assert<SameKeys<ServerDetail,ClientDetail>>];
