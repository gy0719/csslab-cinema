'use client'
import {useState,useEffect,useRef,useCallback} from 'react'
import {calm,useFlip,TabLine,Count,Headline,sparks,hop,grow} from './motion'
import {useBackLevels,useDialogKeys} from './dialog'
import {apiFetch,liveSocket} from './transport'
import {Feedback,type Reaction,type Reply} from './feedback'
import {translateToZhTw,hasChinese} from './translation'
import {ShieldCheck,Clapperboard,Ticket,Popcorn,Plus,X,KeyRound,MonitorSmartphone,MailOpen,UserRound,Film,Play,Search,Copy,Check,Settings2,UsersRound,ArrowLeft} from 'lucide-react'
type FilmData={author:number,watchTime?:string,original?:string,director?:string,eligible?:number,id:number,title:string,year:string,summary:string,poster:string,link:string,trailer:string,name:string,watched:string}
 type User={id:number,name:string,active:number,legacy?:number,account?:string|null,avatar?:string|null,hasCustomAvatar?:boolean}
type Review={id?:number,reactions?:Reaction[],replies?:Reply[],film:number,member:number|null,name:string,score:number|null,body:string,anonymous?:number,avatar?:string|null}
type Data={version?:{meta:number,votes:number},unchanged?:boolean,discordEnabled?:boolean,googleOnly?:boolean,linked?:boolean,channels?:{id:string,name:string}[],discordError?:string,reviews:Review[],me?:User,films:FilmData[],votes:{film:number,uid:number,name:string,member:number,avatar?:string|null}[],round:{id:number,status:string,ended?:string,showtime?:string,screening?:string,parent?:number,deadline?:string|null,winner:number},users:User[]}
// Picks that were not sent yet survive a reload of this tab.
type Draft={member:number,round:number,ids:number[]}
const draftKey='csslab-draft'
function readDraft():Draft|null{
 try{const d=JSON.parse(sessionStorage.getItem(draftKey)||'null');return d&&Array.isArray(d.ids)?d:null}catch{return null}
}
function saveDraft(d:Draft|null){
 try{if(d)sessionStorage.setItem(draftKey,JSON.stringify(d));else sessionStorage.removeItem(draftKey)}catch{}
}
const blank={reviews:[],films:[],votes:[],round:{id:0,status:'',winner:0},users:[]}
function taipei(value?:string|null){
 return value?new Date(Date.parse(value)+28800000).toISOString().slice(0,16):''
}
const modes=[['login','登入',KeyRound],['join','註冊',UserRound]] as const
export function Avatar({hash,name,size=28}:{hash?:string|null,name?:string,size?:number}){
 if(!hash||!/^[0-9a-f]{64}$/.test(hash)){
  return <span aria-hidden="true" style={{display:'inline-flex',alignItems:'center',justifyContent:'center',width:size,height:size,borderRadius:'50%',background:'rgba(255,255,255,.14)',fontSize:Math.max(11,Math.round(size*.45)),fontWeight:600,flexShrink:0}}>{(name||'?').slice(0,1).toUpperCase()}</span>
 }
 return <img src={`https://gravatar.com/avatar/${hash}?s=${size*2}&d=identicon`} width={size} height={size} alt={name||'avatar'} loading="lazy" referrerPolicy="no-referrer" style={{borderRadius:'50%',objectFit:'cover',flexShrink:0}}/>
}
function VoteFaces({votes,onMore}:{votes:{name?:string,avatar?:string|null}[],onMore:()=>void}){
 const ref=useRef<HTMLButtonElement>(null),[capacity,setCapacity]=useState(1)
 useEffect(()=>{const el=ref.current;if(!el)return;const resize=()=>setCapacity(Math.max(1,Math.min(7,Math.floor((el.clientWidth+4)/32))));resize();const observer=new ResizeObserver(resize);observer.observe(el);return()=>observer.disconnect()},[])
 const visible=votes.length>capacity?capacity-1:capacity
 return <button type="button" aria-label="查看投票者名單" disabled={!votes.length} onClick={onMore} ref={ref} style={{width:'100%',padding:0,border:0,background:'transparent',cursor:votes.length?'pointer':'default',display:'flex',gap:4,alignItems:'center',minWidth:0,height:28,marginTop:6}}>{votes.slice(0,visible).map((v,i)=><span key={i} title={v.name||'投票者'} style={{display:'inline-flex',flexShrink:0}}><Avatar hash={v.avatar} name={v.name}/></span>)}{votes.length>capacity&&<span style={{width:28,height:28,borderRadius:'50%',fontSize:11,flexShrink:0,display:'grid',placeItems:'center',background:'rgba(255,255,255,.12)'}}>+{votes.length-visible}</span>}</button>
}
type Person={id:number,name:string,avatar?:string|null}
type MemberRow=Person&{nominations:number,reviews:number}
type Vote={round:number,status:string,started:string,parent:number|null,extra:number,film:number}
type Profile=Person&{nominations:number[],ratings:{film:number,score:number}[],reviewCount:number}
const profileCache=new Map<string,unknown>()
const voteHistoryCache=new Map<string,{votes:Vote[],next:number|null}>()
function useApi<T>(path:string,key:keyof T){
 const [value,setValue]=useState<T>(),[failed,setFailed]=useState(false)
 useEffect(()=>{
 let live=true
 const cached=profileCache.get(path) as T|undefined
 if(cached){setValue(cached);return}
 apiFetch(path,{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error();const d=await r.json() as T;if(d[key]===undefined)throw Error();if(live){profileCache.set(path,d);setValue(d)}}).catch(()=>{if(live)setFailed(true)})
 return()=>{live=false}
 },[path])
 return {value,failed}
}
function Poster({film}:{film:FilmData}){
 return <span className="cover"><Film/>{film.poster&&<img ref={ready} onLoad={e=>{e.currentTarget.dataset.ready='1'}} onError={e=>{e.currentTarget.hidden=true}} loading="lazy" alt="" src={film.poster.replace('/poster/small/','/poster/medium/').replace('100x100bb','400x400bb')}/>}</span>
}
function Reviewer({review:r,me,size,onPick}:{review:Review,me?:number,size:number,onPick:(id:number)=>void}){
 if(r.anonymous===1||!r.member)return <strong className="name">{r.name}{r.member&&r.member===me?'（你）':''}</strong>
 return <><Avatar hash={r.avatar} name={r.name} size={size}/><button className="name-link" onClick={()=>onPick(r.member!)}>{r.name}</button></>
}
function Members({films,me,onPick}:{films:FilmData[],me:number,onPick:(id:number)=>void}){
 const {value,failed}=useApi<{members:MemberRow[]}>('/api?members=1','members')
 if(!value)return <p className="club-note" role="status">{failed?'讀取失敗，請切換分頁後再試':'讀取中…'}</p>
 return <><div className="bar"><h2>全部成員 <em>{value.members.length}</em></h2><span>依提名數排序</span></div>
 <div className="club">{value.members.map((m,i)=>{const picks=films.filter(f=>f.author===m.id)
 return <button className="member-card" style={{'--i':Math.min(i,12)} as React.CSSProperties} key={m.id} onClick={()=>onPick(m.id)}>
 <span className="who"><Avatar hash={m.avatar} name={m.name} size={52}/><span><strong>{m.name}{m.id===me&&<em>你</em>}</strong><span className="sub">提名 {m.nominations}　·　心得 {m.reviews}</span></span></span>
 <span className="peek">{picks.slice(0,4).map(f=><Poster film={f} key={f.id}/>)}{!picks.length&&<span className="sub">還沒有提名電影</span>}</span>
 </button>})}</div></>
}
const sections=['提名','評分','投票'] as const
type Section=typeof sections[number]
function MemberPage({id,films,section,onSection,onFilm}:{id:number,films:FilmData[],section:Section,onSection:(s:Section)=>void,onFilm:(f:FilmData)=>void}){
 const {value,failed}=useApi<Profile>('/api?member='+id,'nominations')
 const [pages,Pages]=useState<Vote[]>([]),[next,Next]=useState<number|null>(null),[loaded,Loaded]=useState(false),[loading,Loading]=useState(false),[voteError,VoteError]=useState(false)
 const pending=useRef(false),generation=useRef(0)
 async function loadVotes(before:number|null=null){
 if(pending.current)return;pending.current=true;Loading(true);VoteError(false);const g=generation.current
 const path='/api?memberVotes='+id+(before?'&before='+before:'')
 try{let page=voteHistoryCache.get(path);if(!page){const res=await apiFetch(path,{cache:'no-store'});if(!res.ok)throw Error();page=await res.json() as {votes:Vote[],next:number|null};if(!Array.isArray(page.votes))throw Error();if(g===generation.current)voteHistoryCache.set(path,page)}if(g===generation.current){Pages(old=>before?[...old,...page!.votes]:page!.votes);Next(page.next);Loaded(true)}}catch{if(g===generation.current)VoteError(true)}finally{if(g===generation.current){pending.current=false;Loading(false)}}
 }
 useEffect(()=>{if(section==='投票'&&!loaded)loadVotes()},[section,loaded])
 useEffect(()=>()=>{generation.current++;pending.current=false},[])
 if(!value)return <p role="status">{failed?'讀取失敗，請關閉後再試':'讀取中…'}</p>
 const rounds=[...new Set(pages.map(v=>v.round))].map(round=>pages.filter(v=>v.round===round))
 const counts={'提名':value.nominations.length,'評分':value.ratings.length,'投票':loaded?rounds.length+(next!==null?'+':''):'—'}
 const shelf=(items:{film:number,score?:number}[],empty:string)=>items.length?<div className="shelf">{items.map(({film,score})=>{const f=films.find(x=>x.id===film)
  return f&&<button key={film} onClick={()=>onFilm(f)} aria-label={'查看詳情：'+f.title+(score?'，評分 '+score/2+' 星':'')}><span className="art"><Poster film={f}/>{score&&<b>★ {score/2}</b>}</span><strong>{f.title}</strong></button>})}</div>:<p className="club-note">{empty}</p>
 return <div className="profile">
 <div className="who"><Avatar hash={value.avatar} name={value.name} size={72}/><div><h3>{value.name}</h3><span className="sub">寫過 {value.reviewCount} 則具名心得</span></div></div>
 <div className="stats" role="tablist">{sections.map(s=><button key={s} role="tab" aria-selected={s===section} onClick={()=>onSection(s)}><b>{counts[s]}</b><span>{s==='提名'?'部提名':s==='評分'?'部評分':'輪投票'}</span></button>)}</div>
 <div className="panel" key={section} role="tabpanel">
 {section==='提名'&&shelf(value.nominations.map(film=>({film})),'還沒有提名電影。')}
 {section==='評分'&&shelf(value.ratings,'還沒有具名評分。')}
 {section==='投票'&&(rounds.length?rounds.map(picks=>{const r=picks[0];return <div className="vote-log" key={r.round}><p><strong>{r.parent?'平票對決':r.extra?'限定對決':'電影投票'}</strong>{r.status==='open'&&<em>進行中</em>}<time>{new Date(r.started).toLocaleDateString('zh-TW',{timeZone:'Asia/Taipei'})}</time></p>{shelf(picks.map(p=>({film:p.film})),'')}</div>}):loaded&&!voteError?<p className="club-note">還沒有投票紀錄。</p>:null)}
 {section==='投票'&&<>{loading&&<p>讀取中…</p>}{voteError&&<button onClick={()=>loadVotes(loaded?next:null)}>讀取失敗，重試</button>}{loaded&&next!==null&&!loading&&!voteError&&<button onClick={()=>loadVotes(next)}>載入更多（5 輪）</button>}</>}
 </div>
 </div>
}
function Voters({id,count,extra}:{id:number,count:number,extra:boolean}){
 const [expanded,setExpanded]=useState(false),[message,setMessage]=useState('')
 useEffect(()=>{
 if(!expanded)return
 let live=true
 setMessage('讀取中…')
 apiFetch('/api?voters='+id+'&extra='+Number(extra),{cache:'no-store'}).then(r=>r.json()).then(d=>{
 const {names}=d as {names:string[]}
 if(live)setMessage(names.join('、')||'尚無人投票')
 }).catch(()=>{if(live)setMessage('讀取失敗，請重新展開')})
 return()=>{live=false}
 },[id,expanded,count,extra])
 return <div className="voters"><button aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'收合名單':'查看投票人'}（{count}）</button>{expanded&&<p>{message}</p>}</div>
}
let googleScript:Promise<void>|null=null
function loadGoogle(){
 if((window as any).google?.accounts?.id)return Promise.resolve()
 if(!googleScript)googleScript=new Promise<void>((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true
  script.onload=()=>resolve();script.onerror=()=>{googleScript=null;script.remove();reject(Error('Google 載入失敗'))}
  document.head.appendChild(script)
 })
 return googleScript
}
function GoogleLogin({onCredential}:{onCredential:(credential:string)=>void}){
 const mount=useRef<HTMLDivElement>(null),handler=useRef(onCredential),[msg,Msg]=useState('')
 handler.current=onCredential
 useEffect(()=>{let active=true
 ;(async()=>{try{
  const r=await apiFetch('/api?google=1',{cache:'no-store'}),d=await r.json()
  if(!d.google?.clientId||!d.google?.nonce)throw Error('Google 登入尚未設定')
  await loadGoogle()
  if(!active||!mount.current)return
  const g=(window as any).google.accounts.id
  g.initialize({client_id:d.google.clientId,nonce:d.google.nonce,hd:'gs.ncku.edu.tw',auto_select:false,callback:(r:any)=>{if(active&&r.credential)handler.current(r.credential)}})
   g.renderButton(mount.current,{theme:'filled_black',size:'large',type:'standard',text:'signin_with',shape:'rectangular',width:300,locale:'zh_TW'})
 }catch(e){if(active)Msg('無法載入 Google 登入，請重新整理。')}})()
 return()=>{active=false}
 },[])
 return <><div className="google-button" ref={mount}/>{msg&&<p role="alert">{msg}</p>}</>
}
const ready=(el:HTMLImageElement|null)=>{if(el?.complete&&el.naturalWidth)el.dataset.ready='1'}
export default function Home(){
const [extra,Extra]=useState(false)
const [selected,Select]=useState<number[]>([])

const dateLabel=(day:string)=>new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',timeZone:'Asia/Taipei'}).format(new Date(day))
function video(url:string){
 try{const u=new URL(url),v=u.searchParams.get('v')||u.pathname.split('/').pop()||''
 return /^[a-zA-Z0-9_-]{11}$/.test(v)?v:''}catch{return ''}
}
const [club,Club]=useState(false),[profileArchive,ProfileArchive]=useState(false)
const [data,D]=useState<Data>(blank),[history,H]=useState(false),[modal,M]=useState(''),[mode,L]=useState('login'),[error,E]=useState(''),[busy,B]=useState(false),[film,F]=useState<Partial<FilmData>>({}),[list,A]=useState<FilmData[]>([]),[query,Q]=useState(''),[rev,R]=useState(0)
const {me,round,films,votes,users}=data,admin=me?.id===1,tie=!!round.parent&&round.status==='open',open=round.status==='open',closed=round.status==='closed',winner=films.find(f=>f.id===round.winner),people=(id:number)=>votes.filter(v=>v.film===id),mine=(id:number)=>people(id).some(v=>v.member===me?.id)
 const pending=round.status==='tie',single=extra||!!round.parent&&(open||closed||pending)
const pool=films.filter(f=>!f.watched).sort((a,b)=>people(b.id).length-people(a.id).length),shown=history?films.filter(f=>f.watched):extra&&!open&&!closed&&!pending?[]:(single||pending)?pool.filter(f=>f.eligible):pool
const [draft,setDraft]=useState(readDraft)
useEffect(()=>saveDraft(draft),[draft])
const [sortBy,SetSortBy]=useState<"votes"|"mine">("votes")
const ordered=history||sortBy==="votes"?shown:[...shown].sort((a,b)=>Number(mine(b.id))-Number(mine(a.id)))
const saved=shown.filter(f=>mine(f.id)).map(f=>f.id)
const ids=open&&draft?.round===round.id&&draft.member===me?.id?draft.ids.filter(id=>shown.some(f=>f.id===id)):saved
const dirty=ids.length!==saved.length||ids.some(id=>!saved.includes(id))
const when=round.screening?dateLabel(round.screening)+' '+(round.showtime||'時間待定'):'日期待定'
const top=pool.filter(f=>people(f.id).length&&people(f.id).length===people(pool[0].id).length)
useEffect(()=>{let live=true,running=false,pendingReload=false
let current:Data|undefined
const archive=history||club||profileArchive
async function reload(full=false){if(running){pendingReload=true;return}if(document.hidden&&!full)return;running=true;try{
 const path='/api?extra='+Number(extra)+'&archive='+Number(archive)+(!full&&current?.version?'&poll=1&meta='+current.version.meta+'&votesVersion='+current.version.votes:'')
 const res=await apiFetch(path,{cache:'no-store'});if(!res.ok)throw Error();const d=await res.json() as Data
 if(live){if(d.me){if(current?.version?.meta!==d.version?.meta){profileCache.clear();if(current?.version)voteHistoryCache.clear();}current=d.unchanged||!d.films?{...current!,...d}:d;seen.current[Number(extra)]=current;D(current)}else{current=undefined;seen.current=[];profileCache.clear();voteHistoryCache.clear();D({...blank,googleOnly:d.googleOnly});if(me)M('')}}
 }catch{if(live)E('無法更新，請重新整理')}finally{running=false;if(live&&pendingReload){pendingReload=false;void reload()}}}
 let socket:WebSocket|null=null,retryTimer:ReturnType<typeof setTimeout>,renewTimer:ReturnType<typeof setTimeout>
 const disconnect=()=>{clearTimeout(retryTimer);clearTimeout(renewTimer);const old=socket;socket=null;if(old){old.onclose=null;old.close()}}
 const connectLive=()=>{
  if(!live||document.hidden||!me?.id||socket)return
  try{socket=liveSocket()}catch{socket=null}
  if(!socket){retryTimer=setTimeout(connectLive,15000);return}
  const ws=socket
  ws.onopen=()=>{if(!live||socket!==ws)return;void reload();renewTimer=setTimeout(()=>{disconnect();connectLive()},270000)}
  ws.onmessage=e=>{if(!live||socket!==ws)return;try{
   const msg=JSON.parse(e.data)
   if(msg.type==='votes'&&current?.version&&msg.version?.meta===current.version.meta&&!running){
    if(msg.version.votes<=current.version.votes)return
    current={...current,version:msg.version,votes:msg.votes.filter((v:any)=>v.extra===Number(extra)).map(({extra:_,...v}:any)=>({...v,member:v.uid===current?.me?.id?v.uid:null}))}
    seen.current[Number(extra)]=current;D(current)
   }else void reload()
  }catch{void reload()}}
  ws.onerror=()=>ws.close()
  ws.onclose=()=>{if(socket!==ws)return;socket=null;clearTimeout(renewTimer);if(live&&!document.hidden){void reload();retryTimer=setTimeout(connectLive,15000)}}
 }
 reload(true);connectLive()
 const refreshWhenVisible=()=>{if(document.hidden){disconnect();return}void reload();connectLive()}
 document.addEventListener('visibilitychange',refreshWhenVisible)
 const timer=setInterval(()=>{if(!document.hidden&&current?.me&&socket?.readyState!==WebSocket.OPEN)void reload()},60000)
 return()=>{live=false;disconnect();clearInterval(timer);document.removeEventListener('visibilitychange',refreshWhenVisible)}},[rev,me?.id,extra,history,club,profileArchive])
useEffect(()=>{
 if(!open||!round.deadline)return
 const delay=Date.parse(round.deadline)-Date.now()
 if(delay<0||delay>2147483000)return
 const timer=setTimeout(()=>R(v=>v+1),delay+250)
 return()=>clearTimeout(timer)
},[open,round.deadline])
const closer=useRef<ReturnType<typeof setTimeout>>(undefined),[leaving,Leave]=useState(false)
const [who,Who]=useState(0),[section,Section]=useState<Section>('提名'),[back,Back]=useState(0)
function openMember(id:number){ProfileArchive(true);Who(id);Section('提名');show('成員資料')}
function openFilm(f:FilmData){show('電影詳情',f);Back(who)}
function show(m='',f:Partial<FilmData>={}){
 clearTimeout(closer.current);E('')
 const swap=()=>{Back(0);Leave(false);Select([]);M(m);F(f);A([]);Q('')}
 if(m||!modal||calm())return swap()
 Leave(true);closer.current=setTimeout(swap,180)
}
// A film opened from a member page is one level deeper, so Back returns to that member first.
useBackLevels(modal?back?2:1:0,level=>{
 if(busy)return false
 if(level===1){Who(back);show('成員資料')}else show()
 return true
})
const dialog=useDialogKeys(modal&&modal+who+'-'+(film.id||''),()=>{if(!busy&&!leaving)show()})
const mount=useCallback((el:HTMLDivElement|null)=>{dialog.current=el;grow(el)},[])
const isSpecial=extra
const seen=useRef<(Data|undefined)[]>([]),[way,Way]=useState(0)
async function act(action:string,extra:object={}){
 B(true);E('')
 try{const res=await apiFetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,extra:Number(isSpecial),round:round.id,...extra})})
 const d=await res.json() as {error:string,token:string,secret:string,status?:number,code?:number}
 if(action==='discordTest'){if(res.ok)window.alert('Discord 測試通知已成功送出。');else E(d.error+(d.status?'（HTTP '+d.status+(d.code?'，Discord '+d.code:'')+'）':''));return}
 if(!res.ok){E(d.error);R(n=>n+1);return}
 if(action==='discordAdd'||action==='discordRemove'||action==='discordToggle'){if(action==='discordToggle')D(prev=>({...prev,discordEnabled:(extra as {enabled?:string}).enabled==='on'}));R(n=>n+1);return true}
 if(action!=='cast'){profileCache.clear();voteHistoryCache.clear()}
 if(action==='logout')setDraft(null)
 if(action==='logout'){seen.current=[];M('');D(blank);H(false);Club(false);L('login')}
 if(action==='cast'||action==='login'||action==='join'||action==='change'||action==='google'){
 const check=await apiFetch('/api?extra='+Number(isSpecial)+'&archive='+Number(history||club||profileArchive),{cache:'no-store'})
 const current=await check.json() as Data
 if(!current.me){E('登入狀態未建立，請重新整理或使用 Safari／Chrome 開啟網站。');return}
 D(current);setDraft(null)
 if(action==='cast'){const bar=document.querySelector<HTMLElement>('.ballot');if(bar){hop(bar);sparks(bar,26)}}
 }
 show()
 R(n=>n+1)
 }catch{E('連線失敗，請再試一次')}finally{B(false)}
}
const view=club?'club':history?'history':extra?'duel':'vote',wall=useFlip(view)
const [finding,Find]=useState(false),[retry,Retry]=useState(0)
const own=data.reviews.find(r=>r.film===film.id&&r.member===me?.id)
useEffect(()=>{
 const term=query.trim()
 A([]);E('');Find(false)
 if(modal!=='提名電影'||!term)return
 const ctrl=new AbortController()
 Find(true)
 const timer=setTimeout(async()=>{
 try{
 const response=await apiFetch('/api?search='+encodeURIComponent(term),{signal:ctrl.signal})
 const result=await response.json() as {list:FilmData[]}
 if(!ctrl.signal.aborted){A(result.list||[]);if(!result.list?.length)E('找不到相符的電影。可試其他中文譯名，或直接用片名提名。')}
 }catch{if(!ctrl.signal.aborted)E('搜尋暫時無法使用，仍可直接提名。')}finally{if(!ctrl.signal.aborted)Find(false)}
 },450)
 return()=>{ctrl.abort();clearTimeout(timer)}
},[query,modal,retry])
async function choose(f:Partial<FilmData>){
 show('查找電影資料',f);B(true)
 let info:Partial<FilmData>={}
 try{
  const p=new URLSearchParams({details:f.title||'',year:f.year||'',link:f.link||''})
  info=await (await apiFetch('/api?'+p)).json() as Partial<FilmData>
 }catch{}
 try{
  const raw=f.summary&&hasChinese(f.summary)?f.summary:info.summary||f.summary||''
  const original=f.original||info.original||(!hasChinese(raw)?raw:'')
  const summary=raw&&!hasChinese(raw)?await translateToZhTw(raw,/[\u3040-\u30ff]/.test(raw)?'ja':'en'):raw
  show('確認提名',{...f,original,director:info.director||f.director,year:f.year||info.year,poster:f.poster||info.poster,link:f.link||info.link,summary,trailer:f.trailer||info.trailer})
 }finally{B(false)}
}
const newPassword=<><input type="password" required name="password" autoComplete="new-password" placeholder="新密碼" aria-label="新密碼"/><input type="password" required name="confirm" autoComplete="new-password" placeholder="再次輸入新密碼" aria-label="確認新密碼"/></>
const login=data.googleOnly===undefined?<div className="login"><h2>進入放映室</h2><p>載入中…</p>{error&&<p role="alert">{error}</p>}</div>:data.googleOnly?<div className="login google-login" id="sign-in"><h2>進入放映室</h2><p>僅限 @gs.ncku.edu.tw 成大 Google 帳號。</p><GoogleLogin key={rev} onCredential={credential=>act('google',{credential})}/>{busy&&<p>登入中…</p>}{error&&<p role="alert">{error}</p>}</div>:<div className="login"><h2>進入放映室</h2><div className="modes">{modes.map(([key,label,Icon])=><button key={key} className={mode===key?'on':''} onClick={()=>{L(key);E('')}}><Icon size={18}/>{label}</button>)}</div>
<p>{mode==='join'?'帳號會顯示在提名和投票名單中。':'請輸入帳號和密碼。'}</p>
<form className="entry" key={mode} onSubmit={e=>{e.preventDefault();act(mode,Object.fromEntries(new FormData(e.currentTarget)))}}>
<input required maxLength={24} autoCapitalize="none" autoComplete="username" name="name" placeholder="帳號" aria-label="帳號"/>
{mode==='login'?<input required type="password" name="password" autoComplete="current-password" placeholder="密碼" aria-label="密碼"/>:newPassword}
<button className="gold" disabled={busy}>{busy?'處理中…':mode==='join'?'註冊':'登入'}</button></form>
{error&&<p role="alert">{error}</p>}</div>
function tab(special:boolean,archive=false,members=false){
 const place=(h:boolean,e:boolean,c:boolean)=>c?3:h?2:e?1:0
 Way(Math.sign(place(archive,special,members)-place(history,extra,club)))
 ProfileArchive(false);H(archive);Club(members)
 if(special!==extra){const last=seen.current[Number(special)]
 D(old=>last&&last.me?.id===old.me?.id?last:{...blank,me:old.me,googleOnly:old.googleOnly,users:old.users,films:old.films});Extra(special)}
}
const duel=!club&&!history&&(extra||tie||pending)
return <><header inert={!!modal}><nav><strong><Clapperboard/>CSSLAB電影會</strong><div className="tabs"><button className={!history&&!extra&&!club?'active':''} onClick={()=>tab(false)}><Ticket/>電影投票</button><button className={extra?'active':''} onClick={()=>tab(true)}>限定對決</button><button className={history?'active':''} onClick={()=>tab(false,true)}><Popcorn/>已看片單</button>{me&&<button className={club?'active':''} onClick={()=>tab(false,false,true)}><UsersRound/>成員</button>}<TabLine at={view}/></div>
<button className="user" onClick={()=>me?show('我的帳號'):document.querySelector('.login')?.scrollIntoView({behavior:'smooth',block:'center'})}>{me?<Avatar hash={me.avatar} name={me.name} size={22}/>:<UserRound/>}{me?.name||'登入'}</button></nav></header>
 <main inert={!!modal} className={duel?'duel-page':''}>{duel&&<div className="duel-atmosphere" aria-hidden="true">{Array.from({length:40},(_,i)=><i key={i} style={{'--x':(i%2?84+(i*7)%16:(i*7)%16)+'%','--delay':(-i*.73)+'s','--duration':(3.8+(i%7)*.51)+'s','--sz':(1.5+i%4)+'px','--drift':(i%2?-1:1)*(24+(i%5)*11)+'px'} as React.CSSProperties}/>)}</div>}<section className={duel?'duel-hero':''}><div className="scene" aria-hidden="true"/>{duel&&<div className="embers" aria-hidden="true">{Array.from({length:18},(_,i)=><i key={i} style={{'--x':(i%2?90+(i*7)%10:(i*7)%10)+'%','--delay':(-i*.71)+'s','--duration':(3+(i%5)*.8)+'s','--sz':(2+i%4)+'px'} as React.CSSProperties}/>)}</div>}<div className="intro" key={view} style={{'--way':way} as React.CSSProperties}><small>{club?'CSSLAB MEMBERS':history?'SCREENING ARCHIVE':'CSSLAB CINEMA'}</small>
