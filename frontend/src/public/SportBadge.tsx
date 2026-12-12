import { Award, Flag, Medal, Trophy } from 'lucide-react';
import './sport-badge.css';

export const sportAwardLabels = {
  STAGE_WINNER: 'Победитель этапа',
  STAGE_PODIUM: 'Призёр этапа',
  CURRENT_RECORD: 'Действующий рекордсмен',
  FORMER_RECORD: 'Бывший рекордсмен',
};
export type SportAwardKind = keyof typeof sportAwardLabels;

export function SportBadge({kind}: {kind: SportAwardKind}) {
  const Icon = {
    STAGE_WINNER: Trophy,
    STAGE_PODIUM: Medal,
    CURRENT_RECORD: Award,
    FORMER_RECORD: Flag,
  }[kind];
  return <span className="sport-badge" data-award-kind={kind}>
    <Icon aria-hidden="true" size={16}/>{sportAwardLabels[kind]}
  </span>;
}
