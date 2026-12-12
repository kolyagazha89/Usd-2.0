import type {ActiveDisqualification} from './disqualification-policy';
import { SportAwardList, useSportAwards } from '../public/SportAwards';
import ParticipantExternalAchievements from './ParticipantExternalAchievements';
import AthleteCareer from '../public/AthleteCareer';
import SeasonTitles from '../public/SeasonTitles';
import { Progress } from '../public/AthletePassport';
import { memberSportEntries } from './member-sport-model';
import { PremiumNavigation } from '../public/PremiumUI';

export default function MemberSportAchievements({go,registrations,disqualifications}: {go: (path: string) => void; registrations:unknown[]; disqualifications?:ActiveDisqualification[]}) {
  const entries = memberSportEntries(registrations,disqualifications);
  const awards = useSportAwards('/sport-achievements/me');
  return <PremiumNavigation.Provider value={go}>
    <ParticipantExternalAchievements/>
    <section className="participant-section" aria-labelledby="own-sport-awards">
      <h2 id="own-sport-awards">Официальные достижения USD</h2>
      {awards.summary && <p>Победы — {awards.summary.wins} · Подиумы — {awards.summary.podiums} · Рекорды — {awards.summary.records}</p>}
      <SportAwardList awards={awards} own/>
    </section>
    <SeasonTitles path="/sport-achievements/classifications/me"/>
    <AthleteCareer entries={entries}/>
    <Progress entries={entries}/>
  </PremiumNavigation.Provider>;
}
