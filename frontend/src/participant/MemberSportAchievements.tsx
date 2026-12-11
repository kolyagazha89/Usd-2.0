import { SportAwardList, useSportAwards } from '../public/SportAwards';
import ParticipantExternalAchievements from './ParticipantExternalAchievements';
import { PremiumNavigation } from '../public/PremiumUI';

export default function MemberSportAchievements({go}: {go: (path: string) => void}) {
  const awards = useSportAwards('/sport-achievements/me');
  return <PremiumNavigation.Provider value={go}>
    <section className="participant-section" aria-labelledby="own-sport-awards">
      <h2 id="own-sport-awards">Официальные достижения USD</h2>
      {awards.summary && <p>Победы — {awards.summary.wins} · Подиумы — {awards.summary.podiums} · Рекорды — {awards.summary.records}</p>}
      <SportAwardList awards={awards} own/>
    </section>
    <ParticipantExternalAchievements/>
  </PremiumNavigation.Provider>;
}
