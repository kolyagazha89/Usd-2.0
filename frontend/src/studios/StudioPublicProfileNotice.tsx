import {UserRound} from 'lucide-react';
import {Link} from '../public/PremiumUI';
export default function StudioPublicProfileNotice({application=false}:{application?:boolean}){
 return <aside className="usd-studio-public-profile-notice" role="status"><UserRound size={22} aria-hidden/><div>
  <strong>Нужен открытый профиль участника</strong>
  <p>{application?'Чтобы подать заявку, откройте публичный профиль в разделе «Согласия».':'Студия и её работы скрыты от посетителей, пока публичный профиль закрыт. Все материалы сохранены. Для редактирования откройте профиль в разделе «Согласия».'}</p>
  <div className="u-actions"><Link className="u-btn u-quiet" to="/participant?tab=profile&section=consents">Открыть согласия</Link></div>
 </div></aside>;
}