<Headline text={club?'放映室成員':history?'放映回顧':closed?'票選結果':pending?'平票待裁決':tie?'平票對決':extra?'限定對決':'這週看什麼？'}/>
{!history&&!club&&(open||closed)&&round.screening&&<p className="screenDate">預定觀影　{when}（台灣時間）</p>}
{!history&&!club&&(open||closed)&&<p>{closed?'《'+winner?.title+'》 · '+people(round.winner).length+' 票':(single?'每人限選一部':'可選多部')+'，按「送出投票」才計票。'}</p>}
{!history&&!club&&open&&round.deadline&&<p className="due">截止時間　{taipei(round.deadline).replace('T',' ')}（台灣時間）</p>}

{!history&&!club&&round.status==='empty'&&<p>無人投票，電影已保留在預選池。</p>}
{me&&!history&&!club&&<div className="row"> {admin&&closed&&winner&&<button className="gold" onClick={()=>show('加入已看片單',winner)}>加入已看片單</button>}{!extra&&<button className="gold" onClick={()=>show('提名電影')}><Plus/>提名電影</button>}{admin&&<button onClick={()=>show('管理投票')}><Settings2/>{extra?(open||closed||pending?'管理對決':'發起限定對決'):'管理投票'}</button>}</div>}
</div></section>
{!me?login:club?<Members films={films} me={me.id} onPick={openMember}/>:<>
{!history&&pending&&<div className="myfilms">對決平票，{admin?'請到管理投票選出勝片':'等待管理員選出勝片'}。</div>}
{!history&&closed&&winner&&<article className="victory">
<button onClick={()=>show('電影詳情',winner)}>{winner.poster?<img src={winner.poster.replace('/poster/small/','/poster/medium/').replace('100x100bb','600x600bb')} alt={winner.title}/>:<Film/>}</button>
<div><b>本次勝出　·　{people(winner.id).length} 票</b><h2>{winner.title}</h2>
<strong>預定放映　{when}</strong><p>投票結束　{taipei(round.ended).replace('T',' ')}　（台灣時間）</p>
<VoteFaces votes={people(winner.id)} onMore={()=>show('投票者名單',winner)}/></div></article>}
{!(extra&&!open&&!closed&&!pending)&&<div className="bar"><h2>{history?'已看電影':tie||extra?'對決電影':'預選池'} <em>{shown.length}</em></h2>{history?<span>依觀看日期排序</span>:<select className="vote-sort" aria-label="電影排序" value={sortBy} onChange={e=>SetSortBy(e.target.value as "votes"|"mine")}><option value="votes">最高票優先</option><option value="mine">我已投票優先</option></select>}</div>}
{!history&&open&&<div className="ballot">
 <div aria-live="polite"><b>已選 {ids.length} 部 · {dirty?'尚未送出':saved.length?'已投票':'請點海報'}</b>

 {error&&<span role="alert">{error}</span>}</div>
 <button type="button" className="gold" disabled={busy||!dirty} onClick={()=>act('cast',{ids})}>{busy?'處理中…':dirty&&!ids.length?'撤回投票':'送出投票'}</button>
</div>}
 {!(extra&&!open&&!closed&&!pending)&&<div key={view} ref={wall} className={'wall '+(duel?'duel-wall':'')}>{ordered.filter(f=>history||!closed||f.id!==winner?.id).map(f=>{
 const canVote=!history&&open&&(!tie||!!f.eligible)
 const chosen=!history&&ids.includes(f.id)
 return <div key={f.id} data-id={f.id} className={'tile '+(chosen?'chosen':'')}>
 <button className="cover" aria-label={(canVote?chosen?'取消選取':'選取':'查看詳情')+'：'+f.title} aria-pressed={canVote?chosen:undefined} disabled={canVote&&busy} onClick={e=>{if(!canVote)return show('電影詳情',f);hop(e.currentTarget,!chosen);setDraft({member:me!.id,round:round.id,ids:chosen?ids.filter(i=>i!==f.id):single?[f.id]:[...ids,f.id]})}}>
 <Film/>{f.poster?<img ref={ready} onLoad={e=>{e.currentTarget.dataset.ready='1'}} loading="lazy" alt="" src={f.poster.replace('/poster/small/','/poster/medium/').replace('100x100bb','400x400bb')} onError={e=>{if(!e.currentTarget.dataset.retry){e.currentTarget.dataset.retry='1';e.currentTarget.src=f.poster}else e.currentTarget.hidden=true}}/>:null}
 <i aria-hidden="true">✓</i></button>
 <button className="caption" onClick={()=>show('電影詳情',f)} aria-label={'查看詳情：'+f.title}><strong>{f.title}</strong>{!history&&(open||closed||pending)&&<Count n={people(f.id).length}/>}</button>
 {!history&&(open||closed||pending)&&<VoteFaces votes={people(f.id)} onMore={()=>show('投票者名單',f)}/>}
 {history&&<time>{dateLabel(f.watched)} {f.watchTime}</time>}</div>})}</div>}</>}
{me&&!modal&&(!open||history)&&error&&<p role="alert">{error}</p>}
</main>
{modal&&<div className={'shade '+(leaving?'leaving':'')} inert={leaving} onClick={e=>{if(e.target===e.currentTarget&&!busy)show()}}><div key={modal} ref={mount} tabIndex={-1} className={'dialog '+(modal==='電影詳情'?'wide':modal==='成員資料'?'wide member':'')} role="dialog" aria-modal="true" aria-label={modal}><div className="bar"><h2>{modal}</h2><button aria-label="關閉" disabled={busy} onClick={()=>show()}><X/></button></div>
{modal==='成員資料'&&<MemberPage key={who} id={who} films={films} section={section} onSection={Section} onFilm={openFilm}/>}
{modal==='電影詳情'&&!!back&&<button className="back" onClick={()=>{Who(back);show('成員資料')}}><ArrowLeft size={16}/>回到成員資料</button>}
{modal==='投票者名單'&&<div style={{maxHeight:'55vh',overflowY:'auto'}}><h3>{film.title} · {people(Number(film.id)).length} 票</h3>{people(Number(film.id)).map((v,i)=><div key={i} style={{display:'flex',alignItems:'center',gap:12,padding:'10px 0',borderBottom:'1px solid rgba(255,255,255,.09)'}}><Avatar hash={v.avatar} name={v.name} size={36}/><button className="name-link" onClick={()=>openMember(v.uid)}>{v.name||'投票者'}</button></div>)}</div>}
{modal==='電影詳情'&&films.filter(f=>f.id===film.id).map(f=>{const reviews=data.reviews.filter(r=>r.film===f.id),rated=reviews.filter(r=>r.score),written=reviews.filter(r=>r.body),mineReview=reviews.some(r=>r.member===me?.id),avg=rated.length?(rated.reduce((a,r)=>a+Number(r.score),0)/rated.length/2).toFixed(1):'',v=people(f.id),term=encodeURIComponent(f.title+' '+f.year)
return <div className="info" key={f.id}>
<div className="bar"><h3>{f.title} <span>{f.year}</span></h3> {!f.watched&&<b>{closed&&winner?.id===f.id?'★ 勝出　':''}{v.length} 票</b>}</div>
<p className="director">導演　{f.director||"待補"}</p><span>{f.watched&&'觀影時間　'+dateLabel(f.watched)+' '+(f.watchTime||'')+'　·　'}<button className="name-link" onClick={()=>openMember(f.author)}>{f.name}</button> 提名</span>
<details><summary>{f.summary}</summary><p>{f.summary}</p></details>
{f.original&&f.original!==f.summary&&<details className="original"><summary>查看英文原文</summary><p lang="en">{f.original}</p></details>}
{video(f.trailer)&&<iframe className="preview" title={f.title+' 預告'} src={'https://www.youtube-nocookie.com/embed/'+video(f.trailer)} allow="encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/>}
<div className="row"><a href={f.trailer||'https://www.youtube.com/results?search_query='+term+'+官方預告'} target="_blank" rel="noreferrer"><Play/>{f.trailer?'在 YouTube 開啟':'搜尋預告'}</a><a target="_blank" rel="noreferrer" href={f.link.includes('imdb.com/')?f.link:'https://www.imdb.com/find/?q='+term+'&s=tt'}>IMDb</a>{f.link.includes('apple.com/')&&<a target="_blank" rel="noreferrer" href={f.link}>Apple TV</a>}{admin&&<button onClick={()=>show('編輯電影',f)}>編輯</button>}</div>

 {f.watched&&<><div role="group" className="ratings" aria-label="評分"><div className="bar"><h4>評分</h4><button className="gold" onClick={()=>show('評分與心得',f)}>{mineReview?'修改我的評論':'評分／寫心得'}</button></div>
 {avg?<div className="score"><p className="average"><b>★ {avg}</b><span>滿分 5 · {rated.length} 人評分</span></p><ul>{rated.map((r,i)=><li key={r.member??'anonymous-'+i}><Reviewer review={r} me={me?.id} size={22} onPick={openMember}/><b>★ {Number(r.score)/2}</b></li>)}</ul></div>:<p className="club-note">還沒有人評分。</p>}</div>
 <div role="group" className="reviews" aria-label="觀影心得"><div className="bar"><h4>觀影心得 {!!written.length&&<em>{written.length}</em>}</h4></div>
 {written.map((r,i)=><div key={r.id??r.member??'anonymous-'+i} className="review"><div className="by"><Reviewer review={r} me={me?.id} size={32} onPick={openMember}/>{r.score&&<span>給 {r.score/2} 星</span>}</div><p>{r.body}</p><Feedback review={r} own={r.member===me?.id} admin={admin} onMember={openMember} onChange={()=>R(n=>n+1)}/></div>)}{!written.length&&<p className="club-note">還沒有人寫心得。</p>}</div></>}
{admin&&<div className="row tools">{f.watched&&<button onClick={()=>show('修改觀影時間',f)}>修改觀影時間</button>}{closed&&winner?.id===f.id&&<button onClick={()=>show('加入已看片單',f)}>加入已看片單</button>}<button className="danger" disabled={busy} onClick={()=>{if(confirm('確定刪除《'+f.title+'》？電影會從一般投票與限定對決一併移除，其票數不再計入。'))act('remove',{id:f.id})}}>刪除電影</button></div>}
</div>})}
{(modal==='加入已看片單'||modal==='修改觀影時間')&&<form onSubmit={e=>{e.preventDefault();act(film.watched?'redate':'watch',{id:film.id,...Object.fromEntries(new FormData(e.currentTarget))})}}>
<h3>{film.title}</h3><label>實際觀影日期<input required name="screening" type="date" defaultValue={film.watched?taipei(film.watched).slice(0,10):round.screening||taipei(new Date().toISOString()).slice(0,10)}/></label>
<label>開始時間（台灣時間，選填）<input type="time" name="watchTime" defaultValue={film.watchTime||(!film.watched&&round.showtime)||''}/></label><button disabled={busy} className="gold">{film.watched?'儲存':'確認加入已看片單'}</button></form>}
 {modal==='我的帳號'&&<><div style={{display:'flex',alignItems:'center',gap:12,marginBottom:8}}><Avatar hash={me?.avatar} name={me?.name} size={48}/><div><p style={{margin:0}}>{me?.name} · {admin?'最高管理員':'會員'}</p><small style={{opacity:.75}}>頭像來源：{me?.hasCustomAvatar?'自訂 Gravatar 信箱':'登入信箱預設'} · <a href="https://gravatar.com/profile" target="_blank" rel="noreferrer">前往 Gravatar 更換頭像</a></small></div></div>{me?.account&&<p className="account-id">Google 帳號　{me.account}</p>}<form className="profileForm" onSubmit={e=>{e.preventDefault();act('profile',Object.fromEntries(new FormData(e.currentTarget)))}}><label>顯示名稱<input required name="name" maxLength={24} defaultValue={me?.name} autoComplete="nickname"/></label><button className="gold" disabled={busy}>儲存名稱</button></form><form className="profileForm" onSubmit={e=>{e.preventDefault();act('gravatar',Object.fromEntries(new FormData(e.currentTarget)))}}><label>自訂 Gravatar Email（選填）<input type="email" name="email" maxLength={254} placeholder="留空則使用登入信箱"/></label><div className="row"><button className="gold" disabled={busy}>儲存頭像信箱</button>{me?.hasCustomAvatar&&<button type="button" disabled={busy} onClick={()=>act('gravatar',{email:''})}>恢復使用登入信箱</button>}</div></form>{!data.googleOnly&&<button onClick={()=>show('設定密碼')}>{me?.legacy?'設定密碼':'修改密碼'}</button>}{admin&&<><h3>會員管理</h3>{users.filter(u=>u.id!==1).map(u=><div className="bar member-row" key={u.id}><div><strong>{u.name}</strong>{u.account&&<small>{u.account}</small>}</div><button onClick={()=>act('toggle',{id:u.id})}>{u.active?'停用':'啟用'}</button></div>)}</>}<button onClick={()=>act('logout')}>登出</button></>}
{modal==='設定密碼'&&!data.googleOnly&&<form className="passwordForm" onSubmit={e=>{e.preventDefault();act('change',Object.fromEntries(new FormData(e.currentTarget)))}}><p>儲存後，其他裝置會登出。</p>{!me?.legacy&&<input required name="old" type="password" autoComplete="current-password" placeholder="目前密碼" aria-label="目前密碼"/>}{newPassword}<button disabled={busy} className="gold">儲存密碼</button></form>}
{modal==='管理投票'&&<>
<div className="discord-settings"><div className="discord-switch-row"><div><strong>Discord 通知</strong><p>控制是否自動發送通知</p></div><button type="button" role="switch" aria-checked={data.discordEnabled!==false} aria-label="Discord 自動通知" className="discord-switch" disabled={busy} onClick={()=>act('discordToggle',{enabled:data.discordEnabled===false?'on':'off'})}><span/></button></div><p>目前已{data.discordEnabled===false?'停用':'啟用'} Discord 通知</p><details open><summary>已設定的通知頻道 · {(data.channels?.length??(data.linked?1:0))} 個頻道</summary>
{data.discordError&&<p role="alert">{data.discordError}</p>}
{(data.channels??(data.linked?[{id:'legacy',name:'電影會公告頻道'}]:[])).map((channel,i)=><div className="discord-channel" key={channel.id}>
 <strong>Webhook {i+1} · {channel.name}</strong>
 <div className="row"><button type="button" disabled={busy} onClick={()=>act('discordTest',{channelId:channel.id})}>測試通知</button><button type="button" disabled={busy} onClick={()=>{if(confirm('移除「'+channel.name+'」的通知設定？'))act('discordRemove',{channelId:channel.id})}}>移除頻道</button></div>
</div>)}
{(data.channels?.length??0)<6&&<form onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;if(await act('discordAdd',Object.fromEntries(new FormData(form))))form.reset()}}>
 <input name="channelName" maxLength={60} autoComplete="off" placeholder="頻道名稱（例如：電影會公告）" aria-label="頻道名稱"/>
 <input required name="hook" autoComplete="off" type="password" placeholder="Discord 頻道 Webhook 網址" aria-label="Webhook 網址"/>
 <button disabled={busy}><Plus size={16}/> 新增通知頻道</button>
</form>}</details></div>
{pending&&<><h3>平票裁決 · 請選出勝片</h3>{top.map(f=><button key={f.id} disabled={busy} onClick={()=>{if(confirm('確定由《'+f.title+'》勝出？'))act('decide',{id:f.id})}}>{f.title} · {people(f.id).length} 票</button>)}</>}
{closed&&<form onSubmit={e=>{e.preventDefault();act('schedule',Object.fromEntries(new FormData(e.currentTarget)))}}><label>放映日期<input type="date" required name="screening" defaultValue={round.screening||''}/></label><label>放映時間（台灣時間）<input type="time" name="watchTime" defaultValue={round.showtime||''}/></label><button>更新放映時間</button></form>}
{!closed&&!pending&&<form key={String(round.id)+round.deadline} className="deadline" onSubmit={e=>{
 e.preventDefault()
 const date=String(new FormData(e.currentTarget).get('end')||'')
 act(open?'deadline':'start',{ids:selected,watchTime:new FormData(e.currentTarget).get('watchTime'),screening:String(new FormData(e.currentTarget).get('screening')||''),deadline:date?date+':00+08:00':null})
}}>
{extra&&!open&&<div className="picks"><b>選擇參賽電影 · 已選 {selected.length} 部</b><p>至少選兩部，開票後片單固定。每人限投一部。</p>{pool.map(f=><label key={f.id}><input type="checkbox" checked={selected.includes(f.id)} onChange={e=>Select(e.target.checked?[...selected,f.id]:selected.filter(i=>i!==f.id))}/>{f.title}（{f.year}）</label>)}</div>}
<label>預定觀影日期<input type="date" name="screening" defaultValue={open?round.screening||'':''}/></label><label>放映時間（台灣時間）<input type="time" name="watchTime" defaultValue={open?round.showtime||'':''}/></label><label>投票結束時間（台灣時間）<input type="datetime-local" name="end" defaultValue={open?taipei(round.deadline):''}/></label>
<p>結束時間留空可手動結票。{extra||tie?'對決平票由管理員裁決。':'平票自動開啟平票對決，預設手動結票。'}</p>
<button className="gold" disabled={!pool.length||busy||(extra&&!open&&selected.length<2)}>{open?'更新日期與截止時間':extra?'開始限定對決':'發起投票'}</button>
{open&&round.deadline&&<button type="button" disabled={busy} onClick={()=>act('deadline',{deadline:null})}>取消時間限制</button>}
{open&&<p>{data.discordEnabled===false?'Discord 自動通知已停用。':'變更投票截止時間後，將自動重新發送完整 Discord 投票通知。'}</p>}
{!pool.length&&<p>請先提名至少一部電影。</p>}</form>}
{open?<>{top.length?<button disabled={busy} onClick={()=>act('close')}>{top.length>1?(single?'結票並進入裁決':'現在結票，開始平票對決'):'現在結票 · '+top[0].title}</button>:<p>尚無人投票。</p>}</>:closed?<><h3>{winner?.title}</h3><p>確認看完後將移出預選池，並保留本輪投票人。</p><button className="gold" onClick={()=>show('加入已看片單',winner)}>已看完，移到已看片單</button></>:null}
{(open||pending||closed)&&<button onClick={()=>{if(confirm('確定取消本輪？所有電影都會留在預選池。'))act('cancel')}}>取消本輪</button>}</>}

