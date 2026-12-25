import { isBassRaceClass } from './bassrace-class';

describe('BassRace class identity', () => {
  it.each([
    'BassRace', 'Bass Race', 'Bass-Race 129.9', 'SPL BassRace 129.9',
    'SPL Bass_Race129.9', 'USD_BASS-RACE_129', 'BASSRACE1599',
    'Басс-рейс 129.9', 'Бас рейс', 'SPL Бас_рейс139.9',
  ])('recognizes the explicit discipline label: %s', label => {
    expect(isBassRaceClass({name:label})).toBe(true);
    expect(isBassRaceClass({code:label})).toBe(true);
    expect(isBassRaceClass({direction:{name:label}})).toBe(true);
  });

  it.each([
    'SPL Bass Racer', 'SPL Басс-рейсер', 'Бас-рейсер', 'BASSRACER',
    'USD_BASS-RACER_129', 'USD_NOTBASSRACE_129', 'NotBassRace',
    '129.9', 'SPL_CUSTOM', 'SPL Bass racing', 'BassRaceElite',
  ])('does not classify a custom SPL class by a word fragment: %s', label => {
    expect(isBassRaceClass({name:label})).toBe(false);
    expect(isBassRaceClass({code:label})).toBe(false);
    expect(isBassRaceClass({direction:{name:label}})).toBe(false);
  });

  it('does not concatenate fields or guess the discipline from numeric ranges', () => {
    expect(isBassRaceClass({name:'Race',code:'1299',direction:{name:'Bass'}})).toBe(false);
    expect(isBassRaceClass({name:'129.9',code:'USD_BASS-RACE_129',direction:{name:'SPL'}})).toBe(true);
    expect(isBassRaceClass({name:'129.9',code:'SPL_CUSTOM',direction:{name:'Bass Race'}})).toBe(true);
  });
});
