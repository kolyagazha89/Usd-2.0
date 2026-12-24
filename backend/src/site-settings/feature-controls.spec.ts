import {featureEnabled, patchFeatureControls} from './feature-controls';

test('admin can switch a public feature both ways without changing host config', () => {
 const env={USD_GARAGE_JOURNAL_ENABLED:'true'};
 expect(featureEnabled('communityFollows',{},env)).toBe(true);
 expect(featureEnabled('communityFollows',{communityFollows:false},env)).toBe(false);
 expect(featureEnabled('communityFollows',{communityFollows:true},{})).toBe(true);
});
test('LAN stays protected and Market defaults off', () => {
 expect(featureEnabled('marketPilot',{},{})).toBe(false);
 expect(featureEnabled('marketPilot',{marketPilot:true},{USD_VENUE_LAN_MODE:'true'})).toBe(false);
});
test('a change affects only known flags and rejects non-booleans', () => {
 expect(patchFeatureControls({audioTools:true},{communityFollows:false})).toEqual({audioTools:true,communityFollows:false});
 expect(()=>patchFeatureControls({}, {audioTools:'true'})).toThrow();
 expect(()=>patchFeatureControls({}, {marketSandbox:true})).toThrow();
});
