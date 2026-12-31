import {useEffect,useRef} from 'react'

// Each open dialog level owns one history entry, so the phone's Back button closes it
// instead of leaving the site. onBack returns false when the dialog has to stay open.
export function useBackLevels(level:number,onBack:(to:number)=>boolean){
 const now=useRef({level,onBack}),moving=useRef(false)
 now.current={level,onBack}
 const at=()=>Number(history.state?.dialog)||0
 function sync(){
  if(moving.current)return
  const want=now.current.level
  for(let i=at()+1;i<=want;i++)history.pushState({...history.state,dialog:i},'')
  if(at()>want){moving.current=true;history.go(want-at())}
 }
 useEffect(sync,[level])
 useEffect(()=>{
  const popped=()=>{
   // Our own move has landed. The dialog may have changed meanwhile, so check again.
   if(moving.current){moving.current=false;sync();return}
   const to=at(),{level,onBack}=now.current
   if(to<level&&!onBack(to)){moving.current=true;history.go(level-to)}
   else if(to>level)sync()
  }
  addEventListener('popstate',popped)
  return()=>removeEventListener('popstate',popped)
 },[])
}

// Moves focus into the open dialog, gives it back on close, and closes on Esc.
export function useDialogKeys(open:string,close:()=>void){
 const box=useRef<HTMLDivElement>(null),opener=useRef<HTMLElement|null>(null),onClose=useRef(close)
 onClose.current=close
 useEffect(()=>{
  if(!open){
   if(opener.current?.isConnected)opener.current.focus({preventScroll:true})
   opener.current=null
   return
  }
  if(!box.current?.contains(document.activeElement))box.current?.focus({preventScroll:true})
 },[open])
 useEffect(()=>{
  // Remember what was pressed before the page behind the dialog turns inert.
  const remember=(e:Event)=>{if(!box.current)opener.current=(e.target as Element).closest?.<HTMLElement>('button,a')||null}
  const key=(e:KeyboardEvent)=>{
   // Esc also cancels a Chinese input candidate; that must not close the dialog.
   if(e.key!=='Escape'||e.isComposing||e.keyCode===229||e.defaultPrevented||!box.current)return
   const field=document.activeElement
   // With text typed, the first Esc only leaves the field, so nothing is lost by accident.
   if((field instanceof HTMLTextAreaElement||field instanceof HTMLInputElement&&!['checkbox','radio'].includes(field.type))&&field.value){box.current.focus({preventScroll:true});return}
   onClose.current()
  }
  document.addEventListener('click',remember,true)
  document.addEventListener('keydown',key)
  return()=>{document.removeEventListener('click',remember,true);document.removeEventListener('keydown',key)}
 },[])
 return box
}
