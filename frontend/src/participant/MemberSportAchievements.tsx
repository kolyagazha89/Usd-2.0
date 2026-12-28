import type {ActiveDisqualification} from './disqualification-policy';
import { SportAwardList, useSportAwards } from '../public/SportAwards';
import ParticipantExternalAchievements from './ParticipantExternalAchievements';
import AthleteCareer from '../public/AthleteCareer';
import SeasonTitles from '../public/SeasonTitles';
import MemberSportProgress from './MemberSportProgress';
import { memberSportEntries } from './member-sport-model';
import { PremiumNavigation } from '../public/PremiumUI';
import './member-achievements.css';

export default function MemberSportAchievements({go,registrations,disqualifications}: {go: (path: string) => void; registrations:unknown[]; disqualifications?:ActiveDisqualification[]}) {
  const entries = memberSportEntries(registrations,disqualifications);
  const awards = useSportAwards('/sport-achievements/me');
  return <PremiumNavigation.Provider value={go}><div className="ath-shell member-sport-achievements">
    <ParticipantExternalAchievements/>
    <section className="participant-section" aria-labelledby="own-sport-awards">
      <h2 id="own-sport-awards">Официальные достижения USD</h2>
      {awards.summary && <dl className="member-achievement-summary"><div><dt>Победы</dt><dd>{awards.summary.wins}</dd></div><div><dt>Подиумы</dt><dd>{awards.summary.podiums}</dd></div><div><dt>Рекорды</dt><dd>{awards.summary.records}</dd></div></dl>}
      <SportAwardList awards={awards} own/>
    </section>
    <SeasonTitles path="/sport-achievements/classifications/me"/>
    <AthleteCareer entries={entries} member/>
    <MemberSportProgress entries={entries}/>
  </div></PremiumNavigation.Provider>;
}
