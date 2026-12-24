/** CLI wrapper. Shared read-only preflight with the isolated operator desk. */
import {pathToFileURL} from 'node:url';
import {inspectProviderOnboarding} from '../src/market/provider-sandbox/provider-onboarding';
export {inspectProviderOnboarding};
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const result=inspectProviderOnboarding(process.env);console.log(JSON.stringify(result,null,2));if(!result.eligibleForExternalRehearsal)process.exitCode=1;
}
