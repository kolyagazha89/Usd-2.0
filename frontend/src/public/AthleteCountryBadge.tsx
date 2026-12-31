import {Globe2} from 'lucide-react';
import {athleteCountryFlag,athleteCountryLabel} from './athlete-country-model';
import './athlete-country.css';

/** undefined is a disabled/old server response; null is missing or not public.
 * Never distinguish a withheld declaration from one which does not exist. */
export default function AthleteCountryBadge({value,personal=false}:{value:unknown;personal?:boolean}){
 if(value===undefined)return null;
 const country=athleteCountryLabel(value);
 if(!country)return <div className="ath-country-badge ath-country-unknown"><Globe2 size={15} aria-hidden/><span>{personal?'Страна представительства не указана':'Страна не указана в публичном паспорте'}</span></div>;
 return <div className="ath-country-badge">
  <span className="ath-country-flag" aria-hidden>{athleteCountryFlag(country.code)}</span>
  <span className="ath-country-copy"><span>Представляет</span><strong>{country.name}</strong></span>
 </div>;
}
