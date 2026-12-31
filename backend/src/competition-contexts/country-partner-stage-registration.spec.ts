import {readCountryStageRegistrationInput} from './country-partner-stage-registration';
import {randomUUID} from 'node:crypto';
describe('strict country stage registration setup command',()=>{
 const input={operationId:randomUUID(),expectedRevision:'2090-01-01T00:00:00.000Z',action:'OPEN',classes:[{classId:'A',participantLimit:40}],registrationStartsAt:'2090-01-02T00:00:00.000Z',registrationEndsAt:'2090-01-03T00:00:00.000Z'};
 it('accepts explicit UTC windows and class limits',()=>expect(readCountryStageRegistrationInput(input)).toEqual(input));
 it.each([{classes:[{classId:'A',participantLimit:0}]},{classes:[{classId:'A',participantLimit:4},{classId:'A',participantLimit:null}]},{registrationEndsAt:input.registrationStartsAt},{registrationStartsAt:'2090-01-02T00:00:00+05:00'},{countryCode:'KZ'},{rulesSnapshot:{}}])('rejects invalid or caller-controlled policy %p',patch=>expect(()=>readCountryStageRegistrationInput({...input,...patch})).toThrow());
 it('close has no mutable policy fields',()=>{expect(readCountryStageRegistrationInput({operationId:input.operationId,expectedRevision:input.expectedRevision,action:'CLOSE'})).toMatchObject({action:'CLOSE'});expect(()=>readCountryStageRegistrationInput({...input,action:'CLOSE'})).toThrow();});
});
