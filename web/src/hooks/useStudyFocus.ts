import {useEffect} from 'react';

// A query parameter also works in the local HTML build's HashRouter.
export function useStudyFocus(id:string) {
  useEffect(()=>{
    // Standalone charts also render without a router in the server-side study checks.
    const {search,hash}=window.location;
    const params=hash.startsWith('#/') ? hash.split('?')[1] : search;
    if(new URLSearchParams(params).get('focus')!==id) return;
    const frame=requestAnimationFrame(()=>{
      const section=document.getElementById(id);
      section?.focus({preventScroll:true});
      section?.scrollIntoView({block:'start'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[id]);
}