{modal==='評分與心得'&&<form className="reviewForm" onSubmit={e=>{e.preventDefault();act('review',{id:film.id,...Object.fromEntries(new FormData(e.currentTarget))})}}>
<h3>{film.title}</h3><fieldset><legend>評分</legend><label>我的評分<select name="score" defaultValue={own?.score?own.score/2:''}><option value="">不評分</option>{Array.from({length:10},(_,i)=><option key={i} value={5-i/2}>★ {5-i/2} / 5</option>)}</select></label></fieldset>
<fieldset><legend>心得</legend><label>寫下感想（會員可見）<textarea name="body" rows={6} maxLength={3000} defaultValue={own?.body} placeholder="看完這部電影，最讓你印象深刻的是什麼？"/></label></fieldset>
<label className="anonymous-choice"><input type="checkbox" name="anonymous" defaultChecked={!!own?.anonymous}/>匿名發表（其他會員無法看見你的帳號名稱）</label><button className="gold" disabled={busy}>儲存</button>{own&&<button type="button" onClick={()=>{if(confirm('刪除自己的評分與心得？'))act('erase',{id:film.id})}}>刪除我的評論</button>}</form>}
{modal==='查找電影資料'&&<p>正在查找《{film.title}》的簡介與預告…</p>}
{modal==='提名電影'&&<><form className="row" onSubmit={e=>{e.preventDefault();Retry(v=>v+1)}}><input autoFocus aria-label="搜尋電影" value={query} placeholder="輸入中文片名" maxLength={100} onChange={e=>Q(e.target.value)}/><button disabled={!query.trim()}><Search/>搜尋</button></form>{finding&&<p>正在搜尋…</p>}{list.map((f,i)=><button className="result" key={i} onClick={()=>choose(f)}>{f.poster&&<img src={f.poster} alt=""/>}<div>{f.title}　{f.year}<span>{f.summary||"簡介待補"}</span></div></button>)}{/[一-鿿]/.test(query)&&<button onClick={()=>choose({title:query.trim()})}>直接提名《{query.trim()}》</button>}</>}
{(modal==='確認提名'||modal==='編輯電影')&&<form onSubmit={e=>{e.preventDefault();act(film.id?'edit':'add',{...film,...Object.fromEntries(new FormData(e.currentTarget))})}}>
<label>片名<input required name="title" maxLength={100} defaultValue={film.title}/></label><label>導演<input name="director" maxLength={200} placeholder="可手動補上導演" defaultValue={film.director}/></label><label>年份<input name="year" pattern="[0-9]{4}" defaultValue={film.year}/></label><label>簡介<textarea rows={5} name="summary" maxLength={4000} defaultValue={film.summary}/></label><a href={film.trailer||'https://www.youtube.com/results?search_query='+encodeURIComponent((film.title||'')+' '+(film.year||'')+' 官方預告')} target="_blank" rel="noreferrer"><Play/>{film.trailer?'預覽找到的預告':'在 YouTube 搜尋預告'}</a><label>預告網址（選填，留空提供 YouTube 搜尋）<input name="trailer" type="url" defaultValue={film.trailer}/></label>
<button className="gold" disabled={busy}>儲存</button></form>}
{error&&<p role="alert">{error}</p>}</div></div>}</>}

