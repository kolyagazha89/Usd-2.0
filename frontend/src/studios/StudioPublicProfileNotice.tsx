import {UserRound} from 'lucide-react';
import {Link} from '../public/PremiumUI';
export default function StudioPublicProfileNotice({application=false}:{application?:boolean}){
 return <aside className="usd-studio-public-profile-notice" role="status"><UserRound size={22} aria-hidden/><div>
  <strong>Нужен открытый профиль участника</strong>
  <p>{application?'Чтобы подать заявку, откройте публичный профиль и разрешите публикацию имени.':'Студия и её работы скрыты от посетителей, пока публичный профиль закрыт. Все материалы сохранены. Для редактирования откройте профиль и разрешите публикацию имени.'}</p>
  <div className="u-actions"><Link className="u-btn u-quiet" to="/participant?tab=profile&section=personal">Настройки профиля</Link><Link className="u-text-link" to="/participant?tab=profile&section=consents">Согласия</Link></div>
 </div></aside>;
}
