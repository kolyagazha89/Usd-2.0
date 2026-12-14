// Entry point restricted to the disposable staging CI container.
import { provisionCandidateMedia } from './provision-rustfs.mjs';

if (process.env.USD_SYNTHETIC_CANDIDATE !== 'true') {
  throw new Error('Synthetic candidate RustFS bootstrap refused');
}
try {
  const outcome = await provisionCandidateMedia(process.env);
  if (!outcome.restricted || outcome.bucket !== 'usd-candidate-media') {
    throw new Error('Candidate media provisioning did not verify restricted access');
  }
  console.log('Candidate media: private bucket and scoped identity verified');
} catch (error) {
  const message = error instanceof Error ? error.message : '';
  const safe = /^USD CANDIDATE MEDIA FAILED AT [a-z-]+(?: \[(?:HTTP [1-5]\d\d|NETWORK [A-Z0-9_]+)\])?$/.test(message);
  console.error(safe ? message : 'Candidate media provisioning refused; no credentials printed');
  process.exitCode = 1;
}
