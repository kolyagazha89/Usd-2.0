import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {HeroEmblem} from '../../src/public/HeroEmblem';
import '../../src/styles.css';
import '../../src/public/premium-base.css';
import '../../src/public/dark-velocity.css';
function Fixture(){const [active,setActive]=useState(false);return <><button onClick={()=>setActive(true)}>Reveal home</button><section className="usd usd-live u-cinema-hero" style={{position:'relative',height:600,visibility:active?'visible':'hidden'}}><div className="u-cinema-stage"><HeroEmblem active={active}/></div></section></>}
createRoot(document.getElementById('root')!).render(<Fixture/>);
