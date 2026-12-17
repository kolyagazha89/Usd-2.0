import {useEffect,useState} from 'react';
import {getPublicSiteSettings} from '../api';
import type {PhotoPlaceholders} from './PremiumUI';

type MemberBranding = {logoUrl?: string | null; placeholders?: PhotoPlaceholders};

/** Reuse the participant's existing settings read for both kinds of artwork. */
export function useMemberBranding(){
 const [branding,setBranding]=useState<MemberBranding|null>(null);
 useEffect(()=>{
  let mounted=true;
  getPublicSiteSettings().then(response=>{
   if(mounted)setBranding(response?.settings?.branding??{});
  }).catch(()=>{if(mounted)setBranding({})});
  return ()=>{mounted=false};
 },[]);
 return branding;
}

export function usePhotoPlaceholders(){
 return useMemberBranding()?.placeholders??{};
}
