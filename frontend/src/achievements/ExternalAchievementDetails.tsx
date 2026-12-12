import type { ExternalAchievement } from './external-achievement-model';

export default function ExternalAchievementDetails({award}: {award: ExternalAchievement}) {
  return <>
    <h3>{award.event}</h3>
    <p>{award.format} · {award.eventDate
      ? new Intl.DateTimeFormat('ru-RU', {timeZone: 'UTC', dateStyle: 'medium'}).format(new Date(award.eventDate))
      : award.year}</p>
    <p>{award.direction} · {award.className}</p>
    <p><strong>{award.result}</strong>{award.place && ' · ' + award.place + '-е место'}{award.title && ' · ' + award.title}</p>
  </>;
}
