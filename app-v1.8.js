(()=>{'use strict';
const D=window.UTV_DATA, $=id=>document.getElementById(id), STORE='ultimate-tv-v1', now=()=>Date.now(), day=86400000;
const defaults={sources:D.sources,channels:D.channels,video:{},saved:[],history:{},resolved:{},lastSync:0,lastLive:0,tvPlans:{},tvSchedules:{},studio:{},reminders:[],settings:{min:4,spoilers:false,auto:true,perSource:8},key:''};let s;try{s={...structuredClone(defaults),...JSON.parse(localStorage.getItem(STORE)||'{}')};s.settings={...defaults.settings,...s.settings}}catch{s=structuredClone(defaults)}
// Expire API metadata rather than present outdated information as current.
for(const [id,v] of Object.entries(s.video))if(!v.checked||now()-v.checked>30*day)delete s.video[id];for(const [h,v] of Object.entries(s.resolved))if(now()-(v.checked||0)>30*day)delete s.resolved[h];
let guideHours=0,studioChannel=null,tvWide=false,route='TV Guide', cat='All', query='', busy=false, selectedChannel=null, installEvent, player=null, playerEpoch=0, queue=[], progressTimer=null, sleepTimer=null, multiSlots=['','','',''], limit=60, liveCursor=0;

/* Research Centre: independent of video cache, studio and TV schedules. */
const RESEARCH_STORE='ultimate-tv-research-v1', researchExpiry=30*day;
let researchReports={};
try{const r=JSON.parse(localStorage.getItem(RESEARCH_STORE)||'{}');if(r&&typeof r==='object'&&!Array.isArray(r))researchReports=r}catch{}
let researchChannel='all',researchDepth=100,researchBusy=false,researchStop=false,researchMessage='',researchCalls=0;
const researchKey=h=>String(h).toLowerCase();
function researchSave(){for(const k of Object.keys(researchReports))if(!researchReports[k]?.checked||now()-researchReports[k].checked>=researchExpiry)delete researchReports[k];try{localStorage.setItem(RESEARCH_STORE,JSON.stringify(researchReports));return true}catch{researchMessage+=' · Storage unavailable: export before closing.';return false}}
function researchPool(){const c=s.channels.find(c=>c.number===researchChannel);return s.sources.filter(x=>active(x)&&(!c||c.handles.some(h=>researchKey(h)===researchKey(x.handle))))}
function researchReport(h){const r=researchReports[researchKey(h)];return r&&now()-r.checked<researchExpiry?r:null}
function researchMedian(v){if(!v.length)return null;const a=[...v].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2}
function researchUK(t){const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t));return {weekday:p.find(x=>x.type==='weekday').value,hour:+p.find(x=>x.type==='hour').value}}
function researchAnalyse(rows,playlists,depth,checked){
 const published=rows.filter(v=>v.snippet?.publishedAt&&Number.isFinite(Date.parse(v.snippet.publishedAt))&&Date.parse(v.snippet.publishedAt)<=checked&&v.status?.privacyStatus==='public'&&v.contentDetails?.contentRating?.ytRating!=='ytAgeRestricted'&&!['live','upcoming'].includes(v.snippet.liveBroadcastContent));
 const dates=published.map(v=>Date.parse(v.snippet.publishedAt)).sort((a,b)=>b-a);
 const durations=[],gaps=[],dayCounts=Object.fromEntries(['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(k=>[k,0])),hourCounts=Array(24).fill(0),series={};let eligible=0,short=0,events=0;
 for(let i=1;i<dates.length;i++)gaps.push((dates[i-1]-dates[i])/86400000);
 for(const v of published){const d=duration(v.contentDetails?.duration),uk=researchUK(v.snippet.publishedAt);dayCounts[uk.weekday]++;hourCounts[uk.hour]++;if(d>0)durations.push(d);if(v.liveStreamingDetails?.actualStartTime)events++;
 const reg=v.contentDetails?.regionRestriction;const ok=v.status.embeddable===true&&(!reg?.allowed||reg.allowed.includes('GB'))&&!reg?.blocked?.includes('GB');if(ok&&d>0){eligible++;if(d<240)short++}
 const m=String(v.snippet.title||'').match(/^(.{3,65}?)[\s:|–—-]+(?:episode\s*|ep\.?\s*|part\s*|#)\d+\b/i);if(m){const name=m[1].trim();series[name]=(series[name]||0)+1}}
 const medianGap=researchMedian(gaps),last=dates.length?dates[0]:null,age=last===null?null:Math.floor((checked-last)/86400000);
 const ranked=Object.entries(dayCounts).sort((a,b)=>b[1]-a[1]);const peakDay=dates.length>=8&&ranked[0][1]/dates.length>=0.35&&ranked[0][1]>ranked[1][1]?ranked[0][0]:null;
 const peakHour=dates.length>=8?hourCounts.indexOf(Math.max(...hourCounts)):null;
 const pattern=age===null?'Insufficient data':age>180?'Archive candidate':age>90?'Dormant candidate':dates.length<5?'Insufficient data':medianGap<=2?'Frequent':medianGap<=10?'Regular':medianGap<=35?'Occasional':'Irregular';
 const candidate=peakDay?peakDay+' '+String(Math.max(19,Math.min(22,(peakHour??19)+1))).padStart(2,'0')+':00 UK (editorial suggestion; rerun if no premiere)':'Flexible slot / manual review';
 return {checked,depth,sampled:rows.length,publicCompleted:published.length,eligible,short,events,lastUpload:last===null?null:new Date(last).toISOString(),daysSinceUpload:age,medianDuration:researchMedian(durations),medianGap,dayCounts,hourCounts,peakDay,peakHour,pattern,candidate,series:Object.entries(series).filter(x=>x[1]>=2).sort((a,b)=>b[1]-a[1]).slice(0,10),playlists:playlists.slice(0,25).map(x=>({title:String(x.snippet?.title||'').slice(0,160),items:x.contentDetails?.itemCount??null})),oldestUpload:dates.length?new Date(dates[dates.length-1]).toISOString():null};
}
async function researchApi(path,params){if(!s.key)throw Error('Connect your YouTube API key in Settings.');const u=new URL('https://www.googleapis.com/youtube/v3/'+path);for(const [k,v] of Object.entries({...params,key:s.key}))u.searchParams.set(k,v);researchCalls++;const r=await fetch(u,{signal:AbortSignal.timeout(20000)}),j=await r.json();if(!r.ok)throw Error(j.error?.message||'API request failed ('+r.status+')');return j}
async function researchOne(x,depth){
 const c=(await researchApi('channels',{part:'id,contentDetails',forHandle:x.handle})).items?.[0];if(!c?.contentDetails?.relatedPlaylists?.uploads)throw Error('Channel handle not found or upload playlist unavailable');
 let ids=[],token=null,pages=0;do{pages++;if(researchStop)throw Error('Scan stopped');const j=await researchApi('playlistItems',{part:'contentDetails',playlistId:c.contentDetails.relatedPlaylists.uploads,maxResults:Math.min(50,depth-ids.length),...(token?{pageToken:token}:{})});ids.push(...(j.items||[]).map(i=>i.contentDetails?.videoId).filter(validId));token=j.nextPageToken; }while(token&&ids.length<depth&&pages<Math.ceil(depth/50));
 ids=[...new Set(ids)].slice(0,depth);let rows=[];for(let i=0;i<ids.length;i+=50){if(researchStop)throw Error('Scan stopped');const j=await researchApi('videos',{part:'snippet,contentDetails,status,liveStreamingDetails',id:ids.slice(i,i+50).join(',')});rows.push(...(j.items||[]))}
 if(researchStop)throw Error('Scan stopped');let playlists=[],playlistError='';try{const j=await researchApi('playlists',{part:'snippet,contentDetails',channelId:c.id,maxResults:25});playlists=j.items||[]}catch(e){playlistError=e.message}
 return {...researchAnalyse(rows,playlists,depth,now()),requestedIds:ids.length,playlistError,handle:x.handle,name:x.name};
}
function researchUI(){
 const pool=researchPool(),done=pool.filter(x=>researchReport(x.handle)&&!researchReport(x.handle).error).length,missing=pool.length-done,disabled=busy?' disabled':'';
 return heading('Research Centre','Analyse public upload patterns without changing the TV guide, video library or programming rules.')+
 '<div class="panel"><h2>Creator audit</h2><p>Scan one channel first, or the entire active subscription list. Reports stay on this device for up to 30 days. Only aggregate findings and playlist titles are exported; no API key.</p><div class="field"><label>Network or channel</label><select id="researchchannel"'+disabled+'><option value="all">All active creators</option>'+s.channels.map(c=>'<option value="'+esc(c.number)+'"'+(researchChannel===c.number?' selected':'')+'>'+esc(c.number+' · '+c.name)+'</option>').join('')+'</select></div><div class="field"><label>Recent uploads per creator</label><select id="researchdepth"'+disabled+'>'+[25,50,100].map(n=>'<option value="'+n+'"'+(researchDepth===n?' selected':'')+'>'+n+'</option>').join('')+'</select></div><p><b>'+done+' / '+pool.length+' complete</b> · '+missing+' missing or failed · up to '+(pool.length*(2+2*Math.ceil(researchDepth/50)))+' API requests for a full scan (estimate).</p><div class="actions"><button data-act="researchmissing"'+disabled+'>Scan missing / retry errors</button><button class="secondary" data-act="researchall"'+disabled+'>Rescan selection</button><button class="secondary" data-act="researchstop"'+(!researchBusy?' disabled':'')+'>Stop after current request</button><button class="secondary" data-act="researchexport">Export report JSON</button></div><p role="status">'+esc(researchMessage||'Ready. Connect the API key in Settings if needed.')+'</p></div>'+
 '<div class="panel"><h2>Results</h2><p>Patterns are estimates based on recent public completed uploads, not promised release times. Eligibility checks embedding, GB region and known age restrictions; actual playback and content suitability still need review. Short-form count means under four minutes, not a Shorts detector. Playlist list is a sample, not a verified series order.</p>'+pool.map(x=>{const r=researchReport(x.handle);return '<details style="padding:12px 0;border-bottom:1px solid #344054"><summary><b>'+esc(x.name)+'</b> · '+esc(!r?'Not scanned':r.error?'Error — retry':r.pattern+' · '+r.eligible+' eligible / '+r.sampled+' sampled')+'</summary>'+(!r?'<p>Awaiting scan.</p>':r.error?'<p>'+esc(r.error)+'</p>':'<p>Latest public upload: '+esc(r.lastUpload?date(r.lastUpload):'Unknown')+' · Median duration: '+esc(r.medianDuration===null?'Unknown':fmt(Math.round(r.medianDuration)))+' · Median gap: '+esc(r.medianGap===null?'Unknown':r.medianGap.toFixed(1)+' days')+'</p><p>Sample: '+r.requestedIds+' upload IDs, '+r.sampled+' returned, '+r.publicCompleted+' public completed, '+r.eligible+' eligible, '+r.short+' short, '+r.events+' past broadcasts in sample.</p><p><b>Proposed slot:</b> '+esc(r.candidate)+'</p><p>Upload days (UK): '+Object.entries(r.dayCounts).map(([k,v])=>k+' '+v).join(' · ')+'</p><p>Top hour (UK): '+esc(r.peakHour===null?'Insufficient sample':String(r.peakHour).padStart(2,'0')+':00')+' · '+esc(r.peakDay||'No clear dominant day')+'</p><p>Possible numbered series: '+esc(r.series.map(x=>x[0]+' ('+x[1]+')').join(', ')||'None detected')+'</p><p>Public playlists: '+esc(r.playlists.map(x=>x.title+' ('+(x.items??'?')+')').join(' · ')||'None returned')+'</p>'+(r.playlistError?'<p>Playlist scan: '+esc(r.playlistError)+'</p>':'')+'<small>Checked '+esc(date(r.checked))+'</small>')+'</details>'}).join('')+(pool.length?'':'<p>Import your subscriptions first.</p>')+'</div>';
}
async function researchRun(onlyMissing){
 if(busy)return;if(!s.key){notice('Connect the YouTube API in Settings first.');return}
 const pool=researchPool().filter(x=>!onlyMissing||!researchReport(x.handle)||researchReport(x.handle).error||researchReport(x.handle).depth<researchDepth).map(x=>({...x})),depth=researchDepth;
 if(!pool.length){researchMessage='No missing reports at this depth.';render();return}
 busy=researchBusy=true;researchStop=false;researchCalls=0;let success=0,failed=0;const update=()=>{if(route==='Research Centre')render()};
 try{for(let i=0;i<pool.length&&!researchStop;i++){const x=pool[i];researchMessage='Scanning '+(i+1)+' / '+pool.length+': '+x.name+' · '+researchCalls+' requests';update();try{const r=await researchOne(x,depth);researchReports[researchKey(x.handle)]=r;success++}catch(e){if(researchStop)break;failed++;if(!researchReport(x.handle)||researchReport(x.handle).error)researchReports[researchKey(x.handle)]={handle:x.handle,name:x.name,checked:now(),depth,error:e.message};if(/quota|rateLimit|API.key|referer|forbidden|not been used|disabled|403/i.test(e.message)){researchStop=true;researchMessage='API stopped: '+e.message}}researchSave();update()}}
 finally{const stopped=researchStop;const reason=researchMessage.startsWith('API stopped:')?' · '+researchMessage:'';busy=researchBusy=false;researchMessage=(stopped?'Stopped':'Finished')+': '+success+' complete, '+failed+' failed · '+researchCalls+' requests'+reason;researchSave();render()}
}
function researchExport(){const reports=researchPool().map(x=>researchReport(x.handle)).filter(Boolean);const d={schema:'ultimate-tv-research-v1',exportedAt:new Date().toISOString(),timezone:'Europe/London',scope:researchChannel,depth:researchDepth,creators:researchPool().map(x=>({handle:x.handle,name:x.name,channels:s.channels.filter(c=>c.handles.some(h=>researchKey(h)===researchKey(x.handle))).map(c=>({number:c.number,name:c.name}))})),reports};const url=URL.createObjectURL(new Blob([JSON.stringify(d,null,2)],{type:'application/json'}));const el=document.createElement('a');el.href=url;el.download='Ultimate-TV-Research-'+researchChannel+'.json';el.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}

const nav=[['TV Guide','▤'],['Sources','☷'],['Settings','⚙']];
const save=()=>{try{localStorage.setItem(STORE,JSON.stringify(s))}catch(e){notice('Storage is full or unavailable; changes may not survive reload.')}};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const validId=x=>/^[A-Za-z0-9_-]{11}$/.test(x||'');const source=h=>s.sources.find(x=>x.handle.toLowerCase()===String(h).toLowerCase());const active=x=>x&&['standard','priority','occasional','family'].includes(x.status);const link=id=>'https://www.youtube.com/watch?v='+encodeURIComponent(id);const creatorLink=(h,tab='videos')=>'https://www.youtube.com/@'+encodeURIComponent(h)+'/'+tab;
function notice(t=''){$('notice').textContent=t}function fmt(n){if(!n)return '—';return n>=3600?Math.floor(n/3600)+'h '+Math.floor(n%3600/60)+'m':Math.floor(n/60)+'m '+(n<60?n%60+'s':'')}
const date=t=>new Date(t).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}), clock=t=>new Date(t).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
function duration(x){let m=String(x||'').match(/^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);return m? (+m[1]||0)*86400+(+m[2]||0)*3600+(+m[3]||0)*60+(+m[4]||0):0}
function all(){const starter=D.seed.filter(v=>!s.video[v.id]).map(v=>({...v,source:'starter',state:'unknown'}));return [...Object.values(s.video),...starter].filter(v=>active(source(v.handle))&&validId(v.id));}
function feed({family=false,live=false,allStates=false}={}){return all().filter(v=>(source(v.handle).status==='family')===family).filter(v=>allStates|| (live?['live','upcoming'].includes(v.state):!['live','upcoming'].includes(v.state))).filter(v=>v.state==='live'||v.state==='upcoming'||v.source==='starter'||v.duration>=s.settings.min*60).sort((a,b)=>(source(b.handle).status==='priority')-(source(a.handle).status==='priority')||String(b.published||'').localeCompare(String(a.published||'')));}
function title(v){return s.settings.spoilers&&['Football','Wrestling','Sports'].includes(source(v.handle)?.category)?'Sports video · spoiler protection':v.title||'YouTube video'}
function card(v){let x=source(v.handle),hide=s.settings.spoilers&&['Football','Wrestling','Sports'].includes(x?.category);return `<article class="video"><div class="thumb">${hide?'SPOILER PROTECTED':`<img loading="lazy" src="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" alt="">`}<span class="tag ${v.state==='live'?'live':''}">${v.state==='live'?'LIVE · last check':v.state==='upcoming'?'UPCOMING':v.source==='starter'?'STARTER LINK':fmt(v.duration)}</span></div><div class="info"><h3>${esc(title(v))}</h3><p>${esc(x?.name||v.handle)}${v.scheduled?' · '+esc(date(v.scheduled)):''}</p><div class="actions"><button data-act="watch" data-id="${v.id}">▶ Watch</button><button class="secondary" data-act="save" data-id="${v.id}">${s.saved.includes(v.id)?'✓ Saved':'+ List'}</button></div></div></article>`}
function cards(v,empty='Nothing here yet. Refresh your sources in Settings to discover videos.'){return v.length?`<div class="grid">${v.slice(0,limit).map(card).join('')}</div>${v.length>limit?'<button class="secondary" data-act="more" style="margin-top:12px">Show more</button>':''}`:`<div class="empty">${esc(empty)}</div>`}
const heading=(t,desc)=>`<div class="eyebrow">Ultimate TV / ${esc(route)}</div><h1>${esc(t)}</h1><p>${esc(desc)}</p>`;
function station(c){let vs=channelVideos(c);return `<button class="station" data-act="station" data-id="${esc(c.number)}"><span class="number">CH ${esc(c.number)}</span><strong>${esc(c.name)}</strong><small>${c.handles.length} sources · ${vs.length} videos</small></button>`}
function channelVideos(c){return feed({family:c.category==='Family'}).filter(v=>c.handles.includes(v.handle))}
function playableChannelVideos(c){return c?channelVideos(c).filter(v=>v.embeddable&&v.source==='api'&&!['live','upcoming'].includes(v.state)):[]}
function tvDay(t){const d=new Date(t);d.setHours(0,0,0,0);return d.getTime()}
function nextTVDay(t){const d=new Date(tvDay(t));d.setDate(d.getDate()+1);return d.getTime()}
function tvConfig(c){const x=s.studio?.[String(c.number)]||{};return {order:['newest','oldest','mixed'].includes(x.order)?x.order:'newest',rules:Array.isArray(x.rules)?x.rules:[]}}
function ruleApplies(r,t){
  const d=new Date(t),day=d.getDay(),m=d.getHours()*60+d.getMinutes();
  const matchDay=x=>r.days==='all'||(r.days==='weekdays'&&x>=1&&x<=5)||(r.days==='weekends'&&(x===0||x===6))||String(x)===r.days;
  if(r.from===r.to)return matchDay(day);
  if(r.from<r.to)return matchDay(day)&&m>=r.from&&m<r.to;
  return (m>=r.from&&matchDay(day))||(m<r.to&&matchDay((day+6)%7));
}
function orderedVideos(vs,order,seed){
  const hash=x=>{let h=2166136261;for(const c of String(seed)+x)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0};
  const out=[...vs];
  if(order==='oldest')out.sort((a,b)=>String(a.published||'').localeCompare(String(b.published||''))||a.id.localeCompare(b.id));
  if(order==='mixed')out.sort((a,b)=>hash(a.id)-hash(b.id)||a.id.localeCompare(b.id));
  return out;
}
function makeTVPlan(vs,config,anchor){
  const finish=nextTVDay(anchor),base=orderedVideos(vs,config.order,anchor),items=[],cursors={};let t=anchor,previous='';
  if(!base.length)return {anchor,finish,items};
  while(t<finish&&items.length<3000){
    const r=config.rules.find(x=>ruleApplies(x,t));
    const selected=r?base.filter(v=>(!r.handle||String(v.handle).toLowerCase()===String(r.handle).toLowerCase())&&(!r.keyword||String(v.title||'').toLowerCase().includes(r.keyword.toLowerCase()))):base;
    const pool=selected.length?selected:base,key=selected.length&&r?'r'+config.rules.indexOf(r):'base';
    let i=(cursors[key]||0)%pool.length;if(pool.length>1&&pool[i].id===previous)i=(i+1)%pool.length;
    const v=pool[i];cursors[key]=i+1;const end=Math.min(finish,t+v.duration*1000);
    items.push({id:v.id,duration:v.duration,start:t,end,block:selected.length&&r?r.name:''});previous=v.id;t=end;
  }
  return {anchor,finish,items};
}
function tvPlan(c,t=now()){
  const anchor=tvDay(t),config=tvConfig(c),vs=playableChannelVideos(c).filter(v=>Number.isFinite(v.duration)&&v.duration>=30),byId=new Map(vs.map(v=>[v.id,v]));
  const signature=JSON.stringify([c.category,c.handles,config]),key=String(c.number)+':'+anchor;
  s.tvSchedules=s.tvSchedules||{};const old=s.tvSchedules[key];
  if(old&&old.signature===signature&&old.items.length&&old.items.every(x=>byId.has(x.id)&&byId.get(x.id).duration===x.duration))return old;
  const plan={...makeTVPlan(vs,config,anchor),signature};
  if(plan.items.length){for(const k of Object.keys(s.tvSchedules))if(s.tvSchedules[k].anchor<tvDay(now())-day||s.tvSchedules[k].anchor>now()+3*day)delete s.tvSchedules[k];s.tvSchedules[key]=plan;save()}
  return plan;
}
function tvPosition(plan,t){
  const index=plan.items.findIndex(x=>t>=x.start&&t<x.end);if(index<0)return null;
  const x=plan.items[index];return {...x,index,offset:Math.max(0,Math.floor((t-x.start)/1000))};
}
function tvBlocks(plan,t,count=4){const first=tvPosition(plan,t);return first?plan.items.slice(first.index,first.index+count):[]}
function windowBlocks(c,from,to){let out=[],t=from;while(t<to){const plan=tvPlan(c,t);out.push(...plan.items.filter(x=>x.end>from&&x.start<to));const n=nextTVDay(t);if(n<=t)break;t=n}return out}
function tvChannels(c){return s.channels.filter(x=>(x.category==='Family')===(c?.category==='Family')&&playableChannelVideos(x).some(v=>v.duration>=30)).sort((a,b)=>+a.number-+b.number)}
function getTVQueue(c,chosenPlan,chosen){
  const order=[],seen=new Set();for(const x of chosenPlan.items.slice(chosen.index)){if(seen.has(x.id)||order.length>=50)break;order.push(x.id);seen.add(x.id)}
  return {order,offset:chosen.offset,scheduledStart:chosen.start,nextStart:chosenPlan.items[chosen.index+order.length]?.start||chosenPlan.finish};
}
function tuneTV(number,programme=null){
  const c=s.channels.find(x=>String(x.number)===String(number));if(!c)return;
  const t=now(),plan=tvPlan(c,t),current=tvPosition(plan,t);
  if(!current){notice('No playable programmes for this channel yet. Sync your library (videos at least 30 seconds).');return}
  let chosen=current,chosenPlan=plan;
  if(programme&&Number.isFinite(programme.start)&&programme.start>t){
    const future=tvPlan(c,programme.start),match=tvPosition(future,programme.start);
    if(match&&match.id===programme.id&&match.start===programme.start){chosen={...match,offset:0};chosenPlan=future}
  }
  const q=getTVQueue(c,chosenPlan,chosen);if(!q.order.length)return;
  route='My Channels';selectedChannel=c.number;
  watchNativeChannel(q.order[0],q.order.slice(1),{channel:c.number,offset:q.offset,scheduledStart:q.scheduledStart,continuous:!programme||programme.start<=t,nextStart:q.nextStart});
}
function changeTV(number,direction){
  const c=s.channels.find(x=>String(x.number)===String(number)),channels=tvChannels(c),i=channels.findIndex(x=>String(x.number)===String(number));
  if(channels.length<2||i<0)return;tuneTV(channels[(i+direction+channels.length)%channels.length].number);
}
function tvRemote(number){
  const c=s.channels.find(x=>String(x.number)===String(number));if(!c)return '';
  const channels=tvChannels(c),disabled=channels.length<2?' disabled':'';
  return '<div class="tvremote" aria-label="Channel remote"><strong>TV REMOTE · CH '+esc(number)+'</strong><div class="toolbar"><button data-act="channelprev" data-id="'+esc(number)+'"'+disabled+'>‹ CH −</button><select id="channelpick" aria-label="Change channel">'+channels.map(x=>'<option value="'+esc(x.number)+'"'+(String(x.number)===String(number)?' selected':'')+'>'+esc(x.number+' · '+x.name)+'</option>').join('')+'</select><button data-act="channelnext" data-id="'+esc(number)+'"'+disabled+'>CH + ›</button><button class="secondary" data-act="tvwide">'+(tvWide?'Exit TV mode':'⛶ TV mode')+'</button><button class="secondary" data-act="tvrestart">Start over</button></div><details class="quickguide"><summary>Quick channel guide</summary>'+channels.map(x=>{const p=tvPosition(tvPlan(x,now()),now()),v=p&&s.video[p.id];return '<button class="ghost" data-act="tune" data-id="'+esc(x.number)+'"><b>'+esc(x.number+' · '+x.name)+'</b><small>'+esc(v?title(v):'No programme')+'</small></button>'}).join('')+'</details></div>';
}
function invalidateTV(number){for(const k of Object.keys(s.tvSchedules||{}))if(k.startsWith(String(number)+':'))delete s.tvSchedules[k]}
function setTVWide(on){tvWide=on;$('modal').classList.toggle('tvwide',on);const b=$('modalbody').querySelector('[data-act="tvwide"]');if(b)b.textContent=on?'Exit TV mode':'⛶ TV mode'}
function addReminder(channel,id,start){if(!Number.isFinite(start)||start<=now()){notice('That programme has already started.');return}const c=s.channels.find(x=>String(x.number)===String(channel)),v=s.video[id];if(!c||!v)return;s.reminders=s.reminders||[];const key=channel+':'+id+':'+start;if(s.reminders.some(x=>x.key===key)){s.reminders=s.reminders.filter(x=>x.key!==key);notice('Reminder removed.')}else{s.reminders.push({key,channel:String(channel),id,start});notice('Reminder set for '+clock(start)+'. Keep Ultimate TV open to receive it.')}save();render()}
function checkReminders(){const t=now(),due=(s.reminders||[]).filter(r=>r.start<=t);if(!due.length)return;s.reminders=s.reminders.filter(r=>r.start>t);save();const messages=due.filter(r=>t-r.start<15*60000).map(r=>{const c=s.channels.find(x=>String(x.number)===r.channel),v=s.video[r.id];return c&&v?'Now starting: '+title(v)+' on '+c.name:''}).filter(Boolean);if(messages.length){notice(messages.join(' · '));const el=$('tvreminder');if(el){el.textContent=messages.join(' · ');el.hidden=false}}}
function watchSelection(id){
  const c=route==='My Channels'&&s.channels.find(x=>String(x.number)===String(selectedChannel)),vs=playableChannelVideos(c),i=vs.findIndex(v=>v.id===id);
  if(i<0){watch(id);return}const p=tvPosition(tvPlan(c,now()),now());
  if(p&&p.id===id){tuneTV(c.number);return}
  watchNativeChannel(id,vs.slice(i+1).concat(vs.slice(0,i)).map(v=>v.id),{channel:c.number,offset:0});
}
function home(){let f=feed(),l=feed({live:true});return `<div class="hero"><div class="eyebrow">Your subscriptions. Your schedule.</div><h1>What are we watching?</h1><p>Explore your personalised network, catch up with creators and tune into public streams. ${s.lastSync?'Last library sync: '+esc(date(s.lastSync)):'Connect the free YouTube Data API to populate your library automatically.'}</p><div class="actions"><button data-act="go" data-id="TV Guide">Browse TV guide</button><button class="secondary" data-act="go" data-id="Sources">Import your sources</button><button class="secondary" data-act="${s.key?'refresh':'go'}" data-id="Settings">${s.key?'Refresh library':'Connect YouTube'}</button></div></div><div class="stats"><div class="stat"><strong>${s.sources.length}</strong><small>Imported creators</small></div><div class="stat"><strong>${s.channels.length}</strong><small>Custom channels</small></div><div class="stat"><strong>${f.length}</strong><small>Available titles</small></div><div class="stat"><strong>${l.filter(v=>v.state==='live').length}</strong><small>Live at last check</small></div></div>${l.length?'<h2>Live & upcoming</h2>'+cards(l.slice(0,8)):''}<h2>${s.lastSync?'Fresh from your subscriptions':'Starter picks · open on YouTube'}</h2>${cards(f.slice(0,12))}<h2>Your network</h2><div class="network">${s.channels.filter(c=>c.category!=='Family').map(station).join('')}</div>`}
function browse(){let fam=route==='Family', f=feed({family:fam});if(route==='Sports')f=f.filter(v=>['Football','Wrestling','Sports'].includes(source(v.handle)?.category));if(route==='Podcasts')f=f.filter(v=>v.duration>=1200&&(/podcast|interview|episode|discussion|review|watchalong/i.test(v.title)||['SteveAndLarson','InsideTheRopes','WrestleTalk','Cultaholic','KevinSmith'].includes(v.handle)));if(cat!=='All')f=f.filter(v=>source(v.handle)?.category===cat);if(query)f=f.filter(v=>(title(v)+' '+source(v.handle)?.name).toLowerCase().includes(query.toLowerCase()));let cats=[...new Set(feed({family:fam}).map(v=>source(v.handle)?.category))].filter(Boolean);return heading(route,route==='Podcasts'?'Long-form episodes and interviews, with visible video playback.':'Browse public uploads from your selected creators.')+`<div class="toolbar"><input id="search" placeholder="Filter videos or creators" value="${esc(query)}"><select id="category">${['All',...cats].map(x=>`<option ${x===cat?'selected':''}>${esc(x)}</option>`).join('')}</select><button class="secondary" data-act="filter">Filter</button></div>${cards(f)}`}
function guide(){
  const t=now();
  if(selectedChannel){const c=s.channels.find(x=>String(x.number)===String(selectedChannel));if(c){
    const p=tvPosition(tvPlan(c,t),t),v=p&&s.video[p.id];
    return '<button class="ghost" data-act="backguide">← All channels</button>'+heading(c.number+' · '+c.name,'Tune in at the scheduled position or choose a programme from the library.')+'<div class="actions"><button data-act="tune" data-id="'+esc(c.number)+'">▶ Tune in now</button><button class="secondary" data-act="studioopen" data-id="'+esc(c.number)+'">Channel Studio</button><button class="secondary" data-act="editstation" data-id="'+esc(c.number)+'">Edit channel</button></div>'+(v?'<div class="panel"><strong>ON NOW · '+clock(p.start)+'–'+clock(p.end)+'</strong><p>'+esc(title(v))+' · '+fmt(p.offset)+' elapsed</p><button data-act="tune" data-id="'+esc(c.number)+'">▶ Watch from current time</button></div>':'')+'<h2>Programme library</h2>'+cards(channelVideos(c));
  }}
  const from=Math.floor(t/1800000)*1800000+guideHours*3600000,to=from+7200000;
  const markers=Array.from({length:4},(_,i)=>'<span>'+clock(from+i*1800000)+'</span>').join('');
  const reminderKeys=new Set((s.reminders||[]).map(r=>r.key));
  return heading('24-hour TV guide','Two-hour windows · browse the next 24 hours. Personal schedules, not real live broadcasts.')+'<div class="toolbar"><button data-act="guideprev" '+(guideHours===0?'disabled':'')+'>‹ 2h</button><button class="secondary" data-act="guidenow">Now</button><button data-act="guidenext" '+(guideHours>=22?'disabled':'')+'>2h ›</button><span class="pill">'+esc(date(from))+' – '+clock(to)+'</span><button class="secondary" data-act="newstation">+ Channel</button></div><div class="guide epg"><div class="guide-row epg-axis"><div class="guide-name">CHANNEL</div><div class="epg-markers">'+markers+'</div></div>'+s.channels.filter(c=>c.category!=='Family').map(c=>{
    const blocks=windowBlocks(c,from,to);
    return '<div class="guide-row"><div class="guide-name"><small>CH '+esc(c.number)+'</small><button class="ghost" data-act="tune" data-id="'+esc(c.number)+'">'+esc(c.name)+'</button><button class="ghost" data-act="station" data-id="'+esc(c.number)+'">Library ›</button></div><div class="epg-track">'+(blocks.length?blocks.map(b=>{
      const v=s.video[b.id];if(!v)return '';const left=(Math.max(b.start,from)-from)/(to-from)*100,width=(Math.min(b.end,to)-Math.max(b.start,from))/(to-from)*100,on=b.start<=t&&t<b.end,pct=on?100*(t-b.start)/(b.end-b.start):0,key=c.number+':'+b.id+':'+b.start,reminded=reminderKeys.has(key);
      return '<div class="epg-block'+(on?' onnow':'')+'" style="left:'+left+'%;width:'+width+'%"><button class="programme" data-act="tvprogramme" data-channel="'+esc(c.number)+'" data-id="'+esc(b.id)+'" data-start="'+b.start+'" title="'+esc(title(v))+'"><small>'+(on?'ON NOW · ':'')+clock(b.start)+'–'+clock(b.end)+'</small>'+esc(title(v))+(b.block?'<small>'+esc(b.block)+'</small>':'')+(on?'<span class="epg-progress"><i style="width:'+pct+'%"></i></span>':'')+'</button>'+(b.start>t&&width>=9?'<button class="epg-remind" data-act="remind" data-channel="'+esc(c.number)+'" data-id="'+esc(b.id)+'" data-start="'+b.start+'" aria-label="'+(reminded?'Remove reminder':'Set reminder')+'">'+(reminded?'✓':'♧')+'</button>':'')+'</div>';
    }).join(''):'<span class="muted">Awaiting playable videos · sync library</span>')+'</div></div>';
  }).join('')+'</div><h2>Programme reminders</h2>'+((s.reminders||[]).length?(s.reminders||[]).map(r=>'<div class="reminderrow"><span>'+esc(date(r.start))+' · CH '+esc(r.channel)+' · '+esc(s.video[r.id]?title(s.video[r.id]):'Programme')+'</span><button class="ghost" data-act="remindremove" data-id="'+esc(r.key)+'">Remove</button></div>').join(''):'<p>No reminders set. Select the bell on a future programme. Reminders work while the app is open.</p>');
}
function minuteLabel(n){return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')}
function dayLabel(x){return ({all:'Every day',weekdays:'Weekdays',weekends:'Weekends','0':'Sunday','1':'Monday','2':'Tuesday','3':'Wednesday','4':'Thursday','5':'Friday','6':'Saturday'})[x]||'Every day'}
function studio(){
  const channels=s.channels.filter(c=>c.category!=='Family').sort((a,b)=>+a.number-+b.number);
  if(!channels.length)return heading('Channel Studio','Import your channels to begin.');
  const c=channels.find(c=>String(c.number)===String(studioChannel))||channels[0];studioChannel=String(c.number);const cfg=tvConfig(c);
  const options=(values,selected)=>values.map(([value,label])=>'<option value="'+esc(value)+'"'+(String(value)===String(selected)?' selected':'')+'>'+esc(label)+'</option>').join('');
  return heading('Channel Studio','Create time-based programming blocks. Rules are checked when each programme starts; an existing video is not cut short just because a block begins.')+'<div class="panel"><label>Channel <select id="studiochannel">'+options(channels.map(x=>[x.number,x.number+' · '+x.name]),c.number)+'</select></label><div class="field"><label>Default programme order</label><select id="studioorder">'+options([['newest','Newest first'],['oldest','Oldest first'],['mixed','Daily mixed rotation']],cfg.order)+'</select><button data-act="studiosaveorder">Save order</button></div><p>'+playableChannelVideos(c).length+' playable videos. Rules use only cached, permitted videos from this channel. If a rule has no matches, normal programming fills the gap.</p></div><h2>Programming blocks</h2><div class="panel">'+(cfg.rules.length?cfg.rules.map((r,i)=>'<div class="reminderrow"><span><b>'+esc(r.name)+'</b><br>'+dayLabel(r.days)+' · '+minuteLabel(r.from)+'–'+minuteLabel(r.to)+' · '+esc(r.handle?'@'+r.handle:'All creators')+(r.keyword?' · '+esc(r.keyword):'')+'</span><div class="actions"><button class="ghost" data-act="ruleup" data-id="'+i+'" '+(i===0?'disabled':'')+'>↑</button><button class="ghost" data-act="ruledel" data-id="'+i+'">Delete</button></div></div>').join(''):'<p>No custom blocks yet.</p>')+'<small>Top matching rule wins. Equal start/end times mean all day. Overnight blocks continue into the following day.</small></div><div class="panel"><h2>Add programming block</h2><div class="field"><label>Block name</label><input id="rname" maxlength="60" placeholder="e.g. Saturday highlights"><label>Day</label><select id="rdays">'+options(['all','weekdays','weekends','0','1','2','3','4','5','6'].map(x=>[x,dayLabel(x)]),'weekends')+'</select><label>Starts</label><input type="time" id="rfrom" value="18:00"><label>Ends</label><input type="time" id="rto" value="22:00"><label>Creator</label><select id="rhandle">'+options([['','All creators'],...c.handles.map(h=>[h,source(h)?.name||h])],'')+'</select><label>Title contains (optional)</label><input id="rkeyword" maxlength="80" placeholder="e.g. highlights"><button data-act="ruleadd">Add block</button></div></div><button data-act="tune" data-id="'+esc(c.number)+'">▶ Preview channel</button>';
}
function studioChange(fn){const c=s.channels.find(x=>String(x.number)===String(studioChannel));if(!c||c.category==='Family')return;const cfg=tvConfig(c);fn(cfg);s.studio=s.studio||{};s.studio[String(c.number)]=cfg;invalidateTV(c.number);save();render();notice('Channel schedule updated.')}
function addRule(){const name=$('rname').value.trim(),days=$('rdays').value,handle=$('rhandle').value,keyword=$('rkeyword').value.trim(),parse=v=>/^\d{2}:\d{2}$/.test(v)?Number(v.slice(0,2))*60+Number(v.slice(3)):NaN,from=parse($('rfrom').value),to=parse($('rto').value);if(!name||!Number.isFinite(from)||!Number.isFinite(to)||from<0||to<0||from>1439||to>1439){notice('Enter a block name and valid times.');return}if(tvConfig(s.channels.find(c=>String(c.number)===String(studioChannel))).rules.length>=12){notice('Maximum 12 blocks per channel.');return}studioChange(cfg=>cfg.rules.push({name,days,from,to,handle,keyword}))}
function live(){let f=feed({live:true});return heading('Live & upcoming','Actual YouTube broadcast statuses at the last successful check; not guaranteed to be live now.')+`<div class="toolbar"><button data-act="checklive">Check live sources</button><span class="muted">${s.lastLive?'Last check '+esc(date(s.lastLive)):'No live check yet'}</span></div><h2>Live at last check</h2>${cards(f.filter(v=>v.state==='live'),'No confirmed live broadcasts in the checked sources.')}<h2>Coming up</h2>${cards(f.filter(v=>v.state==='upcoming'),'No upcoming streams found in the checked sources.')}<h2>Live-capable creators</h2><div class="network">${s.sources.filter(x=>x.live&&active(x)).map(x=>`<a class="station" href="${creatorLink(x.handle,'streams')}" target="_blank" rel="noopener"><strong>${esc(x.name)}</strong><small>Open YouTube streams ↗</small></a>`).join('')}</div>`}
function library(){let a=all();return heading('My library','Saved videos and playback progress, stored on this device.')+`<div class="toolbar"><input id="addurl" placeholder="Paste a YouTube video URL"><button data-act="addvideo">Add video</button></div><h2>Continue watching</h2>${cards(a.filter(v=>s.history[v.id]?.time>0).sort((a,b)=>s.history[b.id].at-s.history[a.id].at),'No playback progress recorded yet.')}<h2>Watchlist</h2>${cards(a.filter(v=>s.saved.includes(v.id)),'Your watchlist is empty.')}<h2>Catch up · last seven days</h2>${cards(feed().filter(v=>now()-new Date(v.published).getTime()<7*day),'No recent uploads cached yet.')}`}
function sources(){return heading('Your sources','Manage all imported subscriptions. Changes only affect this app.')+`<div class="toolbar"><input id="sourceq" value="${esc(query)}" placeholder="Find creator or category"><button data-act="filter">Filter</button><button class="secondary" data-act="addsource">+ Add creator</button><button class="secondary" data-act="import">Import subscriptions</button><input type="file" id="importfile" accept=".json,application/json" hidden></div><div class="panel">${s.sources.filter(x=>(x.name+' '+x.handle+' '+x.category).toLowerCase().includes(query.toLowerCase())).map(x=>`<div class="source"><div><strong>${esc(x.name)}</strong><small>@${esc(x.handle)}</small></div><span class="muted">${esc(x.category)}</span><select data-source="${esc(x.handle)}" aria-label="${esc(x.name)} priority">${['priority','standard','occasional','family','review','hidden'].map(v=>`<option ${v===x.status?'selected':''}>${v}</option>`).join('')}</select><div><label><input type="checkbox" data-live="${esc(x.handle)}" ${x.live?'checked':''}> Live scan</label> · <a href="${creatorLink(x.handle)}" target="_blank" rel="noopener">YouTube ↗</a></div></div>`).join('')}</div>`}
function settings(){return heading('Control centre','Connect public YouTube data and personalise your app.')+Broadcast.identSettings()+Broadcast.reviewPanel()+
  `<section class="panel"><h2>Research Export</h2><p>Collect up to 100 recent uploads per creator. Progress is saved in this browser.</p>
  <button id="research-export-start">Collect Research Data</button>
  <button id="research-export-download" class="secondary" hidden>Export JSON</button>
  <button class="secondary" data-broadcast="exportIntake">Export network review candidates</button>
  <p id="research-export-status" role="status"></p></section>`+`<div class="panel"><h2 style="margin-top:0">Playback test</h2><p>Try the official YouTube developer sample video before connecting your API key. This tests embedded playback only.</p><button data-act="testplay">▶ Test in-app player</button></div><div class="panel"><h2 style="margin-top:0">YouTube Data API</h2><p>A personal API key enables automatic discovery. No Google sign-in or account password is needed. The key is stored only in this browser and is visible to anyone with access to it; restrict it to YouTube Data API v3 and your hosted app origin.</p><div class="field"><label for="key">API key</label><input id="key" type="password" autocomplete="off" placeholder="Paste API key" value="${esc(s.key)}"><small><a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">Enable YouTube Data API v3 ↗</a> · <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Create restricted API key ↗</a></small></div><div class="actions"><button data-act="connect">Save & test connection</button><button class="secondary" data-act="refresh">Sync all active sources</button><button class="ghost" data-act="disconnect">Remove key</button></div><p>${s.lastSync?'Last sync '+esc(date(s.lastSync)):'Not synced yet.'} Sync uses upload playlists, not general search. Live search is separate and limited to selected creators.</p></div><div class="panel"><h2 style="margin-top:0">Preferences</h2><div class="field"><label>Minimum video length (minutes)</label><select id="min">${[0,2,4,10,20].map(x=>`<option value="${x}" ${x===s.settings.min?'selected':''}>${x===0?'All durations':x+' minutes'}</option>`).join('')}</select><small>Duration filter, not an exact Shorts detector.</small></div><div class="field"><label>Uploads per source</label><select id="perSource">${[4,8,15,25].map(x=>`<option value="${x}" ${x===s.settings.perSource?'selected':''}>${x}</option>`).join('')}</select></div><label><input id="spoilers" type="checkbox" ${s.settings.spoilers?'checked':''}> Hide sports titles and thumbnails (not inside YouTube player)</label><p><label><input id="auto" type="checkbox" ${s.settings.auto?'checked':''}> Automatically find programmes when the app opens and refresh the library while it is open</label></p><button data-act="saveprefs">Save preferences</button></div><div class="panel"><h2 style="margin-top:0">Privacy & data</h2><p>Preferences and viewing progress stay on this device. YouTube receives requests when thumbnails load, you connect the API or play embedded videos. No video downloads. No ads removed. Cached API data expires after 30 days.</p><div class="actions"><button class="secondary" data-act="export">Export preferences</button><button class="ghost" data-act="clearcache">Clear video cache</button></div><p><a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a></p></div>`}
function multiview(){let f=feed({allStates:true}).filter(v=>v.embeddable&&v.state!=='upcoming'&&v.source==='api');return heading('Multiview','Choose up to four verified embeddable videos. Start each player manually; original YouTube controls stay visible.')+`<div class="multi">${multiSlots.map((id,i)=>`<div class="panel"><h3>Screen ${i+1}</h3><select data-slot="${i}"><option value="">Select a video</option>${f.map(v=>`<option value="${v.id}" ${id===v.id?'selected':''}>${esc(title(v))}</option>`).join('')}</select><div id="slot${i}">${id&&f.some(v=>v.id===id)?embed(id):'<div class="empty">No video selected</div>'}</div>${id?`<a href="${link(id)}" target="_blank" rel="noopener">Open on YouTube ↗</a>`:''}</div>`).join('')}</div>`}
function render(){ $('nav').innerHTML=nav.map(([n,i])=>`<button class="${route===n?'active':''}" data-act="go" data-id="${n}"><span class="sym">${i}</span>${n}</button>`).join('');$('conn').textContent=s.key?'● API key saved':'○ API not connected';$('view').innerHTML=({ 'TV Guide': () => Broadcast.render('TV Guide'), Sources: sources, Settings: settings }[route] || (() => Broadcast.render('TV Guide')))();$('syncTop').disabled=busy;if(route==='Settings')rawResearch.render();}
function go(n){route=nav.some(([name])=>name===n)?n:'TV Guide';query='';cat='All';limit=60;selectedChannel=null;render();window.scrollTo(0,0)}
function embed(id){return `<iframe class="player" title="YouTube video player" src="https://www.youtube.com/embed/${id}?autoplay=0&playsinline=1&enablejsapi=1${location.origin==='null'?'':'&origin='+encodeURIComponent(location.origin)}" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>`}
async function api(path,params,key=s.key,full=false){if(!key)throw Error('Add a YouTube Data API key in Settings first.');let u=new URL('https://www.googleapis.com/youtube/v3/'+path);for(let [k,v] of Object.entries({...params,key}))u.searchParams.set(k,v);let r=await fetch(u,{signal:AbortSignal.timeout(20000)}), j=await r.json();if(!r.ok)throw Object.assign(Error(j.error?.message||'API request failed ('+r.status+')'),{status:r.status,reason:j.error?.errors?.[0]?.reason});return full?j:(j.items||[])}
const rawResearch = ResearchExport.connect({ request: (path, params) => api(path, params, s.key, true), connected: () => Boolean(s.key) });
async function resolve(x){let old=s.resolved[x.handle];if(old&&now()-old.checked<29*day)return old;let a=await api('channels',{part:'id,contentDetails',forHandle:x.handle});if(!a.length)throw Error('Channel not found: '+x.handle);return s.resolved[x.handle]={id:a[0].id,uploads:a[0].contentDetails.relatedPlaylists.uploads,checked:now()}}
async function metadata(ids,ownerMap={}){for(let i=0;i<ids.length;i+=50){let chunk=ids.slice(i,i+50);let rows=await api('videos',{part:'snippet,contentDetails,status,liveStreamingDetails',id:chunk.join(',')});for(let id of chunk)delete s.video[id];for(let v of rows){let sn=v.snippet,st=v.status,cd=v.contentDetails;if(st.privacyStatus!=='public'||cd.contentRating?.ytRating==='ytAgeRestricted')continue;let h=ownerMap[v.id]||Object.keys(s.resolved).find(h=>s.resolved[h].id===sn.channelId);if(!h||!source(h))continue;let allowed=cd.regionRestriction;let regionOk=(!allowed?.allowed||allowed.allowed.includes('GB'))&&!allowed?.blocked?.includes('GB');s.video[v.id]={id:v.id,title:sn.title,handle:h,duration:duration(cd.duration),published:sn.publishedAt,state:sn.liveBroadcastContent||'none',scheduled:v.liveStreamingDetails?.scheduledStartTime,embeddable:st.embeddable&&regionOk,checked:now(),source:'api'}}}}
async function sync(){if(busy)return;if(!s.key){go('Settings');notice('Connect your API key to enable automatic discovery.');return}busy=true;$('syncTop').disabled=true;let pool=s.sources.filter(active).filter(x=>x.status!=='occasional'||!s.lastSync||now()-s.lastSync>day),ids={},errors=[],done=0,stop=false;notice('Starting library sync…');try{for(let x of pool){if(stop)break;try{let c=await resolve(x), items=await api('playlistItems',{part:'contentDetails',playlistId:c.uploads,maxResults:s.settings.perSource});for(let it of items)if(validId(it.contentDetails.videoId))ids[it.contentDetails.videoId]=x.handle;done++}catch(e){errors.push(x.name+': '+e.message);if(/quota|key|forbidden|not been used|disabled|referer|API_KEY/i.test(e.message))stop=true}notice(`Syncing ${done}/${pool.length} creators · ${Object.keys(ids).length} videos found`);save()}if(Object.keys(ids).length){await metadata(Object.keys(ids),ids);s.lastSync=now()}save();notice(`Sync finished: ${done}/${pool.length} sources, ${Object.keys(s.video).length} cached public videos.${errors.length?' '+errors.length+' source errors. First: '+errors[0]:''}`)}catch(e){notice('Sync stopped: '+e.message);save()}finally{busy=false;render()}}
async function checklive(){if(busy)return;if(!s.key){go('Settings');notice('Connect your API key first.');return}let pool=s.sources.filter(x=>x.live&&active(x)&&x.status!=='family');busy=true;let ids={},checked=0;try{for(let x of pool.slice(0,20)){let c=await resolve(x);for(let eventType of ['live','upcoming']){let a=await api('search',{part:'id',channelId:c.id,eventType,type:'video',maxResults:10,safeSearch:'strict',regionCode:'GB'});for(let v of a)if(validId(v.id.videoId))ids[v.id.videoId]=x.handle}checked++;notice(`Checking live streams: ${checked}/${Math.min(pool.length,20)}`)}for(let v of Object.values(s.video))if(['live','upcoming'].includes(v.state)&&pool.slice(0,20).some(x=>x.handle===v.handle))ids[v.id]=v.handle;await metadata(Object.keys(ids),ids);s.lastLive=now();save();notice(`Live scan complete: ${checked} creators checked (up to 20 per scan).`)}catch(e){notice('Live scan incomplete: '+e.message)}finally{busy=false;render()}}
function modal(html){StationIdent.stop();$('modalbody').innerHTML=html;if(!$('modal').open)$('modal').showModal()}
let nextProgramme=null,restartTVProgramme=null;
function closePlayer(){StationIdent.stop();setBroadcastControls(false);if(document.fullscreenElement===$('modalbody'))document.exitFullscreen().catch(()=>{});setTVWide(false);nextProgramme=null;restartTVProgramme=null;playerEpoch++;clearInterval(progressTimer);clearTimeout(sleepTimer);try{player?.destroy()}catch{}player=null;queue=[];if($('modal').open)$('modal').close();$('modalbody').innerHTML='';render()}
let ytPromise;function loadYT(){if(window.YT?.Player)return Promise.resolve(window.YT);if(!ytPromise)ytPromise=new Promise((res,rej)=>{window.onYouTubeIframeAPIReady=()=>res(window.YT);let tag=document.createElement('script');tag.src='https://www.youtube.com/iframe_api';tag.onerror=()=>rej(Error('Player API unavailable'));document.head.append(tag);setTimeout(()=>rej(Error('Player API timed out')),15000)}).catch(e=>{ytPromise=null;throw e});return ytPromise}
function channelEmbed(ids,offset=0){
  const params='playsinline=1&autoplay=0&enablejsapi=1&start='+Math.max(0,Math.floor(offset||0))+(location.origin==='null'?'':'&origin='+encodeURIComponent(location.origin))+(ids.length>1?'&playlist='+encodeURIComponent(ids.slice(1).join(',')):'');
  return '<iframe class="player" title="YouTube channel playlist" src="https://www.youtube.com/embed/'+ids[0]+'?'+esc(params)+'" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>';
}
async function watchNativeChannel(id,q=[],tv={}){
  const byId=new Map(all().filter(v=>v.source==='api'&&v.embeddable&&!['live','upcoming'].includes(v.state)).map(v=>[v.id,v]));
  const ids=[...new Set([id,...q])].filter(i=>byId.has(i));
  if(!ids.length||location.origin==='null')return watch(id,[],false);
  const initialOffset=Math.max(0,Math.min(Math.floor(tv.offset||0),Math.max(0,(byId.get(ids[0]).duration||1)-1)));
  const size=50;let start=0,batch=ids.slice(0,size),pos=0,ready=false,played=false,ended=null,attempt=null,blocked=false,apiState='connecting',lastState='unknown',actualCount='unknown',lastAction='Waiting for player',lastError='none',lastSaved=0,continuationPending=false;
  clearInterval(progressTimer);clearTimeout(sleepTimer);const epoch=++playerEpoch;
  try{player?.destroy()}catch{}player=null;queue=ids.slice(1);
  const current=()=>epoch===playerEpoch&&$('modal').open;
  const status=t=>{if(current())$('playstatus').textContent=t};
  const showResume=b=>{if(current())$('resumequeue').hidden=!b};
  const report=()=>{if(!current())return;$('queuedebug').textContent='v1.7 | API: '+apiState+' | Queue: '+ids.length+' | YouTube playlist: '+actualCount+' | Programme: '+(pos+1)+'/'+ids.length+' | Player state: '+lastState+' | Action: '+lastAction+' | Error: '+lastError;};
  function labels(){
    if(!current())return;const v=byId.get(ids[pos]),n=byId.get(ids[pos+1]);
    $('nowtitle').textContent=title(v);$('nowlink').href=link(v.id);const b=$('nowsave');b.dataset.id=v.id;b.textContent=s.saved.includes(v.id)?'✓ Saved':'Save';
    $('nextprogramme').textContent=n?'Up next: '+title(n)+' · '+(ids.length-pos-1)+' remaining':'Last programme in this queue';
    $('nextbutton').hidden=pos>=ids.length-1;queue=ids.slice(pos+1);report();
  }
  function snapshot(){
    let index=-1,state=null;
    if(!ready||!player)return {index,state};
    try{state=player.getPlayerState();lastState=({[-1]:'unstarted',0:'ended',1:'playing',2:'paused',3:'buffering',5:'cued'})[state]||String(state)}catch{}
    try{const list=player.getPlaylist();if(Array.isArray(list))actualCount=list.length}catch{}
    try{const url=player.getVideoUrl();const m=url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);if(m)index=ids.indexOf(m[1])}catch{}
    if(index<0)try{const n=player.getPlaylistIndex();const list=player.getPlaylist();if(Array.isArray(list)&&Number.isInteger(n)&&n>=0)index=ids.indexOf(list[n])}catch{}
    return {index,state};
  }
  function observe(index,state){
    if(index>=0&&index!==pos){pos=index;played=false;ended=null;attempt=null;labels()}
    if(state===1){played=true;ended=null;attempt=null;blocked=false;showResume(false)}
  }
  function requestNext(n,force=false){
    if(!current()||n>=ids.length||n<0)return;
    if(!ready||!player){watchNativeChannel(ids[n],ids.slice(n+1),{channel:tv.channel,offset:0});return}
    blocked=false;ended=null;attempt={target:n,at:now(),retried:force};lastAction=force?'Reloading remaining playlist':'Requesting next programme';status(lastAction+'…');report();
    try{
      const list=player.getPlaylist();const local=Array.isArray(list)?list.indexOf(ids[n]):-1;
      if(!force&&local>=0){player.playVideoAt(local);return}
      start=n;batch=ids.slice(n,n+size);player.loadPlaylist({playlist:batch,index:0,startSeconds:0});
    }catch(e){lastError='Next command failed';status('Could not start next programme. Try Next programme or YouTube controls.');report()}
  }
  function extendChannel(){
    if(!current()||document.hidden||+$('sleep')?.value||!tv.continuous||!ready||!player||!ended||pos!==ids.length-1)return;
    const c=s.channels.find(x=>String(x.number)===String(tv.channel));if(!c)return;
    const t=now(),next=Math.max(t,Number(tv.nextStart)||t),plan=tvPlan(c,next),p=tvPosition(plan,next);if(!p)return;
    const q=getTVQueue(c,plan,p);if(!q.order.length)return;
    for(const v of playableChannelVideos(c))byId.set(v.id,v);
    ids.splice(0,ids.length,...q.order);tv.nextStart=q.nextStart;start=0;batch=ids.slice(0,size);pos=0;played=false;ended=null;attempt=null;blocked=false;labels();
    $('tuneoffset').textContent='Continuing scheduled channel · '+fmt(q.offset)+' elapsed';lastAction='Loading next schedule';status(lastAction+'…');showResume(false);report();
    try{player.loadPlaylist({playlist:batch,index:0,startSeconds:q.offset})}catch{status('Next schedule could not load. Retune using the channel selector.');showResume(true)}
  }
  function finish(){
    if(!ended){ended={index:pos,at:now()};s.history[ids[pos]]={time:0,at:now()};save()}
    played=false;
    if(pos===ids.length-1){status('Channel queue finished.');lastAction='Queue finished';if(tv.continuous&&!document.hidden&&!+$('sleep')?.value&&!continuationPending){continuationPending=true;lastAction='Continuing scheduled channel';setTimeout(()=>{continuationPending=false;extendChannel()},900)}}
    else{status('Waiting for YouTube to advance…');lastAction='End detected; checking transition'}
    report();
  }
  function check(){
    if(!current()||!ready)return;
    const x=snapshot();observe(x.index,x.state);
    if(x.state===0&&played)finish();
    if(x.state===1&&now()-lastSaved>=5000){try{s.history[ids[pos]]={time:Math.floor(player.getCurrentTime()),at:now()};save();lastSaved=now()}catch{}}
    if(!blocked&&!document.hidden){
      if(ended&&pos===ended.index&&pos<ids.length-1&&x.index===pos&&x.state===0&&now()-ended.at>=3500&&!attempt)requestNext(pos+1);
      else if(attempt&&now()-attempt.at>=7000){
        if(x.index===attempt.target){attempt=null;lastAction='Next programme loaded';if(x.state===2||x.state===5||x.state===-1){status('Next programme loaded but not playing. Press Continue playback.');showResume(true)}}
        else if(!attempt.retried&&x.state===0&&x.index===pos)requestNext(attempt.target,true);
        else{attempt=null;status('Transition not confirmed. Press Next programme to retry.');lastAction='Transition unconfirmed'}
      }
    }
    report();
  }
  nextProgramme=()=>{if(!current())return;const x=snapshot();observe(x.index,x.state);if(pos<ids.length-1)requestNext(pos+1)};
  modal('<div class="modalhead"><h2 id="nowtitle"></h2><button data-act="close">Close</button></div>'+tvRemote(tv.channel)+'<p id="tuneoffset">'+(initialOffset?'Scheduled tune-in: '+fmt(initialOffset)+' into programme':'Playing from beginning')+'</p><div id="playerwrap">'+channelEmbed(batch,initialOffset)+'</div><p id="tvreminder" role="status" hidden></p><div class="toolbar"><a id="nowlink" target="_blank" rel="noopener">Open on YouTube ↗</a><button id="nowsave" class="secondary" data-act="save">Save</button><button id="nextbutton" data-act="next">Next programme ›</button><button id="resumequeue" data-act="resumequeue" hidden>▶ Continue playback</button><label>Sleep timer <select id="sleep"><option value="0">Off</option><option value="15">15 min</option><option value="30">30 min</option><option value="60">60 min</option></select></label></div><p id="nextprogramme"></p><p id="playstatus">Press play inside YouTube. Channel player v1.7.</p><details open><summary>Playback diagnostic</summary><p id="queuedebug" style="font-size:12px;overflow-wrap:anywhere"></p></details>');
  labels();setTVWide(tvWide);
  restartTVProgramme=()=>{if(!current())return;if(ready&&player){try{player.seekTo(0,true);player.playVideo();return}catch{}}watchNativeChannel(ids[pos],ids.slice(pos+1),{channel:tv.channel,offset:0})};
  try{
    const Y=await loadYT();if(!current())return;
    player=new Y.Player($('playerwrap').querySelector('iframe'),{events:{
      onReady:()=>{if(!current())return;ready=true;apiState='connected';status(initialOffset?'Tune-in position: '+fmt(initialOffset)+' · press play inside YouTube.':'Channel player v1.7 · press play inside YouTube.');check();progressTimer=setInterval(check,1000)},
      onStateChange:e=>{if(!current())return;
        if(e.data===0){if(played)finish();return}
        const x=snapshot();observe(x.index,e.data);
        if(e.data===1){status('Continuous channel playback enabled.');lastAction='Playing'}
        report();
      },
      onAutoplayBlocked:()=>{if(!current())return;blocked=true;ended=null;attempt=null;lastAction='Autoplay blocked';status('Browser blocked automatic playback. Press Continue playback or the YouTube play button.');showResume(true);report()},
      onError:e=>{if(!current())return;played=false;ended=null;attempt=null;lastError=String(e.data);status('YouTube player error '+e.data+'. Select Next programme to continue.');report()}
    }})
  }catch(e){apiState='failed';lastError='Player API unavailable';status('Player API did not connect. Native playlist controls may still work.');report()}
}
async function watch(id,q=[],channelMode=false){
  if(channelMode)return watchNativeChannel(id,q);
  let v=all().find(v=>v.id===id);if(!v)return;
  clearInterval(progressTimer);clearTimeout(sleepTimer);nextProgramme=null;
  const epoch=++playerEpoch;try{player?.destroy()}catch{}player=null;
  queue=[...q];let ready=false,played=false;
  const current=()=>epoch===playerEpoch&&$('modal').open;
  const status=t=>{if(current()&&$('playstatus'))$('playstatus').textContent=t};
  const resume=t=>{if(current()&&$('resumequeue'))$('resumequeue').hidden=!t};
  const eligible=x=>x&&x.source==='api'&&x.embeddable&&!['live','upcoming'].includes(x.state);
  function takeNext(){while(queue.length){const nextId=queue.shift();const n=all().find(x=>x.id===nextId);if(eligible(n))return n}return null}
  function updateLabels(){
    $('nowtitle').textContent=title(v);
    $('nowlink').href=link(v.id);
    const b=$('nowsave');b.dataset.id=v.id;b.textContent=s.saved.includes(v.id)?'✓ Saved':'Save';
    const n=queue.length?all().find(x=>x.id===queue[0]):null;
    $('nextprogramme').textContent=channelMode?(n?'Up next: '+title(n)+' · '+queue.length+' remaining':'Last programme in this queue'):'';
    $('nextbutton').hidden=!queue.length;
  }
  function advance(){
    if(!current())return;
    const n=takeNext();
    if(!n){if($('nextbutton'))$('nextbutton').hidden=true;if($('nextprogramme'))$('nextprogramme').textContent='Channel queue finished.';status('All programmes in this queue have finished.');return}
    if(!ready||!player){watch(n.id,queue,channelMode);return}
    v=n;id=n.id;played=false;resume(false);updateLabels();status('Loading next programme…');
    try{player.loadVideoById({videoId:id,startSeconds:0})}catch(e){status('Could not start the next programme. Use Next programme or open on YouTube.')}
  }
  nextProgramme=advance;
  if(v.source==='starter'||!v.embeddable||v.state==='upcoming'||location.origin==='null'){
    modal(`<div class="modalhead"><h2>${esc(title(v))}</h2><button data-act="close">Close</button></div><p>${v.source==='starter'?'Starter link: embedding has not been verified.':v.state==='upcoming'?'This event is scheduled, not currently live.':location.origin==='null'?'Open the app via a local web server or HTTPS for embedded playback.':'This video is not verified for embedded playback in the UK.'}</p><a href="${link(id)}" target="_blank" rel="noopener">Watch on YouTube ↗</a>${queue.length?'<p><button data-act="next">Next in queue</button></p>':''}`);return
  }
  modal(`<div class="modalhead"><h2 id="nowtitle">${esc(title(v))}</h2><button data-act="close">Close</button></div><div id="playerwrap">${embed(id)}</div><div class="toolbar"><a id="nowlink" href="${link(id)}" target="_blank" rel="noopener">Open on YouTube ↗</a><button id="nowsave" class="secondary" data-act="save" data-id="${id}">Save</button><button id="nextbutton" data-act="next" hidden>Next programme ›</button><button id="resumequeue" data-act="resumequeue" hidden>▶ Continue playback</button><label>Sleep timer <select id="sleep"><option value="0">Off</option><option value="15">15 min</option><option value="30">30 min</option><option value="60">60 min</option></select></label></div><p id="nextprogramme"></p><p id="playstatus">Press play in the YouTube player. Progress is saved locally when supported.</p>`);
  updateLabels();
  try{const Y=await loadYT();if(!current())return;
    player=new Y.Player($('playerwrap').querySelector('iframe'),{events:{
      onReady:e=>{if(!current())return;ready=true;
        if(channelMode){status('Continuous channel playback is enabled.');e.target.playVideo()}
        else{let t=s.history[id]?.time||0;if(t>0&&t<(v.duration||Infinity)-10)e.target.seekTo(t,true)}
        progressTimer=setInterval(()=>{if(!current()||!played)return;try{if(player.getPlayerState()===1){s.history[id]={time:Math.floor(player.getCurrentTime()),at:now()};save()}}catch{}},5000)
      },
      onStateChange:e=>{if(!current())return;
        if(e.data===1){played=true;resume(false);status(channelMode?'Continuous playback · next programme starts automatically.':'Playing · progress saved locally.')}
        if(e.data===0&&played){played=false;s.history[id]={time:0,at:now()};save();if(queue.length)advance();else if(channelMode){$('nextprogramme').textContent='Channel queue finished.';status('All programmes in this queue have finished.')}}
      },
      onAutoplayBlocked:()=>{status('Your browser blocked automatic playback. Press Continue playback or the YouTube play button.');resume(true)},
      onError:e=>{if(!current())return;played=false;status('YouTube player error '+e.data+'. '+(queue.length?'Select Next programme to continue.':'Use the official YouTube link above.'))}
    }})
  }catch(e){status(e.message+'; use the player controls or YouTube link.')}
}
function editStation(id){let c=s.channels.find(c=>c.number===id);modal(`<div class="modalhead"><h2>${c?'Edit channel':'New channel'}</h2><button data-act="close">Close</button></div><div class="field"><label>Channel number</label><input id="chNum" value="${esc(c?.number||'')}"><label>Channel name</label><input id="chName" value="${esc(c?.name||'')}"><label>Creator handles (comma-separated)</label><input id="chHandles" value="${esc(c?.handles.join(', ')||'')}"></div><button data-act="savestation" data-id="${esc(id||'')}">Save channel</button>`)}
async function addVideo(){let text=$('addurl').value.trim(),id=text;try{let u=new URL(text);if(u.hostname==='youtu.be')id=u.pathname.slice(1);else if(['www.youtube.com','youtube.com','m.youtube.com'].includes(u.hostname))id=u.searchParams.get('v')||u.pathname.split('/').pop();else id=''}catch{}if(!validId(id)){notice('Enter a valid YouTube video URL or ID.');return}if(!s.key){notice('Connect the API key first so the video can be checked before embedding.');return}try{let a=await api('videos',{part:'snippet',id}),v=a[0];if(!v)throw Error('Video not found');let h=Object.keys(s.resolved).find(h=>s.resolved[h].id===v.snippet.channelId);if(!h)throw Error('Add this creator in Sources and sync before adding the video.');await metadata([id],{[id]:h});if(!s.video[id])throw Error('Video not publicly available for this app.');if(!s.saved.includes(id))s.saved.push(id);save();render();notice('Video saved to library.')}catch(e){notice(e.message)}}
function exportPrefs(){let blob=new Blob([JSON.stringify({sources:s.sources,channels:s.channels,settings:s.settings,saved:s.saved,history:s.history,studio:s.studio,reminders:s.reminders},null,2)],{type:'application/json'});let u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download='ultimate-tv-preferences.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
document.addEventListener('click',async e=>{let b=e.target.closest('[data-act]');if(!b)return;let {act,id}=b.dataset;switch(act){case'researchmissing':researchRun(true);break;case'researchall':researchRun(false);break;case'researchstop':researchStop=true;researchMessage='Stopping after current request…';render();break;case'researchexport':researchExport();break;case'go':go(id);break;case'more':limit+=60;render();break;case'filter':query=($('search')||$('sourceq'))?.value||'';cat=$('category')?.value||'All';render();break;case'watch':watchSelection(id);break;case'close':closePlayer();break;case'next':if(queue.length)nextProgramme?.();break;case'resumequeue':try{player?.playVideo()}catch{}break;case'save':s.saved=s.saved.includes(id)?s.saved.filter(x=>x!==id):[...s.saved,id];save();if($('modal').open)b.textContent=s.saved.includes(id)?'✓ Saved':'+ List';else render();break;case'station':route='My Channels';selectedChannel=id;render();break;case'backguide':selectedChannel=null;render();break;case'tune':tuneTV(id);break;case'tvwide':setTVWide(!tvWide);break;case'broadcastfull':toggleBroadcastFullscreen();break;case'broadcastcontrols':setBroadcastControls(!$('modalbody').classList.contains('broadcast-controls-open'));break;case'guideprev':guideHours=Math.max(0,guideHours-2);render();break;case'guidenext':guideHours=Math.min(22,guideHours+2);render();break;case'guidenow':guideHours=0;render();break;case'remind':addReminder(b.dataset.channel,id,Number(b.dataset.start));break;case'remindremove':s.reminders=(s.reminders||[]).filter(x=>x.key!==id);save();render();break;case'studioopen':studioChannel=id;go('Channel Studio');break;case'studiosaveorder':{const order=$('studioorder').value;studioChange(c=>c.order=order);break}case'ruleadd':addRule();break;case'ruledel':studioChange(c=>c.rules.splice(Number(id),1));break;case'ruleup':studioChange(c=>{const i=Number(id);if(i>0)[c.rules[i-1],c.rules[i]]=[c.rules[i],c.rules[i-1]]});break;case'tvprogramme':tuneTV(b.dataset.channel,{id,start:Number(b.dataset.start)});break;case'channelprev':changeTV(id,-1);break;case'channelnext':changeTV(id,1);break;case'tvrestart':restartTVProgramme?.();break;case'newstation':editStation('');break;case'editstation':editStation(id);break;case'savestation':{let n=$('chNum').value.trim(),name=$('chName').value.trim(),hs=$('chHandles').value.split(',').map(h=>h.trim().replace(/^@/,'')).filter(Boolean);if(!/^\d{1,4}$/.test(n)||!name||!hs.length||hs.some(h=>!source(h))||s.channels.some(c=>c.number===n&&c.number!==id)){notice('Enter a unique numeric channel, a name and existing creator handles.');alert('Check channel number, name and handles.');break}let old=s.channels.find(c=>c.number===id),family=hs.every(h=>source(h).status==='family');if(hs.some(h=>source(h).status==='family')&&!family){alert('Keep family sources in a separate channel.');break}let c={number:n,name,handles:hs,category:family?'Family':old?.category==='Family'?'Custom':old?.category||'Custom'};s.channels=s.channels.filter(c=>c.number!==id).concat(c).sort((a,b)=>+a.number-+b.number);save();selectedChannel=n;closePlayer();break}case'refresh':sync();break;case'checklive':checklive();break;case'connect':{let k=$('key').value.trim();try{let a=await api('channels',{part:'id',forHandle:'GoogleDevelopers'},k);if(!a.length)throw Error('Connection returned no channel');s.key=k;save();render();Broadcast.connectionChanged();notice('API connected.')}catch(e){notice('Connection failed: '+e.message)}break}case'disconnect':s.key='';save();render();notice('API key removed.');break;case'saveprefs':s.settings={...s.settings,min:+$('min').value,perSource:+$('perSource').value,spoilers:$('spoilers').checked,auto:$('auto').checked};save();render();notice('Preferences saved.');break;case'clearcache':if(confirm('Remove cached YouTube metadata? Your watchlist and preferences will remain.')){s.video={};s.tvPlans={};s.tvSchedules={};s.resolved={};s.lastSync=0;s.lastLive=0;save();render();notice('Cache cleared.')}break;case'export':exportPrefs();break;case'import':$('importfile').click();break;case'testplay':modal(`<div class="modalhead"><h2>Embedded playback test</h2><button data-act="close">Close</button></div>${embed('M7lc1UVf-VE')}<p>Press play. If YouTube displays an error, note its number. This test requires no API key.</p>`);break;case'addvideo':addVideo();break;case'addsource':{let h=prompt('YouTube handle (without @)');if(!h)return;h=h.trim().replace(/^@/,'');if(!/^[\w.-]{1,100}$/.test(h)||source(h)){notice('Invalid or duplicate handle.');break}let name=prompt('Display name',h)||h;s.sources.push({handle:h,name,category:'Review',status:'review',live:false});save();render();notice('Creator added for review. Set its priority to include it in discovery.');break}}});
document.addEventListener('change',async e=>{let t=e.target;if(t.id==='researchchannel'){researchChannel=t.value;render();return}if(t.id==='researchdepth'){researchDepth=Number(t.value);render();return}if(t.id==='studiochannel'){studioChannel=t.value;render();return;}if(t.id==='channelpick'){tuneTV(t.value);return;}if(t.id==='importfile'){try{let file=t.files[0];if(!file)return;if(file.size>2000000)throw Error('Import file too large');let d=JSON.parse(await file.text());if(!Array.isArray(d.sources)||!Array.isArray(d.channels)||d.sources.length>1000||d.channels.length>300)throw Error('Invalid subscription file');let handles=new Set();let sources=d.sources.map(x=>{if(typeof x.handle!=='string'||!/^[\w.-]{1,100}$/.test(x.handle)||handles.has(x.handle.toLowerCase())||typeof x.name!=='string'||typeof x.category!=='string'||!['priority','standard','occasional','family','review','hidden'].includes(x.status))throw Error('Invalid creator record');handles.add(x.handle.toLowerCase());return {handle:x.handle,name:x.name,category:x.category,status:x.status,live:x.live===true}});let nums=new Set();let channels=d.channels.map(c=>{if(typeof c.number!=='string'||!/^\d{1,4}$/.test(c.number)||nums.has(c.number)||typeof c.name!=='string'||typeof c.category!=='string'||!Array.isArray(c.handles)||c.handles.some(h=>typeof h!=='string'||!handles.has(h.toLowerCase())))throw Error('Invalid channel record');nums.add(c.number);return {number:c.number,name:c.name,category:c.category,handles:c.handles}});if(s.sources.length&&!confirm('Replace the current sources and channels?'))return;s.sources=sources;s.channels=channels;s.tvPlans={};s.tvSchedules={};s.studio={};s.reminders=[];s.video={};s.resolved={};s.lastSync=0;s.lastLive=0;save();render();notice('Imported '+sources.length+' creators and '+channels.length+' channels on this device.');}catch(e){notice('Import failed: '+e.message)}return;}if(t.dataset.source){source(t.dataset.source).status=t.value;save()}if(t.dataset.live){source(t.dataset.live).live=t.checked;save()}if(t.dataset.slot!==undefined){let i=+t.dataset.slot;multiSlots[i]=t.value;$('slot'+i).innerHTML=t.value&&validId(t.value)?embed(t.value):'<div class="empty">No video selected</div>'}if(t.id==='sleep'){clearTimeout(sleepTimer);if(+t.value)sleepTimer=setTimeout(()=>{try{player?.pauseVideo()}catch{}},+t.value*60000)}});document.addEventListener('keydown',e=>{if(e.key==='Enter'&&['search','sourceq'].includes(e.target.id)){query=e.target.value;cat=$('category')?.value||'All';render()}});$('modal').addEventListener('cancel',e=>{e.preventDefault();closePlayer()});$('syncTop').onclick=sync;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false});$('install').onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;$('install').hidden=true}};if('serviceWorker'in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('sw.js?v=2.0',{updateViaCache:'none'}).catch(()=>{});function tick(){$('clock').textContent=new Date().toLocaleString('en-GB',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})}tick();setInterval(checkReminders,15000);checkReminders();setInterval(()=>{tick();if(route==='My Channels'&&!selectedChannel&&!$('modal').open&&!document.hidden)render()},30000);setInterval(()=>{if(s.key&&s.settings.auto&&!busy&&!document.hidden&&!$('modal').open&&now()-s.lastSync>6*3600000&&route!=='Multiview')sync()},60000);render();save();
function setBroadcastControls(open) {
  const body = $('modalbody');
  body.classList.toggle('broadcast-controls-open', open);
  const button = body.querySelector('[data-act="broadcastcontrols"]');
  if (button) {
    button.textContent = open ? 'Hide controls' : 'Controls';
    button.setAttribute('aria-expanded', String(open));
  }
}
function updateBroadcastFullscreen() {
  const button = $('modalbody').querySelector('[data-act="broadcastfull"]');
  if (!button) return;
  const expanded = document.fullscreenElement === $('modalbody') || tvWide;
  setBroadcastControls(expanded && $('modalbody').classList.contains('broadcast-controls-open'));
  button.textContent = expanded ? 'Exit full screen' : '⛶ Full screen';
  button.setAttribute('aria-pressed', String(expanded));
}
async function toggleBroadcastFullscreen() {
  const box = $('modalbody');
  try {
    if (document.fullscreenElement === box) await document.exitFullscreen();
    else if (tvWide) setTVWide(false);
    else if (box.requestFullscreen) await box.requestFullscreen();
    else setTVWide(true);
  } catch { setTVWide(!tvWide); }
  updateBroadcastFullscreen();
}
const appFullscreen = $('appfullscreen');
if (appFullscreen && document.fullscreenEnabled && document.documentElement.requestFullscreen) {
  const update = () => {
    const expanded = document.fullscreenElement === document.documentElement;
    appFullscreen.textContent = expanded ? 'Exit full screen' : '⛶ Full screen';
    appFullscreen.setAttribute('aria-pressed', String(expanded));
  };
  appFullscreen.hidden = false;
  appFullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement === document.documentElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { notice('This browser could not open app full screen.'); }
    update();
  });
  document.addEventListener('fullscreenchange', update);
}
document.addEventListener('fullscreenchange', updateBroadcastFullscreen);
/* Broadcast uses the same official iframe, player loader, watchlist and history. */
async function playBroadcast(programme) {
  const { id, title, controls = '', description, offset, live, fallback, observe, screen = '', branding = '' } = programme;
  const previousSleep = $('broadcast-player') ? $('sleep')?.value : null;
  const keepTimer = Boolean(previousSleep && +previousSleep && controls);
  clearInterval(progressTimer);
  if (!keepTimer) clearTimeout(sleepTimer);
  nextProgramme = null;
  restartTVProgramme = null;
  const epoch = ++playerEpoch;
  try { player?.destroy(); } catch {}
  player = null;
  queue = [];
  const current = () => epoch === playerEpoch && $('modal').open;
  const sleep = '<label>Sleep timer <select id="sleep"><option value="0">Off</option><option value="15">15 min</option><option value="30">30 min</option><option value="60">60 min</option></select></label>';
  modal(`<section id="broadcast-player"><div class="modalhead"><h2>${esc(title)}</h2><button data-act="close">Close</button></div>
    ${controls}${screen || `<p class="broadcast-description">${description}</p>`}
    ${id ? `<div id="playerwrap">${channelEmbed([id], offset)}${branding}</div>` : ''}
    <div class="broadcast-extras">${id ? `<div class="toolbar">
      <a href="${link(id)}" target="_blank" rel="noopener">Open on YouTube ↗</a>
      <button data-act="save" data-id="${id}" id="nowsave">${s.saved.includes(id) ? '✓ Saved' : 'Save'}</button>
      <button id="resumequeue" data-act="resumequeue" hidden>▶ Continue playback</button></div>` : ''}
    ${sleep}<p ${screen ? 'hidden' : ''} id="playstatus" role="status">${esc(fallback || 'Press play inside YouTube if playback does not start.')}</p></div></section>`);
  if (keepTimer) $('sleep').value = previousSleep;
  if (!controls) setTVWide(false);
  else setTVWide(tvWide);
  updateBroadcastFullscreen();
  if (!id) return;
  const status = text => { if (current()) $('playstatus').textContent = text; };
  try {
    const Y = await loadYT();
    if (!current()) return;
    player = new Y.Player($('playerwrap').querySelector('iframe'), { events: {
      onReady: e => {
        if (!current()) return;
        if (controls) e.target.playVideo();
        progressTimer = setInterval(() => {
          if (!current() || live) return;
          try {
            if (player.getPlayerState() === 1) {
              s.history[id] = { time: Math.floor(player.getCurrentTime()), at: now() };
              save();
            }
          } catch {}
        }, 5000);
      },
      onStateChange: e => {
        if (!current()) return;
        if (e.data === 1) { observe?.('playing'); status(''); $('resumequeue').hidden = true; }
        if (e.data === 0 && !live) { observe?.('ended'); s.history[id] = { time: 0, at: now() }; save(); }
      },
      onAutoplayBlocked: () => {
        if (!current()) return;
        observe?.('autoplay_blocked');
        status('Autoplay is blocked. Press Continue playback or use the YouTube player.');
        $('resumequeue').hidden = false;
        setBroadcastControls(true);
      },
      onError: () => {
        if (!current()) return;
        observe?.('player_error');
        status('YouTube could not play this programme. Try the official link or switch channels.');
        setBroadcastControls(true);
      }
    } });
  } catch { status('Use the controls in the official YouTube player.'); }
}
Broadcast.init({
  escape: esc, notice, render, go, play: playBroadcast, duration, hideSpoilers: () => Boolean(s.settings.spoilers),
  connected: () => Boolean(s.key), autoDiscover: () => Boolean(s.settings.auto), history: () => s.history, page: () => route,
  sourceActive: handle => Boolean(active(source(handle))),
  activeHandles: () => s.sources.filter(active).map(row => row.handle),
  cachedVideos: () => Object.values(s.video).map(row => ({
    ...row, channelId: s.resolved[row.handle]?.id
  })),
  request: (resource, params) => api(resource, params, s.key, true)
});
})();
