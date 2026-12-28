// Actual MarketPage route fixture, no production route/mount or test data in application source.
import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import MarketPage from '../../src/market/MarketPage';
import '../../src/styles.css';import '../../src/ui-consistency.css';import '../../src/premium-ui.css';import '../../src/public/premium-base.css';import '../../src/public/premium-public.css';import '../../src/approved-public-refresh.css';import '../../src/native-select.css';import '../../src/dark-velocity-sitewide.css';import '../../src/sitewide-finish.css';import '../../src/sitewide-premium-2026.css';import '../../src/public/public-race-layout.css';
const current=()=>location.pathname+location.search;
function Fixture(){const [path,setPath]=useState(current);useEffect(()=>{const back=()=>setPath(current());window.addEventListener('popstate',back);return()=>window.removeEventListener('popstate',back);},[]);
 return <MarketPage path={path} account={{id:'fixture-buyer',email:'buyer@example.invalid',role:'PARTICIPANT',emailVerifiedAt:new Date().toISOString()}} go={next=>{history.pushState({},'',next);setPath(next);window.scrollTo(0,0);}}/>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
