/* Desktop-App (Tauri) erkennen */
if(window.__TAURI_INTERNALS__||window.__CS_DESKTOP)document.documentElement.classList.add('desktop');
/* Clean Spotify – eigene Oberfläche für Spotify
   Rad links, Schallplatte, Tracklist. Daten und Wiedergabe über die Spotify Web API. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const app=$('app'),wheel=$('wheel'),flabel=$('flabel'),rec=$('rec'),disc=$('disc'),spinEl=$('spin'),labelEl=$('label'),tl=$('tl'),back=$('back'),sub=$('sub'),emptyEl=$('empty');
const ICON_PLAY='<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>';
const ICON_PAUSE='<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4.5h4v15H6zM14 4.5h4v15h-4z"/></svg>';
const ICON_SHUF='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h3c5 0 5 10 10 10h3M4 17h3c2 0 3-1.5 4-3.5M15 7h5M17 4l3 3-3 3M17 14l3 3-3 3"/></svg>';
const ICON_HEART='<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>';
const ICON_PLUS='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 6v12M6 12h12"/></svg>';
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function hash(s){let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const store={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},del(k){try{localStorage.removeItem(k)}catch(e){}}};

/* =====================================================================
   Spotify-Anmeldung (Authorization Code mit PKCE, ohne Client Secret)
   ===================================================================== */
const CLIENT_ID='5f1f6c8ed440402ea58093731fd43ed0';
const REDIRECT=location.origin+location.pathname.replace(/index\.html$/,'');
const SCOPES=['user-read-private','user-library-read','user-library-modify','playlist-read-private','playlist-read-collaborative','playlist-modify-public','playlist-modify-private','user-follow-read','user-follow-modify','user-read-playback-state','user-modify-playback-state','user-read-currently-playing','user-read-recently-played','user-top-read','user-read-playback-position','streaming','ugc-image-upload'].join(' ');
let tok=store.get('cs-token',null); // {access,refresh,exp}
const b64url=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
async function startLogin(){
  const arr=new Uint8Array(64);crypto.getRandomValues(arr);
  const verifier=b64url(arr).slice(0,96);
  const challenge=b64url(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
  const state=b64url(crypto.getRandomValues(new Uint8Array(12)));
  store.set('cs-pkce',{verifier,state});
  const q=new URLSearchParams({response_type:'code',client_id:CLIENT_ID,scope:SCOPES,code_challenge_method:'S256',code_challenge:challenge,redirect_uri:REDIRECT,state});
  location.href='https://accounts.spotify.com/authorize?'+q;
}
async function tokenRequest(params){
  const r=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(j.error_description||j.error||('Token-Fehler '+r.status));
  tok={access:j.access_token,refresh:j.refresh_token||(tok&&tok.refresh),exp:Date.now()+(j.expires_in-60)*1000};
  store.set('cs-token',tok);return tok;
}
async function finishLogin(){
  const p=new URLSearchParams(location.search);
  if(!p.has('code')&&!p.has('error'))return false;
  const saved=store.get('cs-pkce',null);store.del('cs-pkce');
  history.replaceState(null,'',REDIRECT);
  if(p.has('error'))throw new Error(p.get('error')==='access_denied'?'Anmeldung abgebrochen.':p.get('error'));
  if(!saved||saved.state!==p.get('state'))throw new Error('Anmeldung ist abgelaufen. Bitte nochmal versuchen.');
  await tokenRequest({grant_type:'authorization_code',code:p.get('code'),redirect_uri:REDIRECT,client_id:CLIENT_ID,code_verifier:saved.verifier});
  return true;
}
let refreshing=null;
async function accessToken(){
  if(!tok)throw new Error('nicht angemeldet');
  if(Date.now()<tok.exp)return tok.access;
  if(!refreshing)refreshing=tokenRequest({grant_type:'refresh_token',refresh_token:tok.refresh,client_id:CLIENT_ID}).finally(()=>{refreshing=null});
  await refreshing;return tok.access;
}

/* =====================================================================
   Web-API-Helfer
   ===================================================================== */
class ApiError extends Error{constructor(status,msg,reason){super(msg);this.status=status;this.reason=reason}}
async function api(path,{method='GET',query,body,raw}={},retry=0){
  const url=new URL(path.startsWith('http')?path:'https://api.spotify.com/v1'+path);
  if(query)Object.entries(query).forEach(([k,v])=>{if(v!=null&&v!=='')url.searchParams.set(k,v)});
  const headers={Authorization:'Bearer '+await accessToken()};
  let payload;
  if(raw){payload=raw.data;headers['Content-Type']=raw.type}
  else if(body!==undefined){payload=JSON.stringify(body);headers['Content-Type']='application/json'}
  let r;
  try{r=await fetch(url,{method,headers,body:payload})}catch(e){if(retry<2){await sleep(800);return api(path,{method,query,body,raw},retry+1)}throw new ApiError(0,'Keine Verbindung zu Spotify')}
  if(r.status===401&&retry<1){tok.exp=0;return api(path,{method,query,body,raw},retry+1)}
  if(r.status===429&&retry<3&&(+r.headers.get('Retry-After')||2)<=15){await sleep((+r.headers.get('Retry-After')||2)*1000);return api(path,{method,query,body,raw},retry+1)}
  if(r.status===204||r.status===202)return null;
  const txt=await r.text();let j=null;try{j=txt?JSON.parse(txt):null}catch(e){j=null}
  if(!r.ok){const er=j&&j.error;throw new ApiError(r.status,(er&&er.message)||('Fehler '+r.status),er&&er.reason)}
  return j;
}
/* alle Seiten einer Liste laden (bis max Einträge) */
async function pages(path,query,max=1000,pick=j=>j){
  let out=[],j=pick(await api(path,{query}));
  while(j){out=out.concat(j.items||[]);if(out.length>=max||!j.next)break;j=pick(await api(j.next))}
  return out.slice(0,max);
}

/* =====================================================================
   Datenmodell: alles im Rad ist ein "Item"
   ===================================================================== */
const PAL=[["#1b1446","#6b3cff","#ff7ad9"],["#0d2a33","#1f8a8a","#f2c14e"],["#2b0f12","#c2412d","#ffb38a"],["#101820","#3d5afe","#9ee7ff"],["#1a1d12","#7a8f2a","#e9f5a1"],["#24101f","#8e2d6f","#ffcf6b"],["#0f1a2e","#ff5e3a","#ffd3a8"],["#14201b","#2fbf71","#c7ffe0"],["#20140c","#d9822b","#fff0c2"],["#160f24","#4b2bd1","#38f2d0"],["#1e1e24","#9aa0b5","#ff4f6d"],["#081a26","#0e7cd1","#f6f0e6"],["#271129","#ff3d8b","#7dd3fc"],["#1b1608","#c9a227","#2f2a1a"]];
const KIND={album:'Album',single:'Single',compilation:'Compilation',playlist:'Playlist',artist:'Künstler',show:'Podcast',audiobook:'Hörbuch',track:'Song',episode:'Folge'};
const ITEMS=new Map(); // uri -> item (damit dasselbe Album überall dasselbe Objekt ist)
let ME=null,MYID='';
function pickImg(images,want=300){if(!images||!images.length)return null;const s=images.slice().sort((a,b)=>(a.width||640)-(b.width||640));return (s.find(i=>(i.width||640)>=want)||s[s.length-1]).url}
function placeholder(it,p){it.colors=PAL[(p!=null?p:hash(it.id))%PAL.length];it.style=hash(it.id)%5;paint(it)}
function fromAlbum(a){if(!a)return null;const uri=a.uri;if(ITEMS.has(uri))return ITEMS.get(uri);
  const it={id:a.id,uri,type:'album',title:a.name,artist:(a.artists||[]).map(x=>x.name).join(', '),artists:(a.artists||[]).map(x=>({id:x.id,name:x.name})),kind:KIND[a.album_type]||'Album',cover:pickImg(a.images,300),coverL:pickImg(a.images,640),total:a.total_tracks,release:a.release_date,tracks:null};
  if(!it.cover)placeholder(it);ITEMS.set(uri,it);return it}
function fromPlaylist(p){if(!p)return null;const uri=p.uri;if(ITEMS.has(uri)){const o=ITEMS.get(uri);if(p.snapshot_id)o.snap=p.snapshot_id;return o}
  const own=p.owner&&p.owner.id===MYID;
  const it={id:p.id,uri,type:'playlist',title:p.name,artist:own?'Playlist · von dir':'Playlist · '+((p.owner&&p.owner.display_name)||'Spotify'),kind:'Playlist',own,collab:!!p.collaborative,cover:pickImg(p.images,300),coverL:pickImg(p.images,640),total:(p.items&&p.items.total)||(p.tracks&&p.tracks.total)||0,snap:p.snapshot_id,tracks:null};
  if(!it.cover){it.colors=PAL[hash(it.id)%PAL.length];it.style=hash(it.id)%5;paint(it)}ITEMS.set(uri,it);return it}
function fromArtist(a){if(!a)return null;const uri=a.uri||('spotify:artist:'+a.id);if(ITEMS.has(uri)){const o=ITEMS.get(uri);if(a.images&&a.images.length&&o.painted){o.cover=pickImg(a.images,300);o.coverL=pickImg(a.images,640);o.painted=false}return o}
  const it={id:a.id,uri,type:'artist',title:a.name,artist:(a.genres&&a.genres.length)?a.genres.slice(0,2).join(', '):'Künstler',kind:'Künstler',round:true,cover:pickImg(a.images,300),coverL:pickImg(a.images,640),tracks:[],items:null,stats:''};
  if(!it.cover){it.colors=PAL[hash(it.id)%PAL.length];it.style='artist';paint(it);it.painted=true}ITEMS.set(uri,it);return it}
function fromShow(s){if(!s)return null;const uri=s.uri;if(ITEMS.has(uri))return ITEMS.get(uri);
  const it={id:s.id,uri,type:'show',title:s.name,artist:s.publisher||'Podcast',kind:'Podcast',cover:pickImg(s.images,300),coverL:pickImg(s.images,640),tracks:null};
  if(!it.cover)placeholder(it);ITEMS.set(uri,it);return it}
function fromBook(b){if(!b)return null;const uri=b.uri;if(ITEMS.has(uri))return ITEMS.get(uri);
  const it={id:b.id,uri,type:'audiobook',title:b.name,artist:(b.authors||[]).map(x=>x.name).join(', ')||'Hörbuch',kind:'Hörbuch',cover:pickImg(b.images,300),coverL:pickImg(b.images,640),tracks:null};
  if(!it.cover)placeholder(it);ITEMS.set(uri,it);return it}
function trackOf(t,album){if(!t)return null;const al=t.album||album;
  if(t.type==='episode')return{t:t.name,a:(t.show&&t.show.name)||'',s:Math.round((t.duration_ms||0)/1000),uri:t.uri,id:t.id,cover:pickImg(t.images||(t.show&&t.show.images),300)||(album&&album.cover),albumName:(t.show&&t.show.name)||'',episode:true,albumUri:t.show&&t.show.uri};
  return{t:t.name,a:(t.artists||[]).map(x=>x.name).join(', '),artists:(t.artists||[]).map(x=>({id:x.id,name:x.name})),s:Math.round((t.duration_ms||0)/1000),uri:t.uri,id:t.id,cover:al?(al.images?pickImg(al.images,300):al.cover):null,coverL:al?(al.images?pickImg(al.images,640):(al.coverL||al.cover)):null,albumName:al?(al.name||al.title):'',albumUri:al&&al.uri,local:t.is_local}}

/* Lieblingssongs, Profil, Erstellen */
const LIKED_PL={id:'liked',uri:'liked',type:'liked',title:'Lieblingssongs',artist:'Playlist · von dir',kind:'Playlist',style:'liked',colors:["#1d1250","#5b3df5","#ff8fc7"],tracks:null,fixed:true,own:true};
const CREATE=[
 {id:"c1",title:"Neue Playlist",artist:"Leer starten und Songs sammeln",kind:"Erstellen",colors:["#1a1a22","#3a3a48","#ffffff"],style:"plus",tracks:[],create:true},
 {id:"c2",title:"Gemeinsame Playlist",artist:"Mit Freunden zusammen befüllen",kind:"Erstellen",colors:["#151a24","#2e3d5c","#cfe0ff"],style:"plus",tracks:[],create:true}
];
let LIB={playlists:[],albums:[],artists:[],shows:[],books:[]};
let RECENT=[]; // zuletzt gehörte Items (Alben/Playlists)
let SECTIONS_ALL=[],SECTIONS_MUSIC=[];
let libSub='all',libSort=store.get('cs-sort','recent');
const LIKED=new Set(); // gelikte Track-URIs (Cache)
let likedTotal=0;

/* =====================================================================
   Cover malen (Platzhalter, Bereiche, Erstellen, Lieblingssongs, Profil)
   ===================================================================== */
function paint(it){
  const S=400,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d');const r=rng(hash(it.id)+7);const [a,b,d]=it.colors;
  const lin=(x0,y0,x1,y1,s)=>{const l=g.createLinearGradient(x0,y0,x1,y1);s.forEach((col,i)=>l.addColorStop(i/(s.length-1),col));return l};
  if(it.style===0){g.fillStyle=lin(0,0,S,S,[a,b]);g.fillRect(0,0,S,S);const x=S*(.3+r()*.4),y=S*(.3+r()*.4);const rg=g.createRadialGradient(x,y,0,x,y,S*.55);rg.addColorStop(0,d);rg.addColorStop(1,'transparent');g.fillStyle=rg;g.fillRect(0,0,S,S);g.strokeStyle='rgba(255,255,255,.55)';g.lineWidth=2;g.beginPath();g.arc(S*(.2+r()*.6),S*(.2+r()*.6),S*(.12+r()*.2),0,7);g.stroke()}
  else if(it.style===1){g.fillStyle=a;g.fillRect(0,0,S,S);g.save();g.translate(S/2,S/2);g.rotate(-.6+r()*1.2);for(let i=-6;i<7;i++){g.fillStyle=i%2?b:d;g.globalAlpha=.35+r()*.6;g.fillRect(-S,i*38,S*2,14+r()*22)}g.restore();g.globalAlpha=1;g.fillStyle=a;g.beginPath();g.arc(S*.5,S*.5,S*.16,0,7);g.fill()}
  else if(it.style===2){g.fillStyle=lin(0,0,0,S,[a,b]);g.fillRect(0,0,S,S);g.fillStyle=lin(0,S*.35,0,S*.85,[d,b]);g.beginPath();g.arc(S/2,S*.66,S*.3,0,7);g.fill();g.fillStyle=a;for(let i=0;i<7;i++){g.fillRect(0,S*.62+i*i*2.4+i*6,S,2+i*1.3)}}
  else if(it.style===3){g.fillStyle=a;g.fillRect(0,0,S,S);const n=9;for(let i=0;i<n;i++)for(let j=0;j<n;j++){const v=r();g.fillStyle=v<.5?b:d;g.globalAlpha=.4+v*.6;g.beginPath();g.arc(28+i*43,28+j*43,3+r()*15,0,7);g.fill()}g.globalAlpha=1}
  else if(it.style===4){g.fillStyle=lin(S,0,0,S,[b,a]);g.fillRect(0,0,S,S);for(let k=0;k<6;k++){g.strokeStyle=k%2?d:'rgba(255,255,255,.7)';g.globalAlpha=.5+r()*.5;g.lineWidth=4+r()*10;g.beginPath();const off=r()*6,amp=20+r()*40,y0=50+k*60;for(let x=0;x<=S;x+=8){const y=y0+Math.sin(x/50+off)*amp;x?g.lineTo(x,y):g.moveTo(x,y)}g.stroke()}g.globalAlpha=1}
  else if(it.style==="plus"){g.fillStyle=lin(0,0,S,S,[b,a]);g.fillRect(0,0,S,S);g.strokeStyle=d;g.lineWidth=14;g.lineCap='round';g.beginPath();g.moveTo(S/2,S*.36);g.lineTo(S/2,S*.64);g.moveTo(S*.36,S/2);g.lineTo(S*.64,S/2);g.stroke()}
  else if(it.style==="artist"){g.fillStyle=lin(0,0,S,S,[a,b]);g.fillRect(0,0,S,S);const rg=g.createRadialGradient(S*.5,S*.35,0,S*.5,S*.35,S*.6);rg.addColorStop(0,d+'aa');rg.addColorStop(1,'transparent');g.fillStyle=rg;g.fillRect(0,0,S,S);
    g.fillStyle='rgba(10,8,16,.55)';g.beginPath();g.arc(S/2,S*.42,S*.17,0,7);g.fill();g.beginPath();g.ellipse(S/2,S*1.02,S*.36,S*.34,0,0,7);g.fill()}
  else if(it.style==="liked"){g.fillStyle=lin(0,0,S,S,[a,b,d]);g.fillRect(0,0,S,S);g.save();g.translate(S/2,S*.42);g.scale(1.25,1.25);g.fillStyle='rgba(255,255,255,.95)';drawIcon(g,'heart');g.restore()}
  else if(it.style==="me"){g.fillStyle=lin(0,0,S,S,[d,b,a]);g.fillRect(0,0,S,S);g.fillStyle='rgba(255,255,255,.95)';g.font='800 130px Syne, Arial Black, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(initials(it.title),S/2,S/2+6);g.textAlign='left'}
  else if(it.style==="sec"){
    if(it.fromImg){g.filter='blur(18px) saturate(1.3)';g.drawImage(it.fromImg,-50,-50,S+100,S+100);g.filter='none';g.fillStyle='rgba(0,0,0,.32)';g.fillRect(0,0,S,S)}
    else{g.fillStyle=lin(0,0,S,S,[a,b]);g.fillRect(0,0,S,S);const rg=g.createRadialGradient(S*.7,S*.2,0,S*.7,S*.2,S*.8);rg.addColorStop(0,d+'99');rg.addColorStop(1,'transparent');g.fillStyle=rg;g.fillRect(0,0,S,S);
      if(it.icon){g.save();g.translate(S/2,S*.38);g.strokeStyle='rgba(255,255,255,.92)';g.fillStyle='rgba(255,255,255,.92)';g.lineWidth=11;g.lineCap='round';g.lineJoin='round';drawIcon(g,it.icon);g.restore()}}
  }
  for(let i=0;i<7000;i++){g.fillStyle=r()<.5?'rgba(255,255,255,.06)':'rgba(0,0,0,.08)';g.fillRect(r()*S,r()*S,1.4,1.4)}
  if(it.style==="sec"){g.textBaseline='bottom';g.fillStyle='#fff';const f=fitLines(g,it.title,'800',"Syne, Arial Black, sans-serif",36,20,S-48,3);let y=S-26;for(let k=f.lines.length-1;k>=0;k--){g.fillText(f.lines[k],24,y);y-=Math.round(f.size*1.1)}
    if(it.pre){g.font='700 15px Manrope, sans-serif';g.fillStyle='rgba(255,255,255,.75)';g.fillText(it.pre.toUpperCase(),24,y-2)}}
  else if(it.style==="artist"||it.style==="me"){}
  else if(it.style==="liked"){g.textBaseline='bottom';g.fillStyle='#fff';const f=fitLines(g,'Lieblingssongs','800','Syne, Arial Black, sans-serif',34,18,S-48,1);g.fillText(f.lines[0],24,S-26)}
  else if(it.style!=="plus")coverText(g,it,S,'rgba(255,255,255,.88)','rgba(255,255,255,.62)');
  try{it.cover=it.coverL=c.toDataURL('image/jpeg',.86)}catch(e){if(it.fromImg){it.fromImg=null;return paint(it)}}measure(it,c);
}
function initials(n){return String(n||'?').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join('')||'?'}
function fitLines(g,text,weight,family,start,min,maxW,maxLines){
  for(let s=start;s>=min;s--){const font=`${weight} ${s}px ${family}`;const lines=wrap(g,text,font,maxW);if(lines.length<=maxLines&&lines.every(l=>g.measureText(l).width<=maxW))return{lines,size:s}}
  g.font=`${weight} ${min}px ${family}`;return{lines:wrap(g,text,g.font,maxW).slice(0,maxLines),size:min}}
function coverText(g,it,S,c1,c2){const maxW=S-44;g.textBaseline='bottom';
  const a=fitLines(g,String(it.artist||'').split(' · ').pop(),'600','Manrope, sans-serif',15,11,maxW,1);g.fillStyle=c2;g.fillText(a.lines[0],22,S-18);
  const t=fitLines(g,String(it.title).toUpperCase(),'800','Syne, Arial Black, sans-serif',25,15,maxW,2);g.fillStyle=c1;let y=S-40;for(let k=t.lines.length-1;k>=0;k--){g.fillText(t.lines[k],22,y);y-=Math.round(t.size*1.12)}}
function wrap(g,text,font,maxW){g.font=font;const words=String(text).split(' ');const out=[];let line='';for(const w of words){const t=line?line+' '+w:w;if(g.measureText(t).width>maxW&&line){out.push(line);line=w}else line=t}out.push(line);return out}
function drawIcon(g,ic){g.beginPath();
  if(ic==='clock'){g.arc(0,0,62,0,7);g.moveTo(0,0);g.lineTo(0,-38);g.moveTo(0,0);g.lineTo(30,14);g.stroke()}
  else if(ic==='eq'){[34,70,48,86,40].forEach((h,i)=>{const x=-64+i*32;g.moveTo(x,h/2);g.lineTo(x,-h/2)});g.stroke()}
  else if(ic==='spark'){g.lineWidth=0;g.moveTo(0,-70);g.quadraticCurveTo(8,-8,70,0);g.quadraticCurveTo(8,8,0,70);g.quadraticCurveTo(-8,8,-70,0);g.quadraticCurveTo(-8,-8,0,-70);g.fill();g.beginPath();g.moveTo(52,-58);g.quadraticCurveTo(55,-49,64,-46);g.quadraticCurveTo(55,-43,52,-34);g.quadraticCurveTo(49,-43,40,-46);g.quadraticCurveTo(49,-49,52,-58);g.fill()}
  else if(ic==='globe'){g.lineWidth=8;g.arc(0,0,62,0,7);g.moveTo(0,-62);g.ellipse(0,0,26,62,0,-Math.PI/2,Math.PI*1.5);g.moveTo(-62,0);g.lineTo(62,0);g.moveTo(-52,-30);g.quadraticCurveTo(0,-20,52,-30);g.moveTo(-52,30);g.quadraticCurveTo(0,20,52,30);g.stroke()}
  else if(ic==='waves'){g.arc(0,20,10,0,7);g.fill();g.beginPath();[32,56,80].forEach(r=>{g.moveTo(r*Math.cos(-2.4),20+r*Math.sin(-2.4));g.arc(0,20,r,-2.4,-.74)});g.stroke()}
  else if(ic==='heart'){g.moveTo(0,52);g.bezierCurveTo(-90,-6,-46,-74,0,-26);g.bezierCurveTo(46,-74,90,-6,0,52);g.fill()}
  else if(ic==='disc'){g.arc(0,0,64,0,7);g.stroke();g.beginPath();g.arc(0,0,20,0,7);g.stroke();g.beginPath();g.arc(0,0,4,0,7);g.fill()}
  else if(ic==='mic'){g.lineWidth=10;g.moveTo(-22,-30);g.arc(0,-30,22,Math.PI,0);g.lineTo(22,10);g.arc(0,10,22,0,Math.PI);g.closePath();g.stroke();g.beginPath();g.moveTo(-42,4);g.quadraticCurveTo(-40,48,0,50);g.quadraticCurveTo(40,48,42,4);g.moveTo(0,50);g.lineTo(0,70);g.stroke()}
  else if(ic==='chart'){g.lineWidth=12;g.moveTo(-50,40);g.lineTo(-50,10);g.moveTo(-15,40);g.lineTo(-15,-20);g.moveTo(20,40);g.lineTo(20,-5);g.moveTo(55,40);g.lineTo(55,-50);g.stroke()}
  else if(ic==='loop'){g.lineWidth=11;const a0=-Math.PI/2+.55,a1=-Math.PI/2+Math.PI*2-.35,R=54;g.arc(0,0,R,a0,a1);g.stroke();
    const ex=R*Math.cos(a1),ey=R*Math.sin(a1),tx=-Math.sin(a1),ty=Math.cos(a1),nx=Math.cos(a1),ny=Math.sin(a1);g.beginPath();
    g.moveTo(ex+tx*24,ey+ty*24);g.lineTo(ex-tx*6+nx*20,ey-ty*6+ny*20);g.lineTo(ex-tx*6-nx*20,ey-ty*6-ny*20);g.closePath();g.fill();
    g.beginPath();g.lineWidth=10;g.moveTo(0,-26);g.lineTo(0,2);g.lineTo(20,16);g.stroke()}
  else if(ic==='book'){g.lineWidth=10;g.moveTo(0,-40);g.quadraticCurveTo(-30,-58,-66,-48);g.lineTo(-66,44);g.quadraticCurveTo(-30,34,0,52);g.quadraticCurveTo(30,34,66,44);g.lineTo(66,-48);g.quadraticCurveTo(30,-58,0,-40);g.lineTo(0,52);g.stroke()}
}
/* Helligkeit + Farben eines Covers bestimmen (für Glow und Lesbarkeit) */
function measure(it,canvas){try{const m=document.createElement('canvas');m.width=m.height=10;const mg=m.getContext('2d');mg.drawImage(canvas,0,0,10,10);const px=mg.getImageData(0,0,10,10).data;let s=0,R=0,Gg=0,B=0,best=null,bs=-1;
  for(let i=0;i<px.length;i+=4){const r=px[i],g=px[i+1],b=px[i+2];s+=(.2126*r+.7152*g+.0722*b)/255;R+=r;Gg+=g;B+=b;const mx=Math.max(r,g,b),mn=Math.min(r,g,b),sat=mx?(mx-mn)/mx:0,score=sat*mx;if(score>bs){bs=score;best=[r,g,b]}}
  it.lum=s/100;const n=100,avg=[R/n,Gg/n,B/n];const hex=c=>'#'+c.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('');
  if(!it.colors)it.colors=[hex(avg.map(v=>v*.35)),hex(avg),hex(best&&bs>40?best:avg.map(v=>v*1.3+30))];else if(it.cover&&/^https?:/.test(it.cover))it.colors=[hex(avg.map(v=>v*.35)),hex(avg),hex(best&&bs>40?best:avg.map(v=>v*1.3+30))];
}catch(e){it.lum=it.lum==null?.3:it.lum;if(!it.colors)it.colors=PAL[hash(it.id||it.uri||'x')%PAL.length]}}
const analyzing=new Map();
function analyze(it){if(it.colors&&it.lum!=null)return Promise.resolve(it);if(!it.cover)return Promise.resolve(it);
  if(analyzing.has(it.cover))return analyzing.get(it.cover).then(()=>it);
  const p=new Promise(res=>{const img=new Image();img.crossOrigin='anonymous';img.onload=()=>{measure(it,img);res(it)};img.onerror=()=>{it.colors=it.colors||PAL[hash(it.id)%PAL.length];it.lum=.3;res(it)};img.src=it.cover});
  analyzing.set(it.cover,p);return p.then(()=>it)}
function loadImg(url){return new Promise((res,rej)=>{const i=new Image();i.crossOrigin='anonymous';i.onload=()=>res(i);i.onerror=rej;i.src=url})}

/* =====================================================================
   Zustand
   ===================================================================== */
let sleeveMix=0;
let list=[],els=[],pos=0,target=0,openMix=0,state='browse',openIdx=-1,focusIdx=-1,busy=false;
let tab='home',homeSub='all',query='';
let list2=[],els2=[],pos2=0,target2=0,rMix=0,rGoal=0,focus2=-1,fly=null,fromSec=false,secFade=0,secFadeGoal=0,secParent=null;
const flabel2=$('flabel2');
let playing=null; // {uri,t,a,s,dur,el,paused,ctx,cover,coverL,albumName,albumUri,episode}
let G={};
let pendingList=null;

function geo(){
  const Wd=app.clientWidth,Ht=app.clientHeight;const narrow=Wd<760;
  const base=narrow?Math.min(Math.max(Wd*.24,72),112):Math.min(Math.max(Ht*.27,104),400);
  const R=Ht*.62;const reach=narrow?Wd*.25:Math.max(Wd*.16,base*.75+30);
  G={W:Wd,H:Ht,narrow,base,R,reach,cx:reach-R,cx2:Wd-reach+R,cy:Ht*.56,step:(base*.8)/R};
  els2.forEach(e=>{e.style.width=e.style.height=base+'px'});
  flabel2.style.right=(reach+base*.68+14)+'px';
  app.style.setProperty('--lw',Math.max(160,Wd/2-(reach+base*.68+14)-28)+'px');flabel2.style.top=Ht*.56+'px';
  let recSize,recCx,recCy,tlL,tlT,tlW,tlH,compact=narrow;
  if(!narrow){recSize=Math.min(Ht*.47,Wd*.3);recCx=Wd-recSize/2-Wd*.06;recCy=G.cy;const gL=G.cx+R+base/2,gR=recCx-recSize/2,gap=gR-gL;tlW=Math.min(680,gap-2*Math.max(48,gap*.09));tlL=(gL+gR)/2-tlW/2;tlH=Math.min(Ht*.72,(Ht-112-G.cy)*2);tlT=Math.max(88,G.cy-tlH/2);if(tlW<250)compact=true}
  if(compact){recSize=Math.min(Wd*.5,Ht*.3);recCx=Wd*.62;recCy=Ht*.13+70+recSize/2;tlL=Math.max(16,Wd*.06);tlW=Wd-tlL*2;tlT=recCy+recSize/2+22;tlH=Ht-tlT-90}
  Object.assign(G,{recSize,recCx,recCy,tlL,tlT,tlW,tlH,compact});
  els.forEach(e=>{e.style.width=e.style.height=base+'px'});
  flabel.style.left=(G.cx+R+base*.68+14)+'px';flabel.style.top=G.cy+'px';
  {const gL=G.cx+R+base/2,gR=G.cx2-R-base/2,gap=gR-gL,pw=Math.min(680,gap-2*Math.max(48,gap*.09));G.tlOpen={left:tlL,top:tlT,width:tlW,height:tlH};G.tlProf=narrow||pw<230?null:{left:(gL+gR)/2-pw/2,top:tlT,width:pw,height:tlH}}
  placeTl(profTl&&G.tlProf?'prof':'open');
  $('shw').style.filter=`blur(${(recSize*.075).toFixed(1)}px)`;
  Object.assign(rec.style,{left:(recCx-recSize/2)+'px',top:(recCy-recSize/2)+'px',width:recSize+'px',height:recSize+'px'});
  if(state==='open'){rec.style.transition='none';rec.style.transform='none'}
}
function placeTl(mode){const b=mode==='prof'&&G.tlProf?G.tlProf:G.tlOpen;if(!b)return;tl.classList.toggle('prof',mode==='prof');
  tl.style.setProperty('--ts',mode==='prof'||G.compact?1:Math.max(1,Math.min(1.3,b.width/470)).toFixed(3));
  Object.assign(tl.style,{left:b.left+'px',top:b.top+'px',width:b.width+'px',height:b.height+'px'})}
/* Künstlerprofil im geteilten Bild: beliebte Songs in der Mitte, rechts bleibt das Rad mit seinen Alben */
/* Klick aufs Profil-Cover: es fährt nach links, in der Mitte die beliebten Songs, rechts bleibt das Album-Rad */
let profTl=null,profJ=-1;
function openProf(j,instant){const p=list2[j];if(!p||!G.tlProf){return}
  if(!instant)busy=true;profTl=p;profJ=j;
  /* erst fährt das Profil nach links, danach rücken die Alben hoch */
  {let k=j+1;while(list2[k]&&list2[k].divider)k++;if(list2[k]){if(instant)target2=k;else setTimeout(()=>{if(profTl===p&&state==='section')target2=k},720)}}secFadeGoal=1;labelGoal=1;back.classList.add('show');
  if(instant){secFade=1;fly=null}else fly={j,t0:performance.now(),dur:780,dir:1,prof:true};
  placeTl('prof');tl.classList.remove('closing','show','ready');renderTl(p);
  setTimeout(()=>{if(profTl===p&&state==='section'){tl.classList.add('show','ready');updSbar()}if(!instant)busy=false},instant?820:650);
  const showAt=Date.now()+(instant?820:650);
  if(!p.tracks)ensureTracks(p).catch(()=>{}).then(()=>{if(profTl===p&&state==='section'){renderTl(p);if(Date.now()>=showAt)tl.classList.add('show','ready')}});
  setTimeout(()=>{if(profTl===p)profAll(p).catch(()=>{})},1200)}
function closeProf(){if(!profTl||busy)return;busy=true;const s=list[openIdx];tl.classList.remove('show','ready');
  /* umgekehrt: erst rückt das Rad zurück, dann fährt das Profil wieder rein */
  fly={j:profJ,t0:performance.now()+600,dur:780,dir:-1,prof:true};target2=profJ;profJ=-1;secFadeGoal=0;labelGoal=(s&&s.round&&!G.compact)?0:1;focus2=-1;
  setTimeout(()=>{profTl=null;profJ=-1;busy=false},1420)}
function dropProf(){profTl=null;profJ=-1;if(fly&&fly.prof)fly=null}
function startTransform(){return `translate(${G.cx+G.R-G.recCx}px,${G.cy-G.recCy}px)`}
function startScale(){return `scale(${G.base/G.recSize})`}
const scl=$('scl');let mixGoal=0,labelMix=0,labelGoal=0;

/* =====================================================================
   Rad
   ===================================================================== */
function mkCv(it,onClick){const e=document.createElement('div');e.className='cv'+(it.round?' round':'');e.style.opacity=0;e._v=0;e._it=it;e.style.width=e.style.height=G.base+'px';e.setAttribute('role','button');e.setAttribute('aria-label',it.title);e.addEventListener('click',onClick);if(it.divider){e.classList.add('dv');e.innerHTML=`<span>${esc(it.title)}</span>`}wheel.appendChild(e);return e}
function lazyBg(e){if(e._it.divider)return;if(e._bg!==e._it.cover){e._bg=e._it.cover;e.style.backgroundImage=`url("${e._it.cover}")`}}
function setList(newList,spinIn,keep){
  els.forEach(e=>e.remove());list=newList;
  els=list.map((it,i)=>mkCv(it,()=>{if(i===openIdx&&state==='open')close();else if(i===openIdx&&state==='section')closeSection();else open(i)}));
  if(!keep){target=0;pos=spinIn?-4:0}
  focusIdx=-1;emptyEl.hidden=list.length>0;flabel.style.visibility=list.length?'visible':'hidden';
  emptyEl.textContent=tab==='search'?(query.trim()?'Nichts gefunden.':'Such nach Songs, Alben, Künstlern oder Podcasts.'):tab==='library'?'Hier ist noch nichts.':'Gerade nichts da.';
}
/* Liste austauschen, ohne dass das Rad springt (z. B. wenn im Hintergrund weitere Einträge geladen wurden) */
function refreshList(){if(state!=='browse'||switching||busy)return false;const cur=list[clampT(Math.round(target))];const nl=listFor();if(nl.length===list.length&&nl.every((x,i)=>x===list[i]))return true;pendingList={nl,cur};return true}
function applyPending(){const {nl,cur}=pendingList;pendingList=null;if(state!=='browse'||switching)return;let k=cur?nl.indexOf(cur):0;if(k<0)k=Math.min(Math.round(target),nl.length-1);setList(nl,false,true);pos=target=Math.max(0,k)}
function clampT(v){return Math.max(0,Math.min(list.length-1,v))}

let bgFront=$('bgA'),bgBack=$('bgB'),bgTimer;
function setFocus(i){const it=list[i];if(!it)return;
  flabel.querySelector('.k').textContent=(tab==='search'&&!query.trim()?'Zuletzt gesucht · ':'')+it.kind;
  flabel.querySelector('.h').textContent=it.song?'Klick oder Enter zum Abspielen':'Klick oder Enter zum Öffnen';flabel.querySelector('h1').textContent=it.title;flabel.querySelector('.a').textContent=it.artist;
  setBg(it)}
function setBg(it){clearTimeout(bgTimer);bgTimer=setTimeout(()=>{analyze(it).then(()=>{
  bgBack.style.backgroundImage=`url("${it.cover}")`;bgBack.classList.add('on');bgFront.classList.remove('on');[bgFront,bgBack]=[bgBack,bgFront];app.style.setProperty('--glow',(it.colors||PAL[0])[2]);bgItem=it;if(fsp.hidden)setTheme(it);
  const l=it.lum==null?.3:it.lum;app.style.setProperty('--sh1',Math.max(.12,Math.min(.55,.12+(l-.42)*1.1)).toFixed(3));app.style.setProperty('--sh2',Math.max(.6,Math.min(.78,.6+(l-.42)*.45)).toFixed(3))})},150)}
/* Farbe der Fensterleiste (Schließen/Minimieren) an den Hintergrund anpassen */
const themeMeta=document.querySelector('meta[name="theme-color"]');
let themeSeq=0,bgItem=null;
function setTheme(it,fs){if(!themeMeta)return;const my=++themeSeq;
  const fallback=()=>{const c=(it.colors||PAL[0])[0];if(my===themeSeq&&c)themeMeta.content=c};
  if(!it.cover){fallback();return}
  loadImg(it.cover).then(img=>{if(my!==themeSeq)return;
    /* Hintergrund klein nachrechnen (gleiche Größe, Unschärfe, Abdunklung wie im CSS) und die Farbe oben rechts ablesen */
    const W=app.clientWidth,H=app.clientHeight,k=200/W,w=200,h=Math.max(1,Math.round(H*k));
    const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');
    g.fillStyle='#0c0b11';g.fillRect(0,0,w,h);
    const zf=fs?1:1.1,bw=1.3*w*zf,bh=1.3*h*zf,bx=(w-bw)/2,by=(h-bh)/2,sc=Math.max(bw/img.width,bh/img.height),iw=img.width*sc,ih=img.height*sc;
    g.save();g.beginPath();g.rect(0,0,w,h);g.clip();g.filter=fs?`blur(${(90*k).toFixed(2)}px) saturate(1.6)`:`blur(${(80*1.1*k).toFixed(2)}px) saturate(1.5)`;g.globalAlpha=fs?.9:.95;g.drawImage(img,bx+(bw-iw)/2,by+(bh-ih)/2,iw,ih);g.restore();
    const px=g.getImageData(Math.round(w-75*k),Math.round(16*k),1,1).data;
    const l=it.lum==null?.3:it.lum,s1=fs?.2:Math.max(.12,Math.min(.55,.12+(l-.42)*1.1)),s2=fs?.65:Math.max(.6,Math.min(.78,.6+(l-.42)*.45));
    const dx=fs?(1-75/W-.3)/1.2:(1-75/W-.75)/1.3,dy=(16/H-.5),t=Math.min(1,Math.hypot(dx,dy)),a=s1+(s2-s1)*t;
    const gl=fs?null:/^#([0-9a-f]{6})$/i.exec((it.colors||PAL[0])[2]),gc=gl?[0,2,4].map(o=>parseInt(gl[1].substr(o,2),16)):[0,0,0],gm=gl?.22:0;
    const out=[0,1,2].map(q=>{let v=px[q]*(1-a)+[8,7,12][q]*a;v=v*(1-gm)+gc[q]*gm;return Math.max(0,Math.min(255,Math.round(v)))});
    themeMeta.content='#'+out.map(x=>x.toString(16).padStart(2,'0')).join('')}).catch(fallback)}
function buildRight(items,spinIn){els2.forEach(e=>e.remove());list2=items;els2=items.map((it,j)=>mkCv(it,()=>pick(j)));target2=0;pos2=spinIn?-3:0;focus2=-1}
function clamp2(v){return Math.max(0,Math.min(list2.length-1,v))}
function ease(p){return p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2}
/* Cover eines Eintrags überall neu setzen, wo er gerade sichtbar ist */
function refreshCover(it){[...els,...els2].forEach(e=>{if(e._it===it)lazyBg(e)});if(list[openIdx]===it&&(state==='open'||state==='closing'))labelEl.style.backgroundImage=`url("${it.coverL||it.cover}")`}

let lastT=0,dragging=false,motion=0,mixRate=.07;
let fwd=null;const fwdEl=$('fwd');
fwdEl.addEventListener('click',()=>{const f=fwd;if(!f)return;fwd=null;fwdEl.classList.remove('show');
  if(f.type==='pick'&&state==='section')pick(f.j);else if(state==='browse'&&f.list===list)open(f.idx)});
function hideEl(e){if(e._v!==0){e._v=0;e.style.opacity=0;e.style.pointerEvents='none'}}
function frame(t){
  const dt=Math.min(64,lastT?t-lastT:16.67);lastT=t;const L=r=>1-Math.pow(1-r,dt/16.67);
  if(pendingList)applyPending();
  if(fly&&fly.dir>0&&!fly.prof&&t-fly.t0>=fly.dur)finishFly();
  try{tickPlay(dt)}catch(e){if(!frame.warned){console.error('Player-Fehler:',e);frame.warned=true}}
  if(switching){
    const dts=dt/1000,rem=Math.abs(target-pos);
    if(!swBrake&&rem<=SW_BR&&swV>.5){swBrake={p0:pos,dist:target-pos,t0:t,T:Math.max(.35,3*rem/swV)*1000}}
    if(swBrake){const u=Math.min(1,(t-swBrake.t0)/swBrake.T);pos=swBrake.p0+swBrake.dist*(1-Math.pow(1-u,3));if(u>=1)pos=target}
    else{swV=Math.min(swV+swAcc*dts,swMax);pos+=Math.sign(target-pos)*Math.min(rem,swV*dts)}
    if(Math.abs(target-pos)<.001){swBrake=null;els.forEach(e=>e.remove());els=[];vix=null;setList(swNext,false);pos=target=0;switching=false;labelGoal=0;if(swCb){const c=swCb;swCb=null;setTimeout(c,120)}}
  }else{pos+=(target-pos)*L(dragging?.3:.085);if(Math.abs(target-pos)<.0004)pos=target}
  pos2+=(target2-pos2)*L(dragging?.3:.085);if(Math.abs(target2-pos2)<.0004)pos2=target2;
  rMix+=(rGoal-rMix)*L(.08);secFade+=(secFadeGoal-secFade)*L(.12);
  openMix+=(mixGoal-openMix)*L(mixRate);labelMix+=(labelGoal-labelMix)*L(.08);
  const sg=(state==='open'&&G.compact)?1:0;sleeveMix+=(sg-sleeveMix)*L(.22);
  const {cx,cy,R,step,base}=G;
  const mGoal=dragging?1:Math.min(1,Math.abs(target-pos)*3);motion+=(mGoal-motion)*L(mGoal>motion?.3:.1);
  for(let i=0;i<els.length;i++){
    const d=(vix?vix[i]:i)-pos,th=d*step,e=els[i];
    if(Math.abs(th)>1.75){hideEl(e);continue}
    const x=cx+R*Math.cos(th),y=cy+R*Math.sin(th);
    const k=1-Math.min(Math.abs(d),5)*.075;
    let op=Math.max(0,1-Math.pow(Math.abs(th)/1.7,2));
    if(i===openIdx)op*=(1-sleeveMix)*(1-secFade);else op*=1-openMix;
    if(op<.002){hideEl(e);continue}
    e._v=1;lazyBg(e);
    e.style.opacity=op.toFixed(3);e.style.pointerEvents=((state==='browse'&&!switching&&op>.2)||(i===openIdx&&(state==='open'||state==='section')&&op>.5))?'auto':'none';
    e.style.zIndex=100-Math.round(Math.abs(d)*4);
    const ad=Math.abs(d),dim=1-Math.min(ad,1.5)*(.16+.3*motion),bl=Math.min(ad,1)*2.6*motion;
    e.style.filter=(dim<.995||bl>.05)?`brightness(${dim.toFixed(3)})${bl>.05?` blur(${bl.toFixed(2)}px)`:''}`:'';
    e.style.transform=`translate3d(${(x-base/2).toFixed(1)}px,${(y-base/2).toFixed(1)}px,0) scale(${k.toFixed(3)})`;
  }
  const m2=Math.min(1,Math.abs(target2-pos2)*3);
  for(let j=0;j<els2.length;j++){
    const e=els2[j];
    if(fly&&fly.j===j){const p=Math.max(0,Math.min(1,(t-fly.t0)/fly.dur)),q=fly.dir>0?ease(p):1-ease(p);const d=j-pos2,th=d*step;
      const wx=G.cx2-R*Math.cos(th),wy=cy+R*Math.sin(th),wk=1-Math.min(Math.abs(d),5)*.075,sx=cx+R,sy=cy;
      const x=wx+(sx-wx)*q,y=wy+(sy-wy)*q,k=wk+(1-wk)*q;
      e._v=1;lazyBg(e);e.style.opacity=1;e.style.zIndex=300;e.style.filter='';e.style.pointerEvents='none';
      e.style.transform=`translate3d(${(x-base/2).toFixed(1)}px,${(y-base/2).toFixed(1)}px,0) scale(${k.toFixed(3)})`;
      if(p>=1&&(fly.dir<0||fly.prof))fly=null;continue}
    if(profTl&&profJ===j){e._v=1;lazyBg(e);e.style.opacity=fly&&!fly.prof?Math.max(0,1-(t-fly.t0)/300).toFixed(3):1;e.style.zIndex=300;e.style.filter='';e.style.pointerEvents=state==='section'?'auto':'none';
      e.style.transform=`translate3d(${(cx+R-base/2).toFixed(1)}px,${(cy-base/2).toFixed(1)}px,0)`;continue}
    const d=j-pos2,th=d*step;
    if(Math.abs(th)>1.75){hideEl(e);continue}
    const x=G.cx2-R*Math.cos(th),y=cy+R*Math.sin(th),k=1-Math.min(Math.abs(d),5)*.075;
    const op=Math.max(0,1-Math.pow(Math.abs(th)/1.7,2))*rMix;
    if(op<.002){hideEl(e);continue}
    e._v=1;lazyBg(e);
    e.style.opacity=op.toFixed(3);e.style.pointerEvents=(state==='section'&&op>.2)?'auto':'none';
    e.style.zIndex=100-Math.round(Math.abs(d)*4);
    const ad=Math.abs(d),dim=1-Math.min(ad,1.5)*(.16+.3*m2),bl=Math.min(ad,1)*2.6*m2;
    e.style.filter=(dim<.995||bl>.05)?`brightness(${dim.toFixed(3)})${bl>.05?` blur(${bl.toFixed(2)}px)`:''}`:'';
    e.style.transform=`translate3d(${(x-base/2).toFixed(1)}px,${(y-base/2).toFixed(1)}px,0) scale(${k.toFixed(3)})`;
  }
  const f2=clamp2(Math.round(pos2));if(state==='section'&&list2.length&&f2!==focus2){focus2=f2;const it=list2[f2],sec=list[openIdx];
    flabel2.querySelector('.k').textContent=(sec&&sec.type!=='artist'&&sec.type!=='me'?sec.title+' · ':'')+it.kind;flabel2.querySelector('h1').textContent=it.title;flabel2.querySelector('.a').textContent=it.artist;flabel2.classList.toggle('dv',!!it.divider);if(!it.divider&&!profTl)setBg(it);}
  flabel2.style.opacity=(profTl?0:1)*(rMix*(1-Math.min(1,Math.abs(target2-pos2)*1.4)*.6)).toFixed(3);
  flabel2.style.transform=`translate(${((1-rMix)*G.base*.5).toFixed(1)}px,-50%)`;
  const f=clampT(Math.round(pos));if(!switching&&f!==focusIdx&&list.length&&state==='browse'){focusIdx=f;setFocus(f)}
  flabel.style.opacity=((1-labelMix)*(1-Math.min(1,Math.abs(target-pos)*1.4)*.6)).toFixed(3);
  flabel.style.transform=`translate(${(-labelMix*G.base*.9).toFixed(1)}px,-50%)`;
  clipShadow();
  {const sp=state==='section'||state==='secfly'||state==='secclose';if(sp!==app.classList.contains('split'))app.classList.toggle('split',sp)}
  const fv=!!fwd&&!busy&&!switching&&((state==='browse'&&fwd.list===list&&!back.classList.contains('show'))||(state==='section'&&fwd.type==='pick'));
  if(fv!==fwdEl.classList.contains('show'))fwdEl.classList.toggle('show',fv);
  if(fv)fwdEl.style.left=back.classList.contains('show')?'':'max(18px,calc(env(safe-area-inset-left,0px) + 18px))';
  requestAnimationFrame(frame);
}
const shs=$('shs');
function clipShadow(){
  if(state==='browse'||openIdx<0||!els[openIdx]){shs.style.clipPath='';return}
  const r=scl.getBoundingClientRect();if(!r.width)return;
  const c=els[openIdx].getBoundingClientRect(),k=G.recSize/r.width,S=G.recSize;
  const ax=((c.left-r.left)*k).toFixed(1),ay=((c.top-r.top)*k).toFixed(1),bx=((c.right-r.left)*k).toFixed(1),by=((c.bottom-r.top)*k).toFixed(1);
  shs.style.clipPath=`path(evenodd,'M0 0H${S}V${S}H0Z M${ax} ${ay}H${bx}V${by}H${ax}Z')`;
}

/* =====================================================================
   Songlisten laden
   ===================================================================== */
async function ensureTracks(it,quiet){
  if(it.tracks){if(it._quiet&&!quiet){it._quiet=false;checkLiked(it.tracks.filter(t=>!t.episode&&!t.local).map(t=>t.uri))}return it}
  if(it._loading)return it._loading;
  it._loading=(async()=>{
    try{
      if(it.type==='album'){const r=await pages(`/albums/${it.id}/tracks`,{limit:50},600);it.tracks=r.map(t=>trackOf(t,it)).filter(Boolean)}
      else if(it.type==='playlist'){
        try{const r=await pages(`/playlists/${it.id}/items`,{limit:50,additional_types:'track,episode'},5000);it.tracks=r.map(e=>trackOf(e.item||e.track)).filter(t=>t&&t.uri);it.total=it.tracks.length}
        catch(e){if(e.status===403||e.status===404){it.blocked=true;it.tracks=[]}else throw e}}
      else if(it.type==='liked'){const r=await pages('/me/tracks',{limit:50},10000);it.tracks=r.map(e=>{const t=trackOf(e.track);if(t)t.added=Date.parse(e.added_at)||0;return t}).filter(Boolean);it.tracks.forEach(t=>{LIKED.add(t.uri);KNOWN.add(t.uri)});likedTotal=it.tracks.length}
      else if(it.type==='show'){const r=await pages(`/shows/${it.id}/episodes`,{limit:50},300);it.tracks=r.filter(Boolean).map(ep=>({t:ep.name,a:it.title,s:Math.round((ep.duration_ms||0)/1000),uri:ep.uri,id:ep.id,cover:pickImg(ep.images,300)||it.cover,coverL:pickImg(ep.images,640)||it.coverL,albumName:it.title,albumUri:it.uri,episode:true}))}
      else if(it.type==='forgot'){it.tracks=await forgottenTracks()}
      else if(it.type==='stats'){it.tracks=statsTracks(it.range)}
      else if(it.type==='artistprof'){const a=it.ref,out=[],names=new Set();
        for(const off of [0,10,20]){let r;try{r=await api('/search',{query:{q:`artist:"${a.title}"`,type:'track',limit:10,offset:off}})}catch(e){if(off)break;throw e}
          const items=(r.tracks&&r.tracks.items||[]).filter(Boolean);items.filter(t=>(t.artists||[]).some(x=>x.id===a.id)).forEach(t=>{const k=t.name.toLowerCase().replace(/\s*[-(].*$/,'');if(names.has(k))return;names.add(k);const tr=trackOf(t);tr.pop=t.popularity||0;out.push(tr)});
          if(items.length<10||out.length>=20)break}
        out.sort((x,y)=>y.pop-x.pop);it.tracks=out.slice(0,20)}
      else if(it.type==='audiobook'){const r=await pages(`/audiobooks/${it.id}/chapters`,{limit:50},500);it.tracks=r.filter(Boolean).map(ch=>({t:ch.name,a:it.artist,s:Math.round((ch.duration_ms||0)/1000),uri:ch.uri,id:ch.id,cover:it.cover,coverL:it.coverL,albumName:it.title,albumUri:it.uri,episode:true}))}
      else it.tracks=[];
    }catch(e){it.loadError=e.message||'Konnte nicht geladen werden';it.tracks=null;throw e}
    finally{it._loading=null}
    if(quiet){it._quiet=true;return it}
    checkLiked(it.tracks.filter(t=>!t.episode&&!t.local).map(t=>t.uri));
    return it})();
  return it._loading;
}

/* =====================================================================
   Tracklist
   ===================================================================== */
function fmt(s){s=Math.max(0,Math.floor(s||0));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=String(s%60).padStart(2,'0');return h?`${h}:${String(m).padStart(2,'0')}:${x}`:`${m}:${x}`}
function isOwn(it){return !!it&&(it.type==='liked'||(it.type==='playlist'&&(it.own||it.collab)))}
function renderTl(it){
  if(it.type==='stats')it.tracks=statsTracks(it.range);
  const tracks=it.tracks;const isMix=it.type!=='album';
  const tot=tracks?tracks.reduce((a,t)=>a+t.s,0):0;const n=tracks?tracks.length:(it.total||0);
  const unit=it.type==='show'?'Folgen':it.type==='audiobook'?'Kapitel':n===1?'Song':'Songs';
  let by='';
  if(it.type==='artistprof')by=esc(it.ref.stats||'Künstler');
  else if(it.type==='album'&&it.artists&&it.artists.length)by=it.artists.map(a=>`<a class="art" href="#" data-artist="${esc(a.id)}">${esc(a.name)}</a>`).join(', ');
  else by=esc(String(it.artist||'').split(' · ').pop());
  const year=it.release?' · '+it.release.slice(0,4):'';
  const meta=it.type==='artistprof'?`${n?n+' Songs · ':''}danach alles von ${esc(it.ref.title)}`:it.type==='stats'?statsMeta(it.range):it.type==='forgot'?`aus deinen Lieblingssongs${n?` · ${n} Songs`:''}`:it.create?esc(it.artist):`${by}${year}${n?` · ${n} ${unit}`:''}${tot?` · ${tot>=3600?Math.floor(tot/3600)+' Std. '+Math.round(tot%3600/60):Math.round(tot/60)} Min`:''}`;
  const nv=Math.min(n||1,14);tl.style.setProperty('--n',nv);
  let rows;
  if(it.create)rows=createForm(it);
  else if(it.loadError&&!tracks)rows=`<li class="note">Die Songs konnten gerade nicht geladen werden. ${esc(it.loadError)}</li>`;
  else if(!tracks)rows=`<li class="lrow"><i class="ld"></i>Lädt Songs …</li>`;
  else if(it.blocked)rows=`<li class="note">Spotify gibt die Songliste dieser Playlist für eigene Apps nicht mehr frei. Abspielen geht trotzdem.</li>`;
  else if(!tracks.length)rows=`<li class="note">${it.type==='stats'?'Für diesen Zeitraum ist noch nichts aufgezeichnet. Clean Spotify schreibt ab jetzt mit, was du hörst: alles, solange die App offen ist, und bei jedem Start zusätzlich die letzten 50 Songs aus Spotify.':it.type==='forgot'?'Gerade gibt es keine vergessenen Lieblingssongs. Du hörst offenbar alles regelmäßig.':it.type==='liked'?'Noch keine Lieblingssongs. Tipp beim Drüberfahren auf das Herz an einem Song.':it.own?'Noch keine Songs. Füg welche über das Plus an einem Song hinzu.':'Hier ist nichts drin.'}</li>`;
  else rows=tracks.map((t,i)=>{const acts=t.episode||t.local?'':`<i class="lk${LIKED.has(t.uri)?' on':''}" data-a="like" title="Gefällt mir">${ICON_HEART}</i><i data-a="more" title="Mehr">${ICON_PLUS}</i>`;
    return `<li><button class="row" style="--i:${Math.min(i,14)};--r:${Math.max(0,nv-1-i)}" data-t="${i}"><span class="no">${String(i+1).padStart(2,'0')}</span><span class="tt"><b>${esc(t.t)}</b>${isMix&&t.a?`<small>${esc(t.a)}</small>`:''}</span><span class="ra">${acts}</span><span class="d">${it.type==='stats'?t.count+'×':fmt(t.s)}</span></button></li>`}).join('');
  const own=isOwn(it);const canPlay=!it.create&&(it.blocked||(tracks&&tracks.length)||(!tracks&&!it.loadError));
  const canAdd=own&&!it.fixed&&it.type==='playlist'&&!!tracks;
  if(canAdd&&it._adding==null&&!tracks.length)it._adding=true;
  const adding=canAdd&&it._adding;
  if(adding)rows=addRows(it);
  const acts=(canPlay&&!adding?`<button class="btn" id="pbig">${ICON_PLAY}<span>Abspielen</span></button>${it.type==='show'||it.type==='audiobook'?'':`<button class="btn ghost" id="pshuf">${ICON_SHUF}<span>Zufall</span></button>`}`:'')
    +(canAdd?(adding?(tracks.length?`<button class="btn" id="padd"><span>Fertig</span></button>`:''):`<button class="btn ghost icon" id="padd" aria-label="Songs hinzufügen" title="Songs hinzufügen">${ICON_PLUS}</button>`):'')
    +(own&&!it.fixed&&!it.create?`<button class="btn ghost icon" id="pedit" aria-label="Playlist bearbeiten"><svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>`:'');
  const rng=it.type==='stats'?`<div class="rng">${[['month','Dieser Monat'],['year','Dieses Jahr'],['all','Gesamt']].map(([k,l])=>`<button class="chip" data-r="${k}" aria-pressed="${it.range===k}">${l}</button>`).join('')}</div>`:'';
  tl.innerHTML=`<div class="tl-head"><div class="k">${esc(it.kind)}</div><h2 id="tltitle">${esc(it.type==='artistprof'?'Beliebte Songs':it.title)}</h2><div class="m">${meta}</div>${rng}${acts?`<div class="acts">${acts}</div>`:''}${adding?`<label class="addq"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><input id="addq" type="search" placeholder="Songs für diese Playlist suchen" autocomplete="off" value="${esc(it._addQ||'')}"></label>`:''}</div><ol class="rows">${rows}</ol>`;
  tl.querySelectorAll('.rng [data-r]').forEach(b=>b.addEventListener('click',()=>{if(it.range===b.dataset.r)return;it.range=b.dataset.r;renderTl(it);tl.classList.add('show')}));
  const pa=$('padd');if(pa)pa.addEventListener('click',()=>{it._adding=!adding;renderTl(it);tl.classList.add('show');if(it._adding)setTimeout(()=>{const q=$('addq');if(q)q.focus()},30)});
  const aq=$('addq');if(aq){aq.addEventListener('keydown',e=>e.stopPropagation());aq.addEventListener('input',()=>{it._addQ=aq.value;addSearch(it)});if(!tracks.length)setTimeout(()=>{if(document.activeElement===document.body)aq.focus()},1100)}
  if(it.create)bindCreate(it);
  const pe=$('pedit');if(pe)pe.addEventListener('click',e=>{e.stopPropagation();openEdit(pe,it)});
  tl.insertAdjacentHTML('beforeend','<div class="sbar" id="sbar"><i id="sthumb"></i></div>');
  const rowsEl=tl.querySelector('.rows');rowsEl.addEventListener('scroll',()=>{updSbar();flashSbar()},{passive:true});
  bindSbar(rowsEl);setTimeout(updSbar,50);
  rowsEl.addEventListener('click',e=>{const b=e.target.closest('.row');if(!b)return;if(b.dataset.add!=null){addToPl(it,+b.dataset.add,b);return}const a=e.target.closest('[data-a]');const ti=+b.dataset.t;
    if(a&&a.dataset.a==='like'){e.stopPropagation();toggleLike(it.tracks[ti]);return}
    if(a&&a.dataset.a==='more'){e.stopPropagation();openMore(a,it,ti);return}
    play(it,ti,{row:true})});
  tl.querySelectorAll('.art').forEach(ar=>ar.addEventListener('click',e=>{e.preventDefault();openArtistById(ar.dataset.artist)}));
  const pb=$('pbig');if(pb)pb.addEventListener('click',()=>{if(playing&&isPlayingFrom(it))togglePause();else play(it,0)});
  const ps=$('pshuf');if(ps)ps.addEventListener('click',()=>play(it,0,{shuffle:true}));/* Zufall = eigener Mix, siehe playMix */
  syncRows();
}
/* Songs direkt in eine eigene Playlist suchen und hinzufügen */
function addRows(it){const res=it._addRes;
  if(!res)return `<li class="note">${it.tracks.length?'Such oben nach Songs, Künstlern oder Alben und tipp einen Treffer an, um ihn hinzuzufügen.':'Diese Playlist ist noch leer. Such oben nach Songs und tipp einen Treffer an, um ihn hinzuzufügen.'}</li>`;
  if(res==='load')return `<li class="lrow"><i class="ld"></i>Sucht …</li>`;
  if(!res.length)return `<li class="note">Nichts gefunden.</li>`;
  const have=new Set(it.tracks.map(t=>t.uri));
  return res.map((t,i)=>`<li><button class="row addrow" style="--i:${Math.min(i,14)};--r:0" data-add="${i}"><span class="no"><i class="thumb" style="background-image:url('${t.cover||''}')"></i></span><span class="tt"><b>${esc(t.t)}</b><small>${esc(t.a)}${t.albumName?' · '+esc(t.albumName):''}</small></span><span class="ra"><i class="${have.has(t.uri)?'done':''}" title="Hinzufügen">${have.has(t.uri)?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>':ICON_PLUS}</i></span><span class="d">${fmt(t.s)}</span></button></li>`).join('')}
let addT=null,addSeq=0;
function addSearch(it){clearTimeout(addT);const q=(it._addQ||'').trim();const rowsEl=tl.querySelector('.rows');
  const paint=()=>{if(list[openIdx]!==it||!it._adding)return;const r=tl.querySelector('.rows');if(r){r.innerHTML=addRows(it);r.scrollTop=0;setTimeout(updSbar,30)}};
  if(!q){it._addRes=null;paint();return}
  addT=setTimeout(async()=>{const my=++addSeq;it._addRes='load';paint();
    try{const r=await api('/search',{query:{q,type:'track',limit:10}});if(my!==addSeq)return;
      it._addRes=(r.tracks&&r.tracks.items||[]).filter(Boolean).map(t=>{const tr=trackOf(t);tr.coverL=pickImg(t.album&&t.album.images,640);return tr});paint()}
    catch(e){if(my===addSeq){it._addRes=[];paint();fail(e)}}},300)}
async function addToPl(it,i,btn){const t=it._addRes&&it._addRes[i];if(!t)return;
  if(it.tracks.some(x=>x.uri===t.uri)){toast(`„${t.t}“ ist schon drin`);return}
  const ic=btn.querySelector('.ra i');ic.classList.add('done');ic.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  try{await api(`/playlists/${it.id}/items`,{method:'POST',body:{uris:[t.uri]}});it.tracks.push({...t});it.total=it.tracks.length;
    const m=tl.querySelector('.tl-head .m');if(m)m.textContent=`von dir · ${it.tracks.length} ${it.tracks.length===1?'Song':'Songs'}`;
    if(it.tracks.length===1&&!$('padd')){const a=tl.querySelector('.acts');if(a)a.insertAdjacentHTML('afterbegin','<button class="btn" id="padd"><span>Fertig</span></button>');$('padd').addEventListener('click',()=>{it._adding=false;renderTl(it);tl.classList.add('show')})}
    toast(`„${t.t}“ hinzugefügt`)}
  catch(e){ic.classList.remove('done');ic.innerHTML=ICON_PLUS;fail(e)}}
let sbTimer;
function updSbar(){const r=tl.querySelector('.rows'),s=$('sbar'),th=$('sthumb');if(!r||!s)return;
  const ch=r.clientHeight,sh=r.scrollHeight;const has=sh>ch+2;s.classList.toggle('has',has);s.style.display=has?'':'none';if(!has)return;
  s.style.top=r.offsetTop+'px';s.style.height=ch+'px';const h=Math.max(40,ch*ch/sh);th.style.height=h+'px';th.style.top=(r.scrollTop/(sh-ch)*(ch-h))+'px'}
function flashSbar(){const s=$('sbar');if(!s)return;s.classList.add('on');clearTimeout(sbTimer);sbTimer=setTimeout(()=>s.classList.remove('on'),900)}
function bindSbar(r){const s=$('sbar'),th=$('sthumb');let y0=0,st0=0;
  th.addEventListener('pointerdown',e=>{e.preventDefault();th.setPointerCapture(e.pointerId);y0=e.clientY;st0=r.scrollTop;s.classList.add('drag')});
  th.addEventListener('pointermove',e=>{if(!s.classList.contains('drag'))return;const ch=r.clientHeight,sh=r.scrollHeight,h=th.offsetHeight;r.scrollTop=st0+(e.clientY-y0)*(sh-ch)/Math.max(1,ch-h)});
  const end=()=>s.classList.remove('drag');th.addEventListener('pointerup',end);th.addEventListener('pointercancel',end);
  s.addEventListener('pointerdown',e=>{if(e.target!==s)return;const rect=s.getBoundingClientRect();r.scrollTo({top:(e.clientY-rect.top)/rect.height*(r.scrollHeight-r.clientHeight),behavior:'smooth'})})}
addEventListener('resize',()=>setTimeout(updSbar,50));

/* =====================================================================
   Öffnen / Schließen
   ===================================================================== */
const loadingEl=$('loading');let loadCount=0;
function showLoad(t){loadCount++;$('loadtxt').textContent=t||'Lädt …';loadingEl.hidden=false}
function hideLoad(){loadCount=Math.max(0,loadCount-1);if(!loadCount)loadingEl.hidden=true}
function open(i){
  if(busy||switching||state!=='browse'||!list[i])return;busy=true;target=i;
  const wait=Math.abs(pos-i)>.05?Math.min(650,220+Math.abs(pos-i)*90):0;
  const it=list[i];
  if(it.song){setTimeout(()=>{playSong(i);busy=false},wait);return}
  if(it.type==='sec'||it.type==='artist'||it.type==='me'){setTimeout(()=>openSection(i),wait);return}
  if(!it.tracks&&!it.create)ensureTracks(it).catch(()=>{}).then(()=>{if(list[openIdx]===it&&(state==='open')){renderTl(it);if(tl.classList.contains('ready'))tl.classList.add('show')}});
  setTimeout(()=>doOpen(i),wait);
}
async function sectionItems(s){
  if(s.type==='me')return [STATS,...ownPlaylists()];
  if(s.type==='artist')wireArtist(s);
  if(s.items)return s.items;
  s.items=await s.load();return s.items;
}
async function openSection(i){
  const s=list[i];
  if(!s.items||s.type==='me'){showLoad(s.type==='artist'?'Lädt Alben …':'Lädt …');
    try{await sectionItems(s);if(s.type==='me')s.items=[STATS,...ownPlaylists()]}catch(e){s.items=null;hideLoad();busy=false;fail(e);return}hideLoad();
    if(list[i]!==s||state!=='browse'){busy=false;return}}
  if(!s.items.length){toast(s.type==='artist'?'Von diesem Künstler gibt es hier nichts zum Öffnen.':'Hier ist gerade nichts.');busy=false;return}
  openIdx=i;pos=target=i;state='section';mixGoal=1;secFade=secFadeGoal=0;
  labelGoal=(s.round&&!G.compact)?0:1;if(s.round){flabel.querySelector('.h').textContent=s.stats||'';flabel.querySelector('.a').textContent=s.artist}
  buildRight(s.items,true);rGoal=1;back.classList.add('show');$('keys').style.opacity=0;
  setTimeout(()=>{busy=false},600);
}
function pick(j){
  if(busy||state!=='section'||!list2[j])return;if(list2[j].divider){target2=j;return}
  if(profTl&&j===profJ){closeProf();return}
  if(list2[j].type==='artistprof'&&G.tlProf&&!profTl){if(Math.abs(pos2-j)>.3){target2=j;setTimeout(()=>{if(state==='section'&&!profTl)openProf(j)},420)}else openProf(j);return}
  busy=true;target2=j;
  const it=list2[j];if(!it.tracks)ensureTracks(it).catch(()=>{}).then(()=>{if(list[openIdx]===it&&state==='open'){renderTl(it);if(tl.classList.contains('ready'))tl.classList.add('show')}});
  const wait=Math.abs(pos2-j)>.05?Math.min(650,220+Math.abs(pos2-j)*90):0;
  if(profTl)tl.classList.remove('show','ready');
  setTimeout(()=>{pos2=target2=j;state='secfly';rGoal=0;secFadeGoal=1;labelGoal=1;fly={j,t0:performance.now(),dur:780,dir:1}},wait);
}
function finishFly(){
  const j=fly.j;fly=null;secParent={list,idx:openIdx,prof:profTl?profJ:-1};dropProf();
  setList(list2.slice(),false);pos=target=j;secFade=secFadeGoal=0;fromSec=true;
  els2.forEach(e=>e.remove());els2=[];list2=[];
  state='browse';doOpen(j);setBg(list[j]);
}
function restoreSection(cb){
  const j=openIdx,items=list.slice();fromSec=false;
  setList(secParent.list,false);pos=target=secParent.idx;openIdx=secParent.idx;secFade=1;secFadeGoal=0;
  buildRight(items,false);pos2=target2=j;rMix=0;rGoal=1;state='section';focus2=-1;
  {const s=list[openIdx];if(s&&s.round&&!G.compact){labelGoal=0;flabel.querySelector('.k').textContent=s.kind;flabel.querySelector('h1').textContent=s.title;flabel.querySelector('.a').textContent=s.artist;flabel.querySelector('.h').textContent=s.stats||''}}
  const e=els2[j];lazyBg(e);e._v=1;e.style.opacity=1;e.style.zIndex=300;e.style.transform=`translate3d(${(G.cx+G.R-G.base/2).toFixed(1)}px,${(G.cy-G.base/2).toFixed(1)}px,0)`;
  fly={j,t0:performance.now(),dur:780,dir:-1};back.classList.add('show');
  if(secParent.prof>=0&&list2[secParent.prof]){secFade=secFadeGoal=1;labelGoal=1;labelMix=1;openProf(secParent.prof,true)}
  setTimeout(()=>{busy=false;if(cb)cb()},800);
}
function closeSection(cb,fast){
  if(state!=='section'||busy)return;busy=true;if(profTl){dropProf();tl.classList.remove('show','ready')}fwd={type:'open',list,idx:openIdx};state='secclose';rGoal=0;back.classList.remove('show');
  if(fast){mixRate=.2;els2.forEach(e=>{if(e.animate)e.animate([{opacity:e.style.opacity||1},{opacity:0}],{duration:300,fill:'forwards'})})}
  setTimeout(()=>{mixGoal=0;labelGoal=0},fast?150:350);
  setTimeout(()=>{mixRate=.07;els2.forEach(e=>e.remove());els2=[];list2=[];state='browse';openIdx=-1;busy=false;focusIdx=-1;$('keys').style.opacity=1;
    if(cb){entPrev=null;cb()}else if(entPrev){const pl=entPrev;entPrev=null;switchList(pl)}},fast?550:1100);
}
function doOpen(i){
  const it=list[i];openIdx=i;state='open';pos=target=i;if(tab==='search')addHist(it);
  labelEl.style.backgroundImage=`url("${it.coverL||it.cover}")`;
  rec.style.transition='none';disc.style.transition='none';scl.style.transition='none';
  rec.style.transform=startTransform();scl.style.transform=startScale();disc.style.transform='rotate(0deg)';rec.style.opacity=1;
  mixGoal=1;labelGoal=1;
  spinEl.className='spin';
  void rec.offsetWidth;
  const dist=Math.hypot(G.recCx-(G.cx+G.R),G.recCy-G.cy);
  const turns=Math.max(1,Math.round(dist/(Math.PI*G.recSize*.55)));
  const ez='cubic-bezier(.25,.85,.25,1)';
  rec.style.transition=`transform 1.45s ${ez}`;disc.style.transition=`transform 1.45s ${ez}`;scl.style.transition=`transform 1.45s ${ez}`;
  rec.style.transform='none';scl.style.transform='none';disc.style.transform=`rotate(${turns*360}deg)`;
  dropProf();placeTl('open');tl.classList.remove('closing','ready');renderTl(it);
  setTimeout(()=>{if(list[openIdx]!==it||state!=='open')return;tl.classList.add('show','ready');syncSpin();updSbar()},1000);
  back.classList.add('show');$('keys').style.opacity=.0;
  setTimeout(()=>{busy=false},1450);
}
function close(cb,fast){
  if(state!=='open'||busy){return}busy=true;
  fwd=fromSec?{type:'pick',j:openIdx,list:secParent.list}:{type:'open',list,idx:openIdx};state='closing';
  /* fast: Reiterwechsel oben, dann alles in etwa einer Sekunde statt vier */
  const D=fast?80:(parseInt(tl.style.getPropertyValue('--n'))||0)*30+350,RT=fast?.6:1.35;
  if(!fast)tl.classList.add('closing');tl.classList.remove('show','ready');back.classList.remove('show');spinEl.className='spin';
  setTimeout(()=>{const io='cubic-bezier(.45,0,.2,1)';rec.style.transition=`transform ${RT}s ${io}`;disc.style.transition=`transform ${RT}s ${io}`;scl.style.transition=`transform ${fast?.4:.7}s cubic-bezier(.3,0,.2,1)`;
    rec.style.transform=startTransform();scl.style.transform=startScale();disc.style.transform='rotate(0deg)'},D);
  if(!fromSec){if(fast)mixRate=.2;setTimeout(()=>{mixGoal=0},D+(fast?250:650));setTimeout(()=>{labelGoal=0},D+(fast?450:1250))}
  setTimeout(()=>{mixRate=.07;tl.classList.remove('closing');rec.style.opacity=0;rec.style.transition='none';
    if(fromSec){restoreSection(cb);return}
    state='browse';openIdx=-1;busy=false;$('keys').style.opacity=1;if(cb){entPrev=null;cb()}else if(entPrev){const pl=entPrev;entPrev=null;switchList(pl)}},D+(fast?700:1550));
}

/* =====================================================================
   Wiedergabe: Spotify-App fernsteuern oder im Browser (Web Playback SDK)
   ===================================================================== */
const mini=$('mini'),mplay=$('mplay'),mbar=$('mbar');
let playWay=store.get('cs-way','app');if(playWay!=='app'&&playWay!=='web')playWay='app';
let sdk=null,sdkId=null,sdkReady=null;
function loadSdk(){
  if(sdkReady)return sdkReady;
  sdkReady=new Promise((res,rej)=>{
    const fail=m=>{rej(new Error(m))};
    const init=()=>{try{
      sdk=new window.Spotify.Player({name:'Clean Spotify',getOAuthToken:cb=>{accessToken().then(cb).catch(()=>{})},volume:vol/100});
      sdk.addListener('ready',({device_id})=>{sdkId=device_id;res(device_id)});
      sdk.addListener('not_ready',()=>{sdkId=null});
      sdk.addListener('initialization_error',e=>fail('Im Browser abspielen geht hier nicht: '+e.message));
      sdk.addListener('authentication_error',()=>fail('Spotify hat die Anmeldung für den Browser-Player abgelehnt. Bitte ab- und wieder anmelden.'));
      sdk.addListener('account_error',()=>fail('Im Browser abspielen braucht Spotify Premium.'));
      sdk.addListener('player_state_changed',()=>pollSoon(250));
      sdk.connect();
    }catch(e){fail(e.message)}};
    if(window.Spotify&&window.Spotify.Player)init();
    else{window.onSpotifyWebPlaybackSDKReady=init;const s=document.createElement('script');s.src='https://sdk.scdn.co/spotify-player.js';s.onerror=()=>fail('Der Spotify-Player konnte nicht geladen werden.');document.head.appendChild(s)}
    setTimeout(()=>fail('Der Browser-Player antwortet nicht.'),20000);
  });
  sdkReady.catch(()=>{sdkReady=null;if(sdk){try{sdk.disconnect()}catch(e){}sdk=null}});
  return sdkReady;
}
function activateSdk(){if(sdk&&sdk.activateElement){try{sdk.activateElement()}catch(e){}}}
function isMine(d){return d.id===sdkId||/^clean spotify$/i.test(d.name)}
/* Auf welchem Gerät soll's losgehen? Ein schon aktives Gerät gewinnt, sonst je nach Einstellung */
async function targetDevice(forceWay){
  const d=await api('/me/player/devices');const devs=(d&&d.devices)||[];
  if(!forceWay){const act=devs.find(x=>x.is_active);if(act)return act.id}
  if(playWay==='app'){
    const appDev=devs.find(x=>x.type==='Computer'&&!isMine(x)&&!/web player/i.test(x.name));
    if(appDev)return appDev.id;
    toast('Die Spotify-App ist nicht offen. Ich spiele im Browser.');
  }
  return await loadSdk();
}
async function playReq(body){
  const dev=await targetDevice();
  try{await api('/me/player/play',{method:'PUT',query:{device_id:dev},body})}
  catch(e){if(e.status!==404)throw e;await api('/me/player',{method:'PUT',body:{device_ids:[dev],play:false}});await sleep(700);await api('/me/player/play',{method:'PUT',query:{device_id:dev},body})}
}
function friendly(e){const m=(e&&e.message)||String(e);const r=e&&e.reason;
  if(r==='PREMIUM_REQUIRED'||/premium/i.test(m))return 'Dafür braucht es Spotify Premium.';
  if(r==='NO_ACTIVE_DEVICE'||/no active device/i.test(m))return 'Kein Spotify-Gerät aktiv. Öffne die Spotify-App oder stell in den Einstellungen auf „Nur im Browser“.';
  if(/restriction/i.test(m)||r==='UNKNOWN')return 'Das lässt Spotify gerade nicht zu.';
  if(e&&e.status===0)return 'Keine Verbindung zu Spotify.';
  if(e&&e.status===403)return 'Das erlaubt Spotify für eigene Apps nicht.';
  return m}
function fail(e){console.warn(e);toast(friendly(e))}
let holdUntil=0;function hold(ms){holdUntil=Date.now()+ms}
function ctxFor(it){return it.type==='liked'?`spotify:user:${MYID}:collection`:it.uri}
function isPlayingFrom(it){if(!playing||!it)return false;const c=playing.ctx||'';
  if(!c&&MIX&&MIX.src===it.uri&&MIX.set.has(playing.uri))return true;
  if(it.type==='liked')return /:collection$/.test(c);
  if(c)return c===it.uri;
  return it.type==='album'&&playing.albumUri===it.uri}
async function play(it,i,opts={}){
  if(!it||it.create)return;activateSdk();SOLO=null;
  if(it.type==='artistprof')return profPlay(it,i,opts);
  if(opts.shuffle&&it.type!=='artist'&&await playMix(it))return;
  if(!opts.keepMix)MIX=null;
  const tr=it.tracks&&it.tracks[i];let body;
  if(it.type==='song'){const s=it.song;body=s.episode&&s.albumUri?{context_uri:s.albumUri,offset:{uri:s.uri}}:{uris:[s.uri]};if(!s.episode){SOLO={uri:s.uri,tr:s,t0:Date.now()};setTimeout(()=>{if(SOLO&&SOLO.uri===s.uri)radioTracks(s).catch(()=>{})},4000);setTimeout(()=>solodbg('einzelner Song, danach kommen passende'),1500)}}
  else if(it.type==='artist')body={context_uri:it.uri};
  else if(it.type==='stats'||it.type==='forgot'){const us=it.tracks.filter(x=>!x.local).map(x=>x.uri);body={uris:us,offset:{position:Math.max(0,us.indexOf(tr&&tr.uri))}};MIX={it,src:it.uri,set:new Set(us),shuffled:false}}
  else{body={context_uri:ctxFor(it)};if(!opts.shuffle){if(tr&&!tr.local)body.offset={uri:tr.uri};else if(i>0)body.offset={position:i}}}
  const t=it.type==='song'?it.song:tr;
  if(t&&!opts.shuffle){playing={...t,dur:t.s,el:0,paused:false,ctx:body.context_uri||null,coverL:t.coverL||it.coverL||t.cover};onTrack()}
  else if(playing){playing.paused=false;onPlay()}
  hold(2500);
  try{
    if(opts.shuffle){shufOn=true;syncShuf();await api('/me/player/shuffle',{method:'PUT',query:{state:true,device_id:await targetDevice()}}).catch(()=>{})}
    await playReq(body);
  }catch(e){
    if(it.type==='liked'&&it.tracks&&it.tracks.length){try{await playReq({uris:it.tracks.slice(i,i+150).filter(x=>!x.local).map(x=>x.uri)});pollSoon(700);return}catch(e2){e=e2}}
    holdUntil=0;fail(e);
  }
  pollSoon(800);
}
/* Einzelner Song aus der Suche: nur der Song. Spielt Spotify danach nichts selbst weiter (Autoplay),
   startet die App ein eigenes Radio mit passenden Songs (gleicher Künstler, Feature-Gäste, gleiches Genre). */
let SOLO=null,SOLO_SKIP=false;
const soloSame=(t,s)=>!!t&&!!s&&(t.uri===s.uri||(String(t.t).toLowerCase()===String(s.tr.t).toLowerCase()&&mainArtist(t)===mainArtist(s.tr)));
function soloEnded(force){const s=SOLO;if(!s||s.done||!soloSame(playing,s))return;
  const atEnd=force||(playing.dur&&(s.maxEl||0)>=playing.dur-10)||(playing.endAsk&&Date.now()-playing.endAsk<30000);if(!atEnd)return;s.done=true;soloRadio(s.tr)}
/* vorübergehend: kurze Hinweise, damit wir sehen, wie weit das Weiterspielen kommt */
const solodbg=m=>{console.log('[Radio]',m);toast('Radio: '+m)};
async function soloRadio(tr){try{await soloRadio2(tr)}catch(e){solodbg('Fehler '+(e&&e.message||e))}}
/* Radio-Songs: zuerst Last.fm („Leute, die das hören, hören auch …“), sonst Notlösung über Künstler und Genre.
   Wird schon beim Start des Songs im Hintergrund geholt, damit es am Ende sofort weitergeht. */
const LASTFM_KEY='';/* öffentlicher Last.fm-API-Schlüssel (kein Secret nötig) */
const RADIO=new Map();
function radioTracks(tr){if(!RADIO.has(tr.uri)){const p=radioBuild(tr).catch(e=>{RADIO.delete(tr.uri);throw e});RADIO.set(tr.uri,p)}return RADIO.get(tr.uri)}
const norm=x=>String(x||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s*[-(\[].*$/,'').replace(/[^a-z0-9]+/g,' ').trim();
async function radioBuild(tr){
  if(!(tr.artists||[]).some(a=>a.id)&&tr.id){try{const t=await api('/tracks/'+tr.id);tr.artists=(t.artists||[]).map(x=>({id:x.id,name:x.name}))}catch(e){}}/* ältere Verlaufseinträge ohne Künstler: nachladen */
  const arts=(tr.artists||[]).filter(a=>a.id);if(!arts.length)throw new Error('kein Künstler am Song');
  let out=[],how='';
  if(LASTFM_KEY){try{out=await radioLastfm(tr,arts[0]);how='Last.fm'}catch(e){console.warn('[Radio] Last.fm',e)}}
  if(out.length<8){const more=await radioFallback(tr,arts),seen=new Set(out.map(t=>t.uri));out=out.concat(more.filter(t=>!seen.has(t.uri)));how=how?how+' + Notlösung':'Notlösung'}
  return {tracks:out,how}}
async function lfm(params){const u=new URL('https://ws.audioscrobbler.com/2.0/');Object.entries({...params,api_key:LASTFM_KEY,format:'json',autocorrect:1}).forEach(([k,v])=>u.searchParams.set(k,v));
  const r=await fetch(u);const j=await r.json();if(j.error)throw new Error('Last.fm: '+j.message);return j}
async function radioLastfm(tr,a0){
  const title=String(tr.t).replace(/\s*[-(\[].*$/,'').trim();
  let cand=[];
  try{const j=await lfm({method:'track.getsimilar',artist:a0.name,track:title,limit:60});cand=((j.similartracks&&j.similartracks.track)||[]).map(x=>({t:x.name,a:x.artist&&x.artist.name}))}catch(e){}
  if(cand.length<15){/* zu wenig Daten zum Song: ähnliche Künstler nehmen, von jedem bekannte Songs */
    try{const j=await lfm({method:'artist.getsimilar',artist:a0.name,limit:20});const sim=((j.similarartists&&j.similarartists.artist)||[]).map(x=>x.name);
      const tops=await Promise.all(sim.slice(0,12).map(n=>lfm({method:'artist.gettoptracks',artist:n,limit:4}).then(j=>((j.toptracks&&j.toptracks.track)||[]).map(x=>({t:x.name,a:n}))).catch(()=>[])));
      tops.forEach((l,i)=>l.slice(0,2+(i%2)).forEach(c=>cand.push(c)))}catch(e){}}
  /* gleicher Künstler höchstens 3-mal, damit es kein „nur Blur“-Radio wird */
  const per=new Map(),me=norm(a0.name);cand=cand.filter(c=>{const k=norm(c.a);const n=(per.get(k)||0)+1;per.set(k,n);return c.t&&c.a&&n<=(k===me?3:2)}).slice(0,45);
  /* bei Spotify suchen, nur echte Treffer (Künstler muss passen) */
  const found=[],seenU=new Set([tr.uri]),seenN=new Set([norm(tr.t)+'|'+me]);let k=0;
  const worker=async()=>{while(k<cand.length){const c=cand[k++];
    try{const r=await api('/search',{query:{q:`track:"${c.t}" artist:"${c.a}"`,type:'track',limit:3}});
      const hit=((r.tracks&&r.tracks.items)||[]).find(t=>t&&(t.artists||[]).some(x=>norm(x.name)===norm(c.a)));
      if(hit&&!hit.is_local){const key=norm(hit.name)+'|'+norm(c.a);if(!seenU.has(hit.uri)&&!seenN.has(key)){seenU.add(hit.uri);seenN.add(key);found.push(trackOf(hit))}}}catch(e){}}};
  await Promise.all([0,1,2,3,4].map(worker));
  return found}
async function radioFallback(tr,arts0){
  const arts=arts0.slice(0,3),found=[],seen=new Set([tr.uri]),names=new Set([String(tr.t).toLowerCase()]);
  const add=(items,max)=>{let n=0;for(const t of items||[]){if(!t||!t.uri||seen.has(t.uri))continue;const k=t.name.toLowerCase().replace(/\s*[-(].*$/,'');if(names.has(k))continue;seen.add(t.uri);names.add(k);found.push(trackOf(t));if(++n>=max)break}};
  const q=async(query,off)=>{try{const r=await api('/search',{query:{q:query,type:'track',limit:10,offset:off||0}});return (r.tracks&&r.tracks.items)||[]}catch(e){return []}};
  let genres=[];try{const full=await api('/artists/'+arts[0].id);genres=(full&&full.genres)||[]}catch(e){}
  /* Spotify sucht unscharf („Blur“ findet auch „Blurrer“): nur Songs, an denen der Künstler wirklich beteiligt ist */
  const by=(id,items)=>(items||[]).filter(t=>(t.artists||[]).some(x=>x.id===id));
  const jobs=[...[0,10].map(o=>q(`artist:"${arts[0].name}"`,o).then(r=>by(arts[0].id,r))),...arts.slice(1).map(a=>q(`artist:"${a.name}"`,0).then(r=>by(a.id,r))),...genres.slice(0,3).flatMap(g=>[q(`genre:"${g}"`,0),q(`genre:"${g}"`,10)])];
  const res=await Promise.all(jobs);
  res.forEach((items,k)=>add(items,k<2?4:8));
  return found}
async function soloRadio2(tr){solodbg('Songende erkannt, suche passende Songs …');
  let r;try{r=await radioTracks(tr)}catch(e){solodbg(e.message);return}
  const found=r.tracks;solodbg(r.how+' · '+found.length+' Songs');
  if(!playing||!soloSame(playing,{uri:tr.uri,tr})||(!playing.paused&&!SOLO_SKIP)){solodbg('abgebrochen, es läuft schon etwas anderes');return}SOLO_SKIP=false;
  const mix=smartShuffle(found).slice(0,40);if(!mix.length){toast('Keine passenden Songs gefunden');return}
  MIX={it:null,src:'radio:'+tr.uri,set:new Set(mix.map(t=>t.uri)),shuffled:false};
  const f=mix[0];playing={...f,dur:f.s,el:0,paused:false,ctx:null,coverL:f.coverL||f.cover};onTrack();hold(2500);
  try{await playReq({uris:mix.map(t=>t.uri)});toast('Weiter mit passenden Songs')}catch(e){holdUntil=0;fail(e)}
  pollSoon(900)}
/* Künstlerprofil: erst die beliebten Songs, danach alle Songs aus seinen Alben und Singles */
async function profAll(p){if(p.all)return p.all;if(p._allL)return p._allL;
  p._allL=(async()=>{const a=p.ref;const items=a.items||await sectionItems(a);let grp='';const albs=[];
    for(const x of items||[]){if(x.divider){grp=x.title;continue}if(x.type==='album'&&(grp==='Alben'||grp==='Singles'))albs.push(x)}
    const todo=albs.slice(0,90);let k=0;
    const worker=async()=>{while(k<todo.length){const al=todo[k++];try{await ensureTracks(al,true)}catch(e){}}};
    await Promise.all([0,1,2,3].map(worker));
    const out=[];todo.forEach(al=>(al.tracks||[]).forEach(t=>{if(t&&!t.local&&(t.artists||[]).some(x=>x.id===a.id))out.push(t)}));
    p.all=out;return out})();
  try{return await p._allL}finally{p._allL=null}}
async function profPlay(p,i,opts){
  try{await ensureTracks(p)}catch(e){fail(e);return}
  let all=p.all;if(!all){showLoad('Lädt alle Songs …');try{all=await profAll(p)}catch(e){all=[]}hideLoad()}
  const key=t=>String(t.t).toLowerCase().replace(/\s*[-(].*$/,'');
  const top=(p.tracks||[]).filter(t=>t&&!t.local),seen=new Set(top.map(key));
  const rest=all.filter(t=>{const k=key(t);if(seen.has(k))return false;seen.add(k);return true});
  const full={id:p.id,uri:p.uri,type:'artistprof',title:p.title,coverL:p.coverL,tracks:[...top,...rest].slice(0,400)};
  if(opts.shuffle){await playMix(full);return}
  const seq=full.tracks.slice(0,300),start=Math.max(0,Math.min(i||0,seq.length-1));if(!seq.length)return;
  MIX={it:full,src:p.uri,set:new Set(seq.map(t=>t.uri)),shuffled:false};
  const f=seq[start];playing={...f,dur:f.s,el:0,paused:false,ctx:null,coverL:f.coverL||f.cover};onTrack();hold(2500);
  shufOn=false;syncShuf();
  try{await api('/me/player/shuffle',{method:'PUT',query:{state:false}}).catch(()=>{});await playReq({uris:seq.map(t=>t.uri),offset:{position:start}})}
  catch(e){holdUntil=0;fail(e)}
  pollSoon(900)}
function playSong(i){const it=list[i];play(it,0);addHist(it);const e=els[i];if(e&&e.animate)e.animate([{filter:'brightness(1.5)'},{filter:'brightness(1)'}],{duration:500,easing:'ease-out'})}
async function togglePause(){
  if(!playing){toast('Starte zuerst einen Song');return}activateSdk();
  const was=playing.paused;playing.paused=!was;onPlay();hold(2000);
  try{await api(was?'/me/player/play':'/me/player/pause',{method:'PUT'})}
  catch(e){
    if(was&&e.status===404){try{const dev=await targetDevice(true);await api('/me/player',{method:'PUT',body:{device_ids:[dev],play:true}})}catch(e2){playing.paused=was;onPlay();fail(e2)}}
    else{playing.paused=was;onPlay();holdUntil=0;fail(e)}
  }
  pollSoon(900);
}
async function cmd(path,method,query){try{await api(path,{method,query})}catch(e){fail(e)}pollSoon(500)}
function next(){if(!playing)return;
  if(SOLO&&!SOLO.done&&soloSame(playing,SOLO)){SOLO.done=true;SOLO_SKIP=true;soloRadio(SOLO.tr);return}/* einzelner Song: „Weiter“ startet gleich passende Songs */
  cmd('/me/player/next','POST')}
function prev(){if(!playing)return;if(playing.el>3){seekTo(0);return}cmd('/me/player/previous','POST')}
function seekTo(sec){if(!playing)return;playing.el=Math.max(0,Math.min(playing.dur-.5,sec));if(SOLO)SOLO.maxEl=playing.el;updProg();hold(1500);api('/me/player/seek',{method:'PUT',query:{position_ms:Math.round(playing.el*1000)}}).catch(fail)}
function skipBy(s){if(playing)seekTo(playing.el+s)}

/* Abfragen, was gerade läuft (die Spotify-App kann ja auch selbst bedient werden) */
let pollT=null,lastDevice=null;
let pollAt=0;function pollSoon(ms){const at=Date.now()+(ms||400);if(pollT&&pollAt&&pollAt<=at)return;clearTimeout(pollT);pollAt=at;pollT=setTimeout(poll,ms||400)}
async function poll(){
  clearTimeout(pollT);
  if(tok){try{const s=await Promise.race([api('/me/player',{query:{additional_types:'episode'}}),sleep(8000).then(()=>{throw new Error('timeout')})]);if(Date.now()>=holdUntil)applyState(s)}catch(e){}}
  {const ms=document.hidden?8000:2000;pollAt=Date.now()+ms;pollT=setTimeout(poll,ms)}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollSoon(100)});
function applyState(s){
  if(!s||!s.item){lastDevice=s&&s.device||null;if(playing&&!playing.paused){playing.paused=true;onPlay()}soloEnded();return}
  lastDevice=s.device||null;
  const tr=trackOf(s.item);if(!tr)return;
  const el=(s.progress_ms||0)/1000,paused=!s.is_playing,ctx=s.context&&s.context.uri||null;
  const same=playing&&playing.uri===tr.uri;
  /* erst löschen, wenn der Song schon mal lief (die Spotify-App meldet kurz nach dem Start oft noch den alten Song) */
  if(SOLO&&!soloSame(tr,SOLO)){if(SOLO.seen||Date.now()-SOLO.t0>15000){if(!SOLO.done)solodbg('beendet, anderer Song: '+tr.t);SOLO=null}}
  else if(SOLO)SOLO.seen=true;
  /* Songende erkennen: der Song war schon (fast) am Ende und steht jetzt auf 0 oder ganz hinten.
     Die Spotify-App meldet dabei oft erst „läuft, 0:00“ und danach „Pause“, deshalb merken wir uns die weiteste Stelle. */
  if(SOLO&&same){const now=(s.progress_ms||0)/1000,d=playing.dur||(s.item.duration_ms||0)/1000;
    if(s.is_playing||now>(SOLO.maxEl||0))SOLO.maxEl=Math.max(SOLO.maxEl||0,now,playing.paused?0:playing.el);
    if(!s.is_playing&&d&&(SOLO.maxEl||0)>=d-10&&(now<2||now>=d-3))soloEnded(true)}
  if(!same){playing={...tr,dur:(s.item.duration_ms||0)/1000,el,paused,ctx,coverL:tr.coverL||tr.cover};if(s.item.type==='episode'){playing.cover=pickImg(s.item.images||s.item.show.images,300);playing.coverL=pickImg(s.item.images||s.item.show.images,640)}onTrack()}
  else{const pc=playing.paused!==paused||playing.ctx!==ctx;playing.paused=paused;playing.ctx=ctx;
    if(!mbar.classList.contains('drag')&&Math.abs(playing.el-el)>.8)playing.el=el;if(pc)onPlay()}
  {const own=!!(MIX&&MIX.shuffled&&!(s.context&&s.context.uri)&&MIX.set.has(tr.uri));if(MIX&&s.context&&s.context.uri)MIX=null;const sh=!!s.shuffle_state||own;if(shufOn!==sh){shufOn=sh;syncShuf()}}
  const rm={off:0,context:1,track:2}[s.repeat_state]||0;if(rm!==repMode){repMode=rm;syncRep()}
  if(s.device&&s.device.volume_percent!=null&&!volBusy&&Date.now()-volAt>3000){const v=s.device.volume_percent;if(v!==(volMuted?0:vol)){if(v===0)volMuted=true;else{vol=v;volMuted=false}syncVol()}}
  $('mvol').hidden=$('vrange').hidden=!!(s.device&&s.device.supports_volume===false);
}
function tickPlay(dt){logTick(dt);if(!playing||playing.paused||mbar.classList.contains('drag'))return;playing.el+=dt/1000;if(SOLO&&!SOLO.done&&playing.uri&&soloSame(playing,SOLO))SOLO.maxEl=Math.max(SOLO.maxEl||0,Math.min(playing.el,playing.dur||0));if(playing.el>=playing.dur){playing.el=playing.dur;if(!playing.endAsk||Date.now()-playing.endAsk>1000){playing.endAsk=Date.now();pollSoon(250)}}updProg()}
function updProg(){if(!playing)return;const d=playing.dur||1,p=Math.min(1,playing.el/d);$('mfill').style.width=(p*100).toFixed(2)+'%';$('mknob').style.left=(p*100).toFixed(2)+'%';$('mcur').textContent=fmt(playing.el);$('mdur').textContent=fmt(d);fspUpdate()}
function seekX(x){const r=mbar.getBoundingClientRect();return Math.max(0,Math.min(1,(x-r.left)/r.width))*(playing?playing.dur:0)}
mbar.addEventListener('pointerdown',e=>{if(!playing)return;mbar.setPointerCapture(e.pointerId);mbar.classList.add('drag');playing.el=seekX(e.clientX);updProg()});
mbar.addEventListener('pointermove',e=>{if(mbar.classList.contains('drag')){playing.el=seekX(e.clientX);updProg()}});
mbar.addEventListener('pointerup',e=>{if(!mbar.classList.contains('drag'))return;mbar.classList.remove('drag');seekTo(seekX(e.clientX))});
mbar.addEventListener('pointercancel',()=>mbar.classList.remove('drag'));
$('mprev').addEventListener('click',prev);mplay.addEventListener('click',togglePause);$('mnext').addEventListener('click',next);
$('mb15').addEventListener('click',()=>skipBy(-15));$('mf15').addEventListener('click',()=>skipBy(15));
/* Neuer Song */
function onTrack(){lyLines=[];lyIdx=-1;lyUri='';try{fspSync()}catch(e){console.error(e)}onPlay();syncLike();if(qpanel.classList.contains('show'))renderQ();lyUri=''}
/* Play/Pause oder Kontext geändert */
function onPlay(){
  if(!playing)return;const p=playing;
  $('mt').textContent=p.t;$('mt').classList.toggle('lnk',!!p.albumUri);
  {const arts=(p.artists&&p.artists.length)?p.artists.map(a=>a.id?`<a class="lnk" data-artist="${esc(a.id)}">${esc(a.name)}</a>`:esc(a.name)).join(', '):esc(p.a||'');
   $('ma').innerHTML=[arts,p.albumName?`<a class="lnk" data-album="1">${esc(p.albumName)}</a>`:''].filter(Boolean).join(' · ')}
  $('mlabel').style.backgroundImage=p.coverL||p.cover?`url("${p.coverL||p.cover}")`:'';
  mplay.innerHTML=p.paused?ICON_PLAY:ICON_PAUSE;mplay.setAttribute('aria-label',p.paused?'Abspielen':'Pause');
  $('mspin').className='spin '+(p.paused?'paused':'playing');mini.classList.add('show');
  $('mb15').hidden=$('mf15').hidden=!p.episode;
  app.classList.toggle('playing',!p.paused);
  document.title=p.paused?'Clean Spotify':`${p.t} · ${p.a}`;
  try{fspSync()}catch(e){console.error(e)}updProg();syncRows();syncSpin();
}
function syncRows(){const it=profTl||list[openIdx];if(!it||!tl.querySelector('.rows'))return;const from=isPlayingFrom(it)||it.type==='album'||it.type==='show'||it.type==='artistprof';
  tl.querySelectorAll('.row').forEach(b=>{const t=it.tracks&&it.tracks[+b.dataset.t];b.classList.toggle('on',!!playing&&!!t&&from&&t.uri===playing.uri)});
  const pb=$('pbig');if(pb){const on=!!playing&&isPlayingFrom(it)&&!playing.paused;pb.innerHTML=(on?ICON_PAUSE:ICON_PLAY)+`<span>${on?'Pause':'Abspielen'}</span>`}}
function syncSpin(){if(state!=='open')return;const it=list[openIdx];if(playing&&isPlayingFrom(it))spinEl.className='spin '+(playing.paused?'paused':'playing');else spinEl.className='spin'}

/* =====================================================================
   Lieblingssongs (Herz)
   ===================================================================== */
const KNOWN=new Set();
async function libContains(uris){
  try{return await api('/me/library/contains',{query:{uris:uris.join(',')}})}
  catch(e){if(e.status!==404&&e.status!==400&&e.status!==405)throw e;return await api('/me/tracks/contains',{query:{ids:uris.map(u=>u.split(':')[2]).join(',')}})}}
async function libSet(uris,on){
  try{await api('/me/library',{method:on?'PUT':'DELETE',query:{uris:uris.join(',')}})}
  catch(e){if(e.status!==404&&e.status!==400&&e.status!==405)throw e;const kind=uris[0].split(':')[1];
    if(kind==='track')await api('/me/tracks',{method:on?'PUT':'DELETE',query:{ids:uris.map(u=>u.split(':')[2]).join(',')}});
    else if(kind==='playlist'&&!on)await api(`/playlists/${uris[0].split(':')[2]}/followers`,{method:'DELETE'});
    else throw e}}
async function checkLiked(uris){uris=uris.filter(u=>u&&!KNOWN.has(u)&&/^spotify:track:/.test(u));
  for(let k=0;k<uris.length;k+=40){const part=uris.slice(k,k+40);try{const r=await libContains(part);part.forEach((u,j)=>{KNOWN.add(u);if(r&&r[j])LIKED.add(u);else LIKED.delete(u)})}catch(e){return}}
  if(uris.length)paintHearts()}
function paintHearts(){const it=list[openIdx];if(it&&it.tracks)tl.querySelectorAll('.row').forEach(r=>{const lk=r.querySelector('.lk'),t=it.tracks[+r.dataset.t];if(lk&&t)lk.classList.toggle('on',LIKED.has(t.uri))});
  const b=$('mlike');b.hidden=!playing||playing.episode||!playing.uri||playing.local;if(playing)b.classList.toggle('on',LIKED.has(playing.uri))}
function syncLike(){if(playing&&playing.uri&&!playing.episode&&!KNOWN.has(playing.uri))checkLiked([playing.uri]);paintHearts()}
async function toggleLike(t){if(!t||!t.uri)return;const on=!LIKED.has(t.uri);
  if(on)LIKED.add(t.uri);else LIKED.delete(t.uri);KNOWN.add(t.uri);paintHearts();
  try{await libSet([t.uri],on);toast(on?'Zu „Lieblingssongs“ hinzugefügt':'Aus „Lieblingssongs“ entfernt');likedTotal+=on?1:-1;
    if(LIKED_PL.tracks){if(on)LIKED_PL.tracks.unshift({...t});else LIKED_PL.tracks=LIKED_PL.tracks.filter(x=>x.uri!==t.uri);if(list[openIdx]===LIKED_PL&&state==='open'){renderTl(LIKED_PL);tl.classList.add('show')}}}
  catch(e){if(on)LIKED.delete(t.uri);else LIKED.add(t.uri);paintHearts();fail(e)}}
$('mlike').addEventListener('click',()=>{if(playing)toggleLike(playing)});

/* =====================================================================
   Mehr-Menü an einem Song: Warteschlange, zu Playlist, entfernen
   ===================================================================== */
function ownPlaylists(){return LIB.playlists.filter(p=>p.own||p.collab)}
function openMore(anchor,album,ti){const m=$('more');closePops(m);const tr=album.tracks[ti];
  const own=album.type==='playlist'&&isOwn(album);
  const pls=ownPlaylists().filter(p=>p!==album);
  m.innerHTML=`<button data-x="queue">${ICON_PLUS.replace('<svg','<svg width="16" height="16"')}Zur Warteschlange</button>`+(own?`<button data-x="rm">Aus dieser Playlist entfernen</button>`:'')+(pls.length?`<hr><div class="msub">Zu Playlist hinzufügen</div>`+pls.map(p=>`<button data-x="pl" data-id="${esc(p.id)}"><span>${esc(p.title)}<small>${p.tracks?p.tracks.length:p.total||0} Songs</small></span></button>`).join(''):'');
  m.onclick=async e=>{const b=e.target.closest('[data-x]');if(!b)return;m.hidden=true;
    try{
      if(b.dataset.x==='queue'){await api('/me/player/queue',{method:'POST',query:{uri:tr.uri}});toast(`„${tr.t}“ kommt als Nächstes`);if(qpanel.classList.contains('show'))setTimeout(renderQ,600)}
      else if(b.dataset.x==='rm'){await rmFromPlaylist(album,tr);album.tracks.splice(ti,1);album.total=album.tracks.length;renderTl(album);tl.classList.add('show');toast(`„${tr.t}“ entfernt`)}
      else{const p=ownPlaylists().find(x=>x.id===b.dataset.id);await api(`/playlists/${p.id}/items`,{method:'POST',body:{uris:[tr.uri]}});if(p.tracks)p.tracks.push({...tr});p.total=(p.total||0)+1;toast(`Zu „${p.title}“ hinzugefügt`)}
    }catch(err){fail(err)}};
  placeUnder(m,anchor,true)}
async function rmFromPlaylist(p,tr){
  try{await api(`/playlists/${p.id}/items`,{method:'DELETE',body:{items:[{uri:tr.uri}]}})}
  catch(e){if(e.status!==400)throw e;await api(`/playlists/${p.id}/items`,{method:'DELETE',body:{tracks:[{uri:tr.uri}]}})}}

/* =====================================================================
   Warteschlange
   ===================================================================== */
const qpanel=$('qpanel');
function qRow(t,cls){const tr=t.album?trackOf(t):t.show?trackOf(t):{t:t.name,a:'',cover:pickImg(t.images,300)};if(!tr)return'';return `<div class="qrow ${cls||''}"><i style="background-image:url('${tr.cover||''}')"></i><div><b>${esc(tr.t)}</b><small>${esc(tr.a)}</small></div></div>`}
let qSeqQ=0;
async function renderQ(){const q=$('qbody');const my=++qSeqQ;
  if(!playing){q.innerHTML='<div class="qempty">Noch läuft nichts. Starte einen Song, dann siehst du hier, was als Nächstes kommt.</div>';return}
  if(!q.children.length)q.innerHTML='<div class="qempty"><i class="ld"></i></div>';
  try{const d=await api('/me/player/queue');if(my!==qSeqQ)return;
    let h='';if(d&&d.currently_playing)h+='<div class="slabel">Läuft gerade</div>'+qRow(d.currently_playing,'now');
    const nx=(d&&d.queue||[]).filter(Boolean).slice(0,30);
    h+='<div class="slabel">Als Nächstes</div>'+(nx.length?nx.map(t=>qRow(t)).join(''):'<div class="qempty">Danach ist Schluss.</div>');
    h+='<p class="snote">Umsortieren und einzelne Songs entfernen geht über die Spotify-Schnittstelle nicht. Songs hinzufügen geht über das Plus an einem Song.</p>';q.innerHTML=h}
  catch(e){if(my===qSeqQ)q.innerHTML=`<div class="qempty">${esc(friendly(e))}</div>`}}
$('mqueue').addEventListener('click',()=>{const on=!qpanel.classList.contains('show');if(on)renderQ();qpanel.classList.toggle('show',on);$('mqueue').classList.toggle('act',on)});
$('qclose').addEventListener('click',()=>{qpanel.classList.remove('show');$('mqueue').classList.remove('act')});

/* =====================================================================
   Geräte
   ===================================================================== */
const DEVT={Computer:'Computer',Smartphone:'Smartphone',Speaker:'Lautsprecher',TV:'Fernseher',Tablet:'Tablet',GameConsole:'Spielkonsole',CastVideo:'Chromecast',CastAudio:'Chromecast',Automobile:'Auto',AVR:'Receiver',STB:'TV-Box',AudioDongle:'Adapter',Unknown:'Gerät'};
async function renderDev(place){const dl=$('dlist');dl.innerHTML='<div class="qempty"><i class="ld"></i></div>';place();
  try{const d=await api('/me/player/devices');let devs=(d&&d.devices)||[];
    if(sdkId&&!devs.some(x=>x.id===sdkId))devs.push({id:sdkId,name:'Clean Spotify',type:'Computer',is_active:false});
    if(!devs.length){dl.innerHTML='<div class="qempty">Kein Gerät gefunden. Öffne Spotify irgendwo oder stell in den Einstellungen auf „Nur im Browser“.</div>';place();return}
    dl.innerHTML=devs.map(x=>`<button data-d="${esc(x.id)}" data-n="${esc(isMine(x)?'diesem Browser':x.name)}" class="${x.is_active?'on':''}"><span class="dot"></span><span>${esc(isMine(x)?'Dieser Browser':x.name)}<small>${esc(isMine(x)?'Clean Spotify':(DEVT[x.type]||x.type)+(x.type==='Computer'?' · Spotify-App':''))}</small></span></button>`).join('');place()}
  catch(e){dl.innerHTML=`<div class="qempty">${esc(friendly(e))}</div>`;place()}}
$('mdev').addEventListener('click',e=>{e.stopPropagation();const d=$('dpop');if(!d.hidden){closePops();return}closePops(d);$('mdev').classList.add('act');
  const place=()=>{placeUnder(d,$('mdev'),true);const r=d.getBoundingClientRect(),b=$('mdev').getBoundingClientRect(),ar=app.getBoundingClientRect();d.style.top=(b.top-ar.top-r.height-12)+'px'};
  renderDev(place)});
$('dlist').addEventListener('click',async e=>{const b=e.target.closest('[data-d]');if(!b||b.classList.contains('on'))return;activateSdk();
  try{await api('/me/player',{method:'PUT',body:{device_ids:[b.dataset.d],play:!!playing&&!playing.paused}});$('dlist').querySelectorAll('[data-d]').forEach(x=>x.classList.toggle('on',x===b));toast(`Spielt jetzt auf ${b.dataset.n}`);pollSoon(900)}catch(err){fail(err)}});

/* =====================================================================
   Vollbild-Player (Songtexte folgen über Spicy Lyrics)
   ===================================================================== */
const fsp=$('fsp');
/* ---------- Lyrics über Spicy Lyrics (Wort für Wort) ---------- */
const SPICY_KEY='sl_pk_f0gIkjnDSsYk8usNsKjnjcW31i6E-9cuWzd7lL0Nxo0';/* öffentlicher Browser-Schlüssel (sl_pk_…), nur für schmodas.github.io freigegeben */
const LYC=new Map();let lyUri='';
/* Aufbau und Verhalten wie beim Wallpaper „Glass Lockscreen“: Silben füllen sich, das gesungene Wort wächst,
   lange Wörter wachsen Buchstabe für Buchstabe, Adlibs klein darunter, Duette rechtsbündig, Pausen als drei Punkte */
function estimateLine(text,t,end){const ws=String(text||'♪').split(/\s+/).filter(Boolean);const tot=ws.reduce((a,w)=>a+w.length,0)||1,span=Math.max(.3,end-t);let b=0;
  return{t,end,parts:ws.map(w=>{const s0=t+span*b/tot;b+=w.length;return{text:w,t:s0,end:t+span*b/tot,space:true}})}}
function fromSpicy(body){
  if(body.Type==='Static'){const src=body.Lines||body.Content||[];return{synced:false,lines:src.map(l=>({text:l.Text||(l.Lead&&l.Lead.Syllables?l.Lead.Syllables.map(x=>x.Text).join(' '):'')}))}}
  const toParts=syl=>syl.filter(x=>x&&x.Text!=null&&isFinite(x.StartTime)&&isFinite(x.EndTime)).map(x=>({text:String(x.Text),t:+x.StartTime,end:+x.EndTime,space:!x.IsPartOfWord}));
  const readBg=item=>(item.Background||[]).filter(b=>b.Syllables&&b.Syllables.length).map(b=>{const sy=b.Syllables;return{t:b.StartTime??sy[0].StartTime,end:b.EndTime??sy[sy.length-1].EndTime,parts:toParts(sy)}});
  const lines=[];
  (body.Content||[]).forEach(item=>{const bg=readBg(item),duet=!!item.OppositeAligned;
    if(item.Lead&&item.Lead.Syllables&&item.Lead.Syllables.length){const sy=item.Lead.Syllables;lines.push({t:item.Lead.StartTime??sy[0].StartTime,end:item.Lead.EndTime??sy[sy.length-1].EndTime,parts:toParts(sy),bg,duet})}
    else if(bg.length)lines.push({t:bg[0].t,end:Math.max(...bg.map(b=>b.end)),parts:[],bg,duet,bgOnly:true});
    else if(item.Text!=null)lines.push(estimateLine(item.Text,item.StartTime,item.EndTime))});
  return{synced:true,lines:lines.filter(l=>isFinite(l.t)&&isFinite(l.end)).sort((a,b)=>a.t-b.t)}}
/* Lyrics holen: zuerst direkt über die Spotify-ID, sonst Suche wie beim Wallpaper (genau → locker, Länge ±4 s, Varianten, Notfall andere Version) */
const SPY='https://api.spicylyrics.org/v1';
const spyGet=path=>fetch(SPY+path,{headers:{Authorization:'Bearer '+SPICY_KEY}});
const cleanTitle=t=>String(t||'').replace(/\s*[-–]\s*(remaster|live|mono|stereo|radio|single|edit|version).*$/i,'').replace(/\s*\((feat|ft|with)\.?[^)]*\)/i,'').trim();
const normT=x=>String(x||'').toLowerCase().replace(/\(.*?\)|\[.*?\]/g,'').replace(/[^a-z0-9äöüß]+/g,' ').trim();
const secsOf=v=>{v=+v||0;return v>10000?v/1000:v};
const hasBody=b=>b&&((b.Content&&b.Content.length)||(b.Lines&&b.Lines.length));
async function lyricsById(id){const r=await spyGet('/lyrics/'+encodeURIComponent(id));if(!r.ok)return{status:r.status};const b=(await r.json()).Body;return hasBody(b)?{body:b}:{status:204}}
async function searchSpicy(p,st){const dur=p.dur||0,title=p.t,artist=String(p.a||'').split(',')[0].trim(),album=p.albumName;
  const base={title,artist,limit:'10'};if(dur>0)base.duration=String(Math.round(dur));
  const tries=[];if(album)tries.push({...base,album});tries.push({...base});const ct=cleanTitle(title);if(ct&&ct!==title)tries.push({...base,title:ct});tries.push({q:`${ct||title} ${artist}`,limit:'10'});
  for(const t of tries){const r=await spyGet('/tracks/search?'+new URLSearchParams(t));if(!r.ok){st.miss=`Suche fehlgeschlagen (${r.status})`;continue}
    const results=((await r.json()).Body||{}).results||[];const nt=normT(title),nct=normT(ct),na=normT(p.a),out=[];
    results.forEach(x=>{const titleOk=normT(x.title)===nt||normT(x.title)===nct,artistOk=!na||(x.artists||[]).some(a=>na.includes(normT(a))||normT(a).includes(na)),lenOk=!(dur>0)||Math.abs(secsOf(x.duration)-dur)<=4,exact=x.tier==='exact';
      if(!exact&&titleOk&&artistOk&&!lenOk)st.loose.push({id:x.id,diff:Math.abs(secsOf(x.duration)-dur)});
      if(exact||(titleOk&&artistOk&&lenOk)){out.push({id:x.id,score:exact?0:1});(x.variants||[]).forEach(v=>{if(!(dur>0)||Math.abs(secsOf(v.duration)-dur)<=4)out.push({id:v.id,score:exact?.5:1.5})})}});
    out.sort((a,b)=>a.score-b.score);const ids=[...new Set(out.map(o=>o.id))].slice(0,5);if(ids.length)return ids}
  if(!st.miss)st.miss='kein passender Song gefunden';return[]}
async function getSpicy(p){if(!SPICY_KEY)return{none:true,miss:'kein Schlüssel'};const st={miss:'',loose:[]};let body=null,other=false;
  if(p.id){try{const r=await lyricsById(p.id);if(r.body)body=r.body;else if(r.status&&r.status!==404&&r.status!==204)st.miss='Fehler '+r.status}catch(e){st.miss='Spicy Lyrics nicht erreichbar'}}
  if(!body){let ids=[];try{ids=await searchSpicy(p,st)}catch(e){st.miss='Spicy Lyrics nicht erreichbar'}
    const tried=new Set([p.id]);
    for(const id of ids){if(tried.has(id))continue;tried.add(id);const r=await lyricsById(id);if(r.body){body=r.body;break}st.miss=r.status===404||r.status===204?'Song gefunden, aber keine Lyrics':'Fehler '+r.status}
    if(!body&&p.dur>0&&st.loose.length){for(const o of st.loose.sort((a,b)=>a.diff-b.diff).filter(o=>!tried.has(o.id)).slice(0,4)){const r=await lyricsById(o.id);if(!r.body)continue;const endT=+r.body.EndTime;if(!isFinite(endT)||endT<=p.dur+6){body=r.body;other=true;break}}
      if(!body)st.miss='nur andere Versionen des Songs gefunden'}}
  if(!body)return{none:true,miss:st.miss||'Spicy Lyrics hat für diesen Song nichts'};
  const out=fromSpicy(body);if(!out.lines.length)return{none:true,miss:'Lyrics leer'};
  const lk=(o)=>{if(!o||!o.username)return '';const n=esc(o.username);return /^https?:/.test(o.url||'')?`<a href="${esc(o.url)}" target="_blank" rel="noopener">${n}</a>`:n};
  let cr='Lyrics: <a href="https://spicylyrics.org" target="_blank" rel="noopener">Spicy Lyrics</a>';
  if(body.source==='spicy_lyrics'){const a=body.UploadAttribution||{},m=a.Maker,u=a.Uploader;if(m&&m.username)cr+=' · Sync von '+lk(m);if(u&&u.username&&(!m||u.username!==m.username))cr+=' · hochgeladen von '+lk(u)}
  else if(body.source)cr+=' · Quelle: '+esc(body.source.replace(/_/g,' '));
  if(other)cr+=' · andere Version, Timing kann abweichen';
  out.credit=cr;out.html=true;return out}
async function loadLyrics(p){if(LYC.has(p.uri))return LYC.get(p.uri);
  let res;try{res=await getSpicy(p)}catch(e){res={none:true,miss:'Fehler: '+(e&&e.message||e)}}
  LYC.set(p.uri,res);return res}
function setCredit(r){const n=$('lnote');if(r&&r.html)n.innerHTML=r.credit;else n.textContent=(r&&r.credit)||''}
const MIN_PAUSE=3,LONG_WORD=.6;
function addPauses(lines){const out=[];let prevEnd=0;lines.forEach(l=>{if(l.t-prevEnd>=MIN_PAUSE)out.push({t:prevEnd,end:l.t-.15,pause:true});out.push(l);prevEnd=Math.max(prevEnd,l.end,...(l.bg||[]).map(b=>b.end))});return out}
let lyLines=[],lyIdx=-1,lyScroll=null,lySmooth=0,lyLast=0;
const lyIn=()=>$('lyin');
function lyMsg(t,sub){$('lyr').innerHTML=`<div id="lyin"><div class="msg">${esc(t)}${sub?`<div class="msgSub">${esc(sub)}</div>`:''}</div></div>`;lyLines=[];lyIdx=-1}
function makeParts(container,parts){
  const groups=[];let cur=null;
  parts.forEach(p=>{if(!cur){cur={parts:[],t:p.t,end:p.end,space:false};groups.push(cur)}cur.parts.push(p);cur.end=p.end;if(p.space){cur.space=true;cur=null}});
  const fills=[],words=[];
  groups.forEach(g=>{const el=document.createElement('span');el.className='word';container.appendChild(el);
    const long=(g.end-g.t)>LONG_WORD,w={el,t:g.t,end:g.end,long,letters:[]};if(long)el.classList.add('long');
    g.parts.forEach(p=>{
      if(!long){const sp=document.createElement('span');sp.className='s';sp.textContent=p.text;el.appendChild(sp);fills.push({el:sp,t:p.t,end:p.end});return}
      const chars=Array.from(p.text||''),step=(p.end-p.t)/Math.max(1,chars.length);
      chars.forEach((ch,k)=>{const sp=document.createElement('span');sp.className='s letter';sp.textContent=ch;el.appendChild(sp);const lt=p.t+step*k,item={el:sp,t:lt,end:lt+step};fills.push(item);w.letters.push(item)})});
    words.push(w);if(g.space)container.appendChild(document.createTextNode(' '))});
  return{fills,words}}
function makeDots(container){const group=document.createElement('div');group.className='dots';const dots=[];for(let k=0;k<3;k++){const d=document.createElement('span');d.className='dot';group.appendChild(d);dots.push(d)}container.appendChild(group);return{group,dots}}
function animateDots(ui,l,pos){if(!ui)return;const len=Math.max(.5,l.end-l.t),f=Math.min(1,Math.max(0,(pos-l.t)/len));
  ui.dots.forEach((d,k)=>{let lit=f*3-k;lit=lit<0?0:lit>1?1:lit;d.style.opacity=(.3+.7*lit).toFixed(3);d.style.transform=`scale(${(1+.2*lit).toFixed(3)})`});
  let scale=1+.06*Math.sin(performance.now()/1000*Math.PI*2/1.8),alpha=1;const remain=l.end-pos;
  if(remain<.45){const k=Math.max(0,remain/.45);scale*=1+.3*(1-k);alpha=k}
  ui.group.style.transform=`scale(${scale.toFixed(3)})`;ui.group.style.opacity=alpha.toFixed(3)}
function renderLyrics(res){const box=$('lyr');box.innerHTML='<div id="lyin"></div>';const inner=lyIn();
  if(!res.synced){box.classList.add('static');res.lines.forEach(l=>{const d=document.createElement('div');d.className='line';d.textContent=l.text;inner.appendChild(d)});lyLines=[];return}
  lyLines=addPauses(res.lines.map(l=>({...l})));
  lyLines.forEach(l=>{const d=document.createElement('div');d.className='line';
    if(l.pause){d.classList.add('pause');l.dotsUI=makeDots(d)}
    else{if(l.duet)d.classList.add('duet');const lead=document.createElement('div');lead.className='lead';d.appendChild(lead);const m=makeParts(lead,l.parts);l.fills=m.fills;l.words=m.words;
      l.bgFills=[];l.bgWords=[];
      if(l.bg&&l.bg.length){const bgEl=document.createElement('div');bgEl.className='bgv';d.appendChild(bgEl);l.bg.forEach((b,k)=>{if(k>0)bgEl.appendChild(document.createTextNode(' '));const mb=makeParts(bgEl,b.parts);l.bgFills.push(...mb.fills);l.bgWords.push(...mb.words)})}
      if(l.bgOnly)lead.remove();
      d.addEventListener('click',()=>seekTo(Math.max(0,l.t-.05)))}
    l.el=d;inner.appendChild(d)});
  lyIdx=-1;lyScroll=null;lySmooth=playing?playing.el:0;inner.style.transform=`translateY(${box.clientHeight*.4}px)`}
async function showLyrics(){const p=playing;if(!p)return;const uri=p.uri;if(lyUri===uri)return;lyUri=uri;
  const box=$('lyr'),inner=lyIn();if(inner)inner.style.opacity=0;await sleep(250);if(!playing||playing.uri!==uri)return;
  box.classList.remove('static');setCredit(null);
  if(p.episode){lyMsg('Für Folgen gibt es keine Lyrics.');return}
  lyMsg('Lyrics werden geladen …');
  const res=await loadLyrics(p);if(!playing||playing.uri!==uri)return;
  const i2=lyIn();if(i2)i2.style.opacity=0;await sleep(200);if(!playing||playing.uri!==uri)return;
  if(res.none){lyMsg('Keine Lyrics verfügbar',res.miss);return}
  setCredit(res);try{renderLyrics(res)}catch(e){lyMsg('Keine Lyrics verfügbar','Fehler beim Anzeigen')}}
const LY_OFF=.15;/* Lyrics leicht früher zeigen: größer = früher, kleiner (z. B. -0.2) = später */
function animateParts(fills,words,pos){if(!fills)return;
  fills.forEach(p=>{let f=(pos-p.t)/Math.max(.05,p.end-p.t);f=f<0?0:f>1?1:f;p.el.style.setProperty('--p',(f*100).toFixed(1)+'%')});
  words.forEach(w=>{const on=pos>=w.t&&pos<w.end;w.el.classList.toggle('sing',on);
    if(!w.long)return;
    w.letters.forEach((c,j)=>{
      if(on){const since=Math.max(0,pos-c.t),ez=x=>1-Math.pow(1-Math.min(1,Math.max(0,x)),3);
        const grow=ez(since/Math.max(.35,c.end-c.t)),riseDur=Math.max(.25,c.end-c.t),arc=since<riseDur?ez(since/riseDur):1-ez((since-riseDur)/.9);
        const power=Math.min(1,Math.max(0,(w.end-w.t-LONG_WORD)/2.4)),hold=ez((pos-w.t)/1.2),amp=.6*power*hold*(since>0?1:0),tm=performance.now()/1000;
        const jx=amp*Math.sin(tm*38+j*1.7),jy=amp*.6*Math.sin(tm*43+j*2.9),lift=3+7*power,bigger=.16+.1*power,glow=.6+.35*power;
        c.el.style.transition='none';
        c.el.style.transform=`translate(${jx.toFixed(2)}px,${(jy-lift*Math.max(arc,.35*power*hold)).toFixed(2)}px) scale(${(1+bigger*grow).toFixed(3)}) translateZ(0)`;
        c.el.style.filter=`drop-shadow(0 0 ${(10+8*power).toFixed(0)}px rgba(255,255,255,${(glow*Math.max(arc,.4*power*hold)).toFixed(3)}))`;c.active=true}
      else if(c.active){c.el.style.transition='';c.el.style.transform='';c.el.style.filter='';c.active=false}})})}
function lyUpdate(){if(!lyLines.length||!playing)return;
  const now=performance.now(),dt=Math.min(.1,lyLast?(now-lyLast)/1000:0);lyLast=now;
  if(!playing.paused)lySmooth+=dt;const drift=playing.el-lySmooth;
  if(Math.abs(drift)>2)lySmooth=playing.el;else if(!playing.paused)lySmooth+=Math.max(-dt*.15,Math.min(dt*.15,drift*.05));else lySmooth+=drift*.1;
  const pos=lySmooth+LY_OFF,L=lyLines;let idx=-1;for(let k=0;k<L.length;k++){if(L[k].t<=pos)idx=k;else break}
  if(idx!==lyIdx){L.forEach((l,k)=>l.el&&l.el.classList.toggle('active',k===idx));
    if(lyIdx>=0&&L[lyIdx]&&L[lyIdx].words){const old=L[lyIdx];old.words.concat(old.bgWords||[]).forEach(w=>{w.el.classList.remove('sing');w.letters.forEach(c=>{c.el.style.transition='';c.el.style.transform='';c.el.style.filter='';c.active=false})})}
    lyIdx=idx}
  const box=$('lyr'),inner=lyIn(),act=idx>=0?L[idx].el:null;
  if(inner){const anchor=box.clientHeight/2-(act?act.offsetHeight/2:0),tgt=Math.round(anchor-(act?act.offsetTop:0));if(lyScroll===null||Math.abs(tgt-lyScroll)>=1){inner.style.transform=`translateY(${tgt}px)`;lyScroll=tgt}}
  if(idx>=0){const l=L[idx];if(l.pause){animateDots(l.dotsUI,l,pos);return}animateParts(l.fills,l.words,pos);animateParts(l.bgFills,l.bgWords,pos)}}
function fspUpdate(){if(fsp.hidden||!playing)return;const d=playing.dur||1;$('ffill').style.width=(Math.min(1,playing.el/d)*100).toFixed(2)+'%';$('fcur').textContent=fmt(playing.el);$('fdur').textContent=fmt(d);try{lyUpdate()}catch(e){console.error('Lyrics-Fehler:',e);lyLines=[]}}
let fspCover='';
function fspSync(){if(fsp.hidden||!playing)return;const p=playing,c=p.coverL||p.cover;$('fbg').style.backgroundImage=`url("${c}")`;$('flabelimg').style.backgroundImage=`url("${c}")`;
  $('ftitle').textContent=p.t;$('fartist').textContent=[p.a,p.albumName].filter(Boolean).join(' · ');$('fplay').innerHTML=p.paused?ICON_PLAY:ICON_PAUSE;$('fspin').className='spin '+(p.paused?'paused':'playing');
  if(c&&fspCover!==c){fspCover=c;setTheme({cover:c,colors:null,lum:.3},true)}
  showLyrics();fspUpdate()}
/* Die Schallplatte im Player fliegt groß in den Vollbild-Player und beim Schließen wieder zurück */
const mdiscEl=document.querySelector('.mdisc'),fdiscEl=document.querySelector('.fdisc');let fspBusy=false;
function discDelta(){const a=mdiscEl.getBoundingClientRect(),b=fdiscEl.getBoundingClientRect();return `translate(${(a.left+a.width/2-(b.left+b.width/2)).toFixed(1)}px,${(a.top+a.height/2-(b.top+b.height/2)).toFixed(1)}px) scale(${(a.width/b.width).toFixed(4)})`}
function openFsp(){if(!playing){toast('Starte zuerst einen Song');return}if(fspBusy||!fsp.hidden)return;fspBusy=true;
  fsp.classList.remove('on','out');fsp.hidden=false;lyUri='';fspCover='';fspSync();
  fdiscEl.style.transition='none';fdiscEl.style.transform=discDelta();mdiscEl.style.visibility='hidden';void fdiscEl.offsetWidth;
  requestAnimationFrame(()=>{fsp.classList.add('on');fdiscEl.style.transition='transform .9s cubic-bezier(.22,.9,.24,1)';fdiscEl.style.transform='none'});
  setTimeout(()=>{fspBusy=false},900)}
function closeFsp(){if(fspBusy||fsp.hidden)return;fspBusy=true;
  fsp.classList.add('out');fsp.classList.remove('on');
  fdiscEl.style.transition='transform .75s cubic-bezier(.5,0,.2,1)';fdiscEl.style.transform=discDelta();
  if(bgItem)setTheme(bgItem);
  setTimeout(()=>{fsp.hidden=true;fsp.classList.remove('out');fdiscEl.style.transition='none';fdiscEl.style.transform='';mdiscEl.style.visibility='';fspBusy=false},760)}
let fsBig=!!store.get('cs-fsbig',false);fsp.classList.toggle('big',fsBig);
/* Umschalten mit Gleit-Animation: Lage und Größe vorher/nachher messen und die Teile vom alten zum neuen Platz fahren lassen */
function toggleFsMode(){
  const parts=[fdiscEl,...document.querySelectorAll('.fleft > :not(.fdisc)')];
  const before=parts.map(el=>el.getBoundingClientRect());
  fsBig=!fsBig;store.set('cs-fsbig',fsBig);fsp.classList.toggle('big',fsBig);
  if(!fsp.hidden&&!fspBusy){const dur=1300,easing='cubic-bezier(.45,0,.2,1)';
    parts.forEach((el,k)=>{const a=before[k],b=el.getBoundingClientRect();if(!b.width)return;
      const dx=(a.left+a.width/2)-(b.left+b.width/2),dy=(a.top+a.height/2)-(b.top+b.height/2),sc=el===fdiscEl?a.width/b.width:1;
      el.animate([{transform:`translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) scale(${sc.toFixed(4)})`},{transform:'translate(0,0) scale(1)'}],{duration:dur,easing})})}
$('fmode').setAttribute('aria-pressed',String(!fsBig));if(!fsBig)setTimeout(()=>{lyScroll=null;try{lyUpdate()}catch(e){}},50)}
$('fmode').addEventListener('click',toggleFsMode);$('fmode').setAttribute('aria-pressed',String(!fsBig));
document.addEventListener('keydown',e=>{if(fsp.hidden||e.target.tagName==='INPUT')return;if(e.key==='l'||e.key==='L'){e.preventDefault();toggleFsMode()}});
mdiscEl.addEventListener('click',openFsp);mdiscEl.setAttribute('role','button');mdiscEl.setAttribute('title','Groß anzeigen');
$('fclose').addEventListener('click',closeFsp);fdiscEl.addEventListener('click',closeFsp);fdiscEl.setAttribute('title','Zurück');
$('fplay').addEventListener('click',togglePause);$('fnext').addEventListener('click',next);$('fprev').addEventListener('click',prev);
$('fbar').addEventListener('click',e=>{if(!playing)return;const r=$('fbar').getBoundingClientRect();seekTo(Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*playing.dur)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!fsp.hidden){closeFsp();e.stopImmediatePropagation()}else if(!$('settings').hidden){$('settings').hidden=true;e.stopImmediatePropagation()}else closePops()}},true);

/* =====================================================================
   Zufall, Wiederholen, Lautstärke
   ===================================================================== */
let shufOn=false,repMode=0,vol=store.get('cs-vol',70),volMuted=false,volBusy=false,volAt=0,volT=null;
function syncShuf(){$('mshuf').setAttribute('aria-pressed',shufOn)}
function syncRep(){const b=$('mrep');b.classList.toggle('on',repMode>0);b.classList.toggle('one',repMode===2);b.setAttribute('aria-label',['Wiederholen aus','Playlist/Album wiederholen','Song wiederholen'][repMode])}
$('mshuf').addEventListener('click',async()=>{
  /* An: eigener Mix der aktuellen Quelle ab dem laufenden Song. Aus: zurück zur normalen Reihenfolge an derselben Stelle. */
  if(!playing){toast('Starte zuerst einen Song');return}
  const src=mixSource();
  if(!shufOn&&src){const ok=await playMix(src,playing.uri,Math.round(playing.el*1000));if(ok){toast('Zufall an · eigener Mix');return}}
  if(shufOn&&MIX&&MIX.shuffled&&MIX.it){const it=MIX.it,cur=playing.uri,pos=Math.round(playing.el*1000);MIX=null;shufOn=false;syncShuf();hold(2500);
    try{if(it.type==='album'||it.type==='playlist'||it.type==='liked')await playReq({context_uri:ctxFor(it),offset:{uri:cur},position_ms:pos});
      else{const us=it.tracks.filter(x=>!x.local).map(x=>x.uri);await playReq({uris:us,offset:{position:Math.max(0,us.indexOf(cur))},position_ms:pos});MIX={it,src:it.uri,set:new Set(us),shuffled:false}}
      toast('Zufall aus')}catch(e){holdUntil=0;fail(e)}pollSoon(800);return}
  shufOn=!shufOn;syncShuf();hold(2000);try{await api('/me/player/shuffle',{method:'PUT',query:{state:shufOn}});toast(shufOn?'Zufallswiedergabe an':'Zufallswiedergabe aus')}catch(e){shufOn=!shufOn;syncShuf();holdUntil=0;fail(e)}});
$('mrep').addEventListener('click',async()=>{const old=repMode;repMode=(repMode+1)%3;syncRep();hold(2000);try{await api('/me/player/repeat',{method:'PUT',query:{state:['off','context','track'][repMode]}});toast(['Wiederholen aus','Playlist/Album wiederholen','Song wiederholen'][repMode])}catch(e){repMode=old;syncRep();holdUntil=0;fail(e)}});
const VOL_ICONS={0:'<path d="M11 5L6 9H3v6h3l5 4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6"/>',1:'<path d="M11 5L6 9H3v6h3l5 4z" fill="currentColor"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5"/>',2:'<path d="M11 5L6 9H3v6h3l5 4z" fill="currentColor"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18.5 6.5a7.5 7.5 0 0 1 0 11"/>'};
function syncVol(){const v=volMuted?0:vol;$('mvol').innerHTML=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${VOL_ICONS[v===0?0:v<50?1:2]}</svg>`;const r=$('vrange');r.value=v;r.style.setProperty('--v',v+'%');$('vtrack').style.setProperty('--v',v+'%');const r2=$('vrange2');if(r2){r2.value=v;r2.style.setProperty('--v',v+'%');$('vmute').innerHTML=$('mvol').innerHTML}}
function sendVol(){volAt=Date.now();clearTimeout(volT);volT=setTimeout(()=>{const v=volMuted?0:vol;store.set('cs-vol',vol);api('/me/player/volume',{method:'PUT',query:{volume_percent:v}}).catch(e=>{if(e.status!==404)fail(e)})},220)}
$('vrange').addEventListener('input',e=>{vol=+e.target.value;volMuted=vol===0;syncVol();sendVol()});
$('vrange').addEventListener('pointerdown',()=>{volBusy=true});addEventListener('pointerup',()=>{volBusy=false});
const narrowVol=()=>matchMedia('(max-width:900px)').matches;
function toggleMute(){volMuted=!volMuted;if(!volMuted&&vol===0)vol=50;syncVol();sendVol()}
$('mvol').addEventListener('click',e=>{if(!narrowVol()){toggleMute();return}e.stopPropagation();const vp=$('volpop');if(!vp.hidden){vp.hidden=true;return}closePops(vp);vp.hidden=false;
  const r=vp.getBoundingClientRect(),b=$('mvol').getBoundingClientRect(),ar=app.getBoundingClientRect();vp.style.left=Math.max(12,Math.min(ar.width-r.width-12,b.left+b.width/2-r.width/2-ar.left))+'px';vp.style.top=(b.top-ar.top-r.height-12)+'px'});
$('vmute').addEventListener('click',e=>{e.stopPropagation();toggleMute()});
/* Lautstärke-Beule: beim Drüberfahren wächst sie rund aus dem Player nach oben */
const vb=$('vbulge'),vbPath=vb.querySelector('path'),vbSvg=vb.querySelector('svg'),vbIn=vb.querySelector('.vbin'),vtrack=$('vtrack');
const VB={W:44,H:110,r:14,pad:14};let vbE=0,vbGoal=0,vbFrom=0,vbT0=0,vbRaf=null,vbHideT=null,vbDrag=false;
function vbPlace(){const m=mini.getBoundingClientRect(),b=$('mvol').getBoundingClientRect(),a=app.getBoundingClientRect();const w=VB.W+2*VB.r,h=VB.H+VB.pad;
  Object.assign(vb.style,{width:w+'px',height:h+'px',left:(b.left+b.width/2-a.left-w/2).toFixed(2)+'px',top:(m.top-a.top-h).toFixed(2)+'px'});vbSvg.setAttribute('width',w);vbSvg.setAttribute('height',h);
  Object.assign(vtrack.style,{top:(VB.pad+22)+'px',height:(VB.H-22-6)+'px'})}
function vbDraw(e){const {W,H,r,pad}=VB,h=H+pad,hc=Math.max(0,H*e),rr=Math.min(r,hc*.5),tr=Math.max(.01,Math.min(W/2,hc-rr)),yt=h-hc,f=n=>n.toFixed(2);
  const open=`M${f(r-rr)} ${h}A${f(rr)} ${f(rr)} 0 0 0 ${r} ${f(h-rr)}L${r} ${f(yt+tr)}A${W/2} ${f(tr)} 0 0 1 ${r+W} ${f(yt+tr)}L${r+W} ${f(h-rr)}A${f(rr)} ${f(rr)} 0 0 0 ${f(r+W+rr)} ${h}`;
  vb.style.clipPath=hc<.5?"path('M0 0Z')":`path('${open}Z')`;vbPath.setAttribute('d',hc<.5?'':open);
  {const m=mini.getBoundingClientRect(),b=vb.getBoundingClientRect(),c=b.left-m.left+r+W/2,half=hc<.5?0:W/2+rr-.5;mini.style.setProperty('--g1',(c-half).toFixed(2)+'px');mini.style.setProperty('--g2',(c+half).toFixed(2)+'px')}
  vbIn.style.opacity=Math.max(0,Math.min(1,(e-.5)/.4)).toFixed(3);vbIn.style.transform=`translateY(${(H*(1-Math.min(1,e))).toFixed(1)}px)`}
function vbStep(t){const open=vbGoal>vbFrom,dur=open?620:440,p=Math.min(1,(t-vbT0)/dur);
  const k=open?1-Math.pow(1-p,4):(p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2);/* auf: ruhig auslaufen, ohne Nachfedern; zu: weich */
  vbE=vbFrom+(vbGoal-vbFrom)*k;vbDraw(vbE);
  if(p<1)vbRaf=requestAnimationFrame(vbStep);else{vbRaf=null;vbE=vbGoal;vbDraw(vbE);if(!vbGoal)vb.classList.remove('on')}}
function vbSet(g){clearTimeout(vbHideT);if(g===vbGoal)return;if(g){vbPlace();vb.classList.add('on')}vbFrom=vbE;vbGoal=g;vbT0=performance.now();if(!vbRaf)vbRaf=requestAnimationFrame(vbStep)}
function vbLater(){clearTimeout(vbHideT);vbHideT=setTimeout(()=>{if(!vbDrag)vbSet(0)},260)}
$('mvol').addEventListener('mouseenter',()=>{if(!narrowVol()&&mini.classList.contains('show'))vbSet(1)});
$('mvol').addEventListener('mouseleave',vbLater);
vb.addEventListener('mouseenter',()=>clearTimeout(vbHideT));vb.addEventListener('mouseleave',vbLater);
function vbVal(y){const r=vtrack.getBoundingClientRect();return Math.round(Math.max(0,Math.min(1,(r.bottom-y)/r.height))*100)}
function vbApply(v){vol=v;volMuted=v===0;syncVol();sendVol()}
vb.addEventListener('pointerdown',e=>{if(vbGoal!==1)return;e.preventDefault();vb.setPointerCapture(e.pointerId);vbDrag=true;volBusy=true;vbApply(vbVal(e.clientY))});
vb.addEventListener('pointermove',e=>{if(vbDrag)vbApply(vbVal(e.clientY))});
const vbEnd=()=>{if(!vbDrag)return;vbDrag=false;volBusy=false;if(!vb.matches(':hover'))vbLater()};vb.addEventListener('pointerup',vbEnd);vb.addEventListener('pointercancel',vbEnd);
[vb,$('mvol')].forEach(el=>el.addEventListener('wheel',e=>{if(narrowVol())return;e.preventDefault();e.stopPropagation();vbApply(Math.max(0,Math.min(100,(volMuted?0:vol)-Math.sign(e.deltaY)*5)))},{passive:false}));
addEventListener('resize',()=>{if(vbGoal)vbPlace()});
$('vrange2').addEventListener('input',e=>{vol=+e.target.value;volMuted=vol===0;syncVol();sendVol()});
$('vrange2').addEventListener('pointerdown',()=>{volBusy=true});
$('volpop').addEventListener('click',e=>e.stopPropagation());
syncVol();

/* =====================================================================
   Tabs: Home, Suche, Bibliothek, Erstellen
   ===================================================================== */
const recentRank=new Map();
function rankOf(it){return recentRank.has(it.uri)?recentRank.get(it.uri):(it.rank!=null?it.rank:9999)}
function listFor(){
  if(tab==='library'){
    const srt=a=>libSort==='az'?a.slice().sort((x,y)=>x.title.localeCompare(y.title,'de')):a.slice().sort((x,y)=>rankOf(x)-rankOf(y));
    if(libSub==='pl')return [LIKED_PL,...srt(LIB.playlists)];
    if(libSub==='al')return srt(LIB.albums);
    if(libSub==='ar')return srt(LIB.artists);
    if(libSub==='pod')return srt(LIB.shows);
    if(libSub==='book')return srt(LIB.books);
    return [LIKED_PL,...srt([...LIB.playlists,...LIB.albums,...LIB.artists,...LIB.shows,...LIB.books])];
  }
  if(tab==='create')return CREATE;
  if(tab==='home')return homeSub==='all'?SECTIONS_ALL:homeSub==='music'?SECTIONS_MUSIC:homeSub==='pod'?LIB.shows:LIB.books;
  return query.trim()?searchRes:HIST.slice();
}
function renderSub(){
  const chips=(arr,cur)=>arr.map(([k,l])=>`<button class="chip" data-s="${k}" aria-pressed="${cur===k}">${l}</button>`).join('');
  if(tab==='home'){
    const opts=[['all','Alle'],['music','Musik']];if(LIB.shows.length)opts.push(['pod','Podcasts']);if(LIB.books.length)opts.push(['book','Hörbücher']);
    if(!opts.some(o=>o[0]===homeSub))homeSub='all';
    sub.innerHTML=opts.length>2?chips(opts,homeSub):'';
    sub.querySelectorAll('.chip').forEach(c=>c.addEventListener('click',()=>{if(homeSub===c.dataset.s)return;homeSub=c.dataset.s;renderSub();go(()=>switchList(listFor()))}))}
  else if(tab==='search'){sub.innerHTML=`<label class="sfield"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><input class="search" id="q" type="search" placeholder="Was willst du hören?" autocomplete="off" value="${esc(query)}"></label>`;const q=$('q');q.addEventListener('input',()=>{query=q.value;onQuery()});setTimeout(()=>q.focus(),50)}
  else if(tab==='library'){
    const opts=[['all','Alle']];if(LIB.playlists.length)opts.push(['pl','Playlists']);if(LIB.albums.length)opts.push(['al','Alben']);if(LIB.artists.length)opts.push(['ar','Künstler']);if(LIB.shows.length)opts.push(['pod','Podcasts']);if(LIB.books.length)opts.push(['book','Hörbücher']);
    if(!opts.some(o=>o[0]===libSub))libSub='all';
    sub.innerHTML=chips(opts,libSub)+`<span class="chipsep"></span><button class="chip sortchip" id="lsort" title="Sortierung ändern"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/></svg>${libSort==='az'?'A–Z':'Zuletzt gehört'}</button>`;
    sub.querySelectorAll('[data-s]').forEach(c=>c.addEventListener('click',()=>{if(libSub===c.dataset.s)return;libSub=c.dataset.s;renderSub();go(()=>switchList(listFor()))}));
    $('lsort').addEventListener('click',()=>{libSort=libSort==='az'?'recent':'az';store.set('cs-sort',libSort);renderSub();go(()=>switchList(listFor()))})}
  else sub.innerHTML='';
}
let switching=false,swV=0,swNext=null,vix=null,swBrake=null;
const SW_MAX=6.5,SW_ACC=12,SW_BR=1,SW_GAP=6;let swMax=SW_MAX,swAcc=SW_ACC;
function switchList(nl){
  if(switching)return;
  if(!list.length){setList(nl,true);if(swCb){const c=swCb;swCb=null;setTimeout(c,500)}return}
  switching=true;labelGoal=1;fwd=null;swNext=nl;swV=0;
  const n=list.length,nearStart=pos<=(n-1)/2,K=Math.max(0,Math.min(nl.length-1,5)),part=nl.slice(0,K+1);
  vix=list.map((_,i)=>i);
  const newEls=part.map(it=>{const e=document.createElement('div');e.className='cv'+(it.round?' round':'');e.style.opacity=0;e._v=0;e._it=it;e.style.width=e.style.height=G.base+'px';wheel.appendChild(e);return e});
  if(nearStart){part.forEach((_,i)=>vix.push(i-(K+1)-SW_GAP));target=-(K+1)-SW_GAP}
  else{part.forEach((_,i)=>vix.push(n-1+SW_GAP+i));target=n-1+SW_GAP}
  /* weiter Weg = schneller: nie viel länger als gut eine Sekunde, kurze Wege wie bisher */
  {const dist=Math.abs(target-pos);swMax=Math.max(SW_MAX,dist/1.0);swAcc=Math.max(SW_ACC,swMax*2.2)}
  els=els.concat(newEls);
}
/* Reiterwechsel oben: nur Rad = volle Animation, Platte draußen oder Künstlerseite = schneller,
   tiefer (Album aus einer Künstlerseite geöffnet) = alles kurz ausblenden */
let goT=null;
function go(fn,tries=0){clearTimeout(goT);
  /* mitten in einer Animation: kurz warten und dann den zuletzt geklickten Reiter nehmen */
  if(switching||busy||!['open','section','browse'].includes(state)){if(tries<40)goT=setTimeout(()=>go(fn,tries+1),150);return}
  if(state==='open'&&fromSec)fadeAll(fn);
  else if(state==='open')close(()=>go(fn),true);else if(state==='section')closeSection(fn,true);else if(state==='browse')fn()}
function fadeAll(cb){busy=true;back.classList.remove('show');
  const parts=[wheel,rec,tl,flabel,flabel2],anims=parts.map(el=>el.animate([{opacity:0}],{duration:300,easing:'ease-out',fill:'forwards'}));tl.classList.remove('show','ready');
  setTimeout(()=>{
    rec.style.transition='none';disc.style.transition='none';scl.style.transition='none';rec.style.opacity=0;rec.style.transform=startTransform();scl.style.transform=startScale();disc.style.transform='rotate(0deg)';spinEl.className='spin';
    tl.classList.remove('closing');els2.forEach(e=>e.remove());els2=[];list2=[];fly=null;
    els.forEach(e=>e.remove());els=[];list=[];
    dropProf();fromSec=false;secParent=null;entPrev=null;fwd=null;openIdx=-1;focusIdx=-1;focus2=-1;state='browse';
    openMix=mixGoal=0;labelMix=labelGoal=0;rMix=rGoal=0;secFade=secFadeGoal=0;flabel2.style.opacity=0;
    $('keys').style.opacity=1;busy=false;
    tl.style.transition='none';anims.forEach(a=>a.cancel());void tl.offsetWidth;tl.style.transition='';
    if(cb)cb()},320)}
document.querySelectorAll('.nav button').forEach(b=>b.addEventListener('click',()=>{
  const t=b.dataset.tab;if(t===tab&&state==='browse')return;
  document.querySelectorAll('.nav button').forEach(x=>x.setAttribute('aria-current',x===b));
  go(()=>{tab=t;renderSub();switchList(listFor())});
}));
back.addEventListener('click',()=>{if(state==='section'){if(profTl)closeProf();else closeSection()}else close()});
$('fs').addEventListener('click',()=>{try{if(document.fullscreenElement)document.exitFullscreen();else{const p=document.documentElement.requestFullscreen();if(p&&p.catch)p.catch(()=>{})}}catch(e){}});

/* =====================================================================
   Suche: leeres Feld = Suchverlauf, beim Tippen echte Ergebnisse
   ===================================================================== */
const SONGS=new Map();let searchRes=[],qSeq=0,qTimer=null;
function songItem(tr){const id='song:'+tr.uri;if(SONGS.has(id)){const o=SONGS.get(id);if(tr.artists&&tr.artists.length&&!(o.song.artists||[]).some(x=>x.id))o.song.artists=tr.artists;return o}
  const s={id,uri:tr.uri,type:'song',title:tr.t,artist:[tr.a,tr.albumName].filter(Boolean).join(' · '),kind:tr.episode?'Folge':'Song',cover:tr.cover,coverL:tr.coverL||tr.cover,tracks:[],song:tr};
  if(!s.cover)placeholder(s);SONGS.set(id,s);return s}
function onQuery(){clearTimeout(qTimer);const q=query.trim();
  if(!q){qSeq++;searchRes=[];if(state==='browse'&&!switching&&tab==='search')setList(HIST.slice(),false);return}
  qTimer=setTimeout(async()=>{const my=++qSeq;showLoad('Suche …');
    try{const r=await api('/search',{query:{q,type:'artist,album,playlist,track,show',limit:10}});
      if(my!==qSeq)return;
      const ar=(r.artists&&r.artists.items||[]).filter(Boolean).map(fromArtist);
      const al=(r.albums&&r.albums.items||[]).filter(Boolean).map(fromAlbum);
      const pl=(r.playlists&&r.playlists.items||[]).filter(Boolean).map(fromPlaylist);
      const sh=(r.shows&&r.shows.items||[]).filter(Boolean).map(fromShow);
      const so=(r.tracks&&r.tracks.items||[]).filter(Boolean).map(t=>{const tr=trackOf(t);tr.coverL=pickImg(t.album&&t.album.images,640);return songItem(tr)});
      const seen=new Set();searchRes=[...ar.slice(0,2),...so.slice(0,4),...al,...pl,...ar.slice(2),...sh,...so.slice(4)].filter(x=>x&&!seen.has(x.id)&&seen.add(x.id));
      if(tab==='search'&&state==='browse'){if(switching)swNext=searchRes;else setList(searchRes,false)}
    }catch(e){if(my===qSeq)fail(e)}finally{hideLoad()}},350)}
let HIST=[];
function histRec(it){const b={u:it.uri,ty:it.type,id:it.id,t:it.title,a:it.artist,k:it.kind,c:/^https?:/.test(it.cover||'')?it.cover:null,cl:/^https?:/.test(it.coverL||'')?it.coverL:null,r:!!it.round};
  if(it.song){const s=it.song;b.s={t:s.t,a:s.a,s:s.s,uri:s.uri,id:s.id,cover:s.cover,coverL:s.coverL,albumName:s.albumName,albumUri:s.albumUri,episode:!!s.episode,artists:s.artists}}
  if(it.type==='album')b.ar=it.artists;if(it.type==='playlist')b.own=!!it.own;return b}
function histItem(b){if(b.s)return songItem(b.s);if(ITEMS.has(b.u))return ITEMS.get(b.u);
  const it={id:b.id,uri:b.u,type:b.ty,title:b.t,artist:b.a,kind:b.k,cover:b.c,coverL:b.cl||b.c,round:b.r,artists:b.ar,own:b.own,tracks:b.ty==='artist'?[]:null,items:null};
  if(!it.cover){it.colors=PAL[hash(it.id||it.uri)%PAL.length];it.style=b.ty==='artist'?'artist':hash(it.id||'')%5;paint(it)}
  ITEMS.set(b.u,it);return it}
function loadHist(){const raw=store.get('cs-hist2',[]);HIST=Array.isArray(raw)?raw.map(b=>{try{return histItem(b)}catch(e){return null}}).filter(Boolean):[]}
function addHist(it){if(it.create||it.type==='sec'||it.type==='me'||it.type==='liked'||it.type==='artistprof')return;HIST=[it,...HIST.filter(h=>h.id!==it.id)].slice(0,24);store.set('cs-hist2',HIST.map(histRec))}

/* =====================================================================
   Eingabe
   ===================================================================== */
let acc=0;
app.addEventListener('wheel',e=>{if(tl.contains(e.target)||qpanel.contains(e.target)||e.target.closest('.more,.dpop,.pmenu,.modal,.fsp'))return;e.preventDefault();if(state!=='browse'&&state!=='section')return;const dl=e.deltaY||e.deltaX;if(!dl)return;
  if(e.deltaMode===1||Math.abs(dl)>=50){acc=0;stepBy(Math.sign(dl));return}
  acc+=dl;while(Math.abs(acc)>=45){stepBy(Math.sign(acc));acc-=Math.sign(acc)*45}},{passive:false});
function stepBy(s){if(switching)return;if(state==='browse')target=clampT(Math.round(target)+s);else if(state==='section')target2=clamp2(Math.round(target2)+s)}
let ty=null,t0=0;
wheel.addEventListener('touchstart',e=>{if(state!=='browse'&&state!=='section')return;ty=e.touches[0].clientY;t0=state==='section'?target2:target;dragging=true},{passive:true});
wheel.addEventListener('touchmove',e=>{if(ty===null)return;const v=t0+(ty-e.touches[0].clientY)/(G.base*.8);if(state==='section')target2=clamp2(v);else target=clampT(v)},{passive:true});
wheel.addEventListener('touchend',()=>{dragging=false;if(ty!==null){if(state==='section')target2=clamp2(Math.round(target2));else target=clampT(Math.round(target));ty=null}});
document.addEventListener('keydown',e=>{
  const inInput=e.target.tagName==='INPUT'||e.target.isContentEditable;
  if(!$('login').hidden)return;
  if(e.key==='ArrowDown'||e.key==='ArrowRight'){if((state==='browse'||state==='section')&&!(inInput&&e.key==='ArrowRight')){e.preventDefault();stepBy(1)}}
  else if(e.key==='ArrowUp'||e.key==='ArrowLeft'){if((state==='browse'||state==='section')&&!(inInput&&e.key==='ArrowLeft')){e.preventDefault();stepBy(-1)}}
  else if(e.key==='Enter'){if(state==='browse'&&list.length){e.preventDefault();open(clampT(Math.round(target)))}else if(state==='section'){e.preventDefault();pick(clamp2(Math.round(target2)))}}
  else if(e.key==='Escape'||(e.key==='Backspace'&&!inInput)){if(state==='open'){e.preventDefault();close()}else if(state==='section'){e.preventDefault();if(profTl)closeProf();else closeSection()}else if(inInput)e.target.blur()}
  else if(e.key===' '&&!inInput){e.preventDefault();if(state==='open'&&!isPlayingFrom(list[openIdx]))play(list[openIdx],0);else togglePause()}
});
addEventListener('resize',geo);

/* =====================================================================
   Künstler- und Profilseite
   ===================================================================== */
let swCb=null,entPrev=null;
function openEntity(ent){if(!ent)return;
  const go2=()=>{if(state!=='browse'||switching)return;entPrev=list;swCb=()=>open(0);switchList([ent])};
  if(state==='open'&&fromSec&&!busy){const keep=entPrev||(secParent&&secParent.list)||null;fadeAll(()=>{go2();entPrev=keep})}else if(state==='open')close(go2,true);else if(state==='section')closeSection(go2,true);else go2()}
function artistLoad(a){return async()=>{
  if(!a.full){try{const full=await api(`/artists/${a.id}`);a.full=true;if(full.images&&full.images.length&&a.painted){a.cover=pickImg(full.images,300);a.coverL=pickImg(full.images,640);a.painted=false;a.colors=null;a.lum=null;refreshCover(a)}
    if(full.genres&&full.genres.length)a.stats=full.genres.slice(0,3).join(' · ');if(full.followers&&full.followers.total)a.stats=(a.stats?a.stats+' · ':'')+full.followers.total.toLocaleString('de-DE')+' Follower'}catch(e){}}
  const get=(g,max)=>pages(`/artists/${a.id}/albums`,{include_groups:g,limit:10},max).catch(()=>[]);
  const [al,si,fe]=await Promise.all([get('album,compilation',50),get('single',50),get('appears_on',30)]);
  const seen=new Set(),uniq=arr=>arr.filter(Boolean).filter(x=>{const k=x.name.toLowerCase()+'|'+x.album_type;if(seen.has(k))return false;seen.add(k);return true}).map(fromAlbum);
  const A=uniq(al),S=uniq(si),F=uniq(fe.filter(x=>x&&x.album_type!=='compilation'));
  const out=[profOf(a)];
  if(A.length)out.push(divOf(a,'Alben',A.length),...A);
  if(S.length)out.push(divOf(a,'Singles',S.length),...S);
  if(F.length)out.push(divOf(a,'Features',F.length),...F);
  return out}}
/* Trenner im Rad: nur ein Schriftzug wie „Singles“, lässt sich nicht öffnen */
function divOf(a,name,n){return {id:'div-'+a.id+'-'+name,uri:'',type:'divider',divider:true,title:name,kind:'Abschnitt',artist:`${n} ${n===1?{Alben:'Album',Singles:'Single',Features:'Feature'}[name]:name} von ${a.title}`,cover:null}}
/* Profil-Cover eines Künstlers: öffnet wie ein Album, mit seinen beliebtesten Songs */
function profOf(a){if(a.prof){a.prof.stats=a.stats;return a.prof}
  const p={id:'prof-'+a.id,uri:a.uri,type:'artistprof',title:a.title,artist:'Profil · Beliebte Songs',kind:'Profil',cover:a.cover,coverL:a.coverL,colors:a.colors,lum:a.lum,tracks:null,ref:a,stats:a.stats};
  a.prof=p;paintProf(p);return p}
function paintProf(p){const a=p.ref;
  const draw=img=>{const S=400,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d');
    if(img){const s=Math.min(img.width,img.height);g.drawImage(img,(img.width-s)/2,(img.height-s)/2,s,s,0,0,S,S)}else{const cs=a.colors||PAL[hash(a.id)%PAL.length];g.fillStyle=cs[1];g.fillRect(0,0,S,S)}
    const gr=g.createLinearGradient(0,S*.45,0,S);gr.addColorStop(0,'rgba(0,0,0,0)');gr.addColorStop(1,'rgba(0,0,0,.78)');g.fillStyle=gr;g.fillRect(0,0,S,S);
    g.textBaseline='bottom';g.fillStyle='#fff';const f=fitLines(g,a.title,'800','Syne, Arial Black, sans-serif',38,20,S-48,2);let y=S-26;for(let k=f.lines.length-1;k>=0;k--){g.fillText(f.lines[k],24,y);y-=Math.round(f.size*1.1)}
    g.font='700 15px Manrope, sans-serif';g.fillStyle='rgba(255,255,255,.78)';g.fillText('PROFIL · BELIEBTE SONGS',24,y-2);
    try{p.cover=c.toDataURL('image/jpeg',.88);p.coverL=a.coverL&&/^https?:/.test(a.coverL)?a.coverL:p.cover;p.colors=null;p.lum=null;measure(p,c);refreshCover(p)}catch(e){}};
  if(a.coverL&&/^https?:/.test(a.coverL))loadImg(a.coverL).then(draw).catch(()=>{});else draw(null)}
function wireArtist(a){if(!a.load)a.load=artistLoad(a);return a}
/* Klick im Player: Titel/Album öffnet das Album (bzw. den Podcast), Künstlername die Künstlerseite */
async function openAlbumByUri(uri){if(!uri)return;let it=ITEMS.get(uri);
  if(!it){const [,type,id]=uri.split(':');showLoad();try{it=type==='show'?fromShow(await api('/shows/'+id)):fromAlbum(await api('/albums/'+id))}catch(e){hideLoad();fail(e);return}hideLoad()}
  if(state==='open'&&list[openIdx]===it)return;openEntity(it)}
$('mt').addEventListener('click',()=>{if(playing&&playing.albumUri)openAlbumByUri(playing.albumUri)});
$('ma').addEventListener('click',e=>{const a=e.target.closest('[data-artist],[data-album]');if(!a||!playing)return;if(a.dataset.artist)openArtistById(a.dataset.artist);else openAlbumByUri(playing.albumUri)});
async function openArtistById(id){if(!id)return;let a=ITEMS.get('spotify:artist:'+id);
  if(!a){showLoad();try{a=fromArtist(await api(`/artists/${id}`));a.full=true}catch(e){hideLoad();fail(e);return}hideLoad()}
  openEntity(wireArtist(a))}

/* =====================================================================
   Profil-Menü & Einstellungen
   ===================================================================== */
const pmenu=$('pmenu'),avatar=$('avatar');
function closePops(except){[pmenu,$('dpop'),$('more'),$('volpop')].forEach(p=>{if(p!==except)p.hidden=true});$('mdev').classList.remove('act')}
function placeUnder(pop,anchor,alignRight){const r=anchor.getBoundingClientRect(),ar=app.getBoundingClientRect();pop.hidden=false;
  const w=pop.offsetWidth,h=pop.offsetHeight;let x=alignRight?r.right-w:r.left,y=r.bottom+10;
  if(y+h>ar.height-12)y=r.top-h-10;x=Math.max(12,Math.min(ar.width-w-12,x));pop.style.left=(x-ar.left)+'px';pop.style.top=(y-ar.top)+'px'}
avatar.addEventListener('click',e=>{e.stopPropagation();if(!pmenu.hidden){pmenu.hidden=true;return}closePops(pmenu);placeUnder(pmenu,avatar,true)});
let MEIT=null;
pmenu.addEventListener('click',e=>{const b=e.target.closest('[data-m]');if(!b)return;pmenu.hidden=true;
  if(b.dataset.m==='profile'){if(MEIT)openEntity(MEIT)}else if(b.dataset.m==='settings')openSettings();else logout()});
const VERSION='2026-12-16 · 36';
$('pver').textContent='Clean Spotify · Version '+VERSION.split('·').pop().trim();
function openSettings(){const m=$('settings');m.hidden=false;$('ver').textContent='Version '+VERSION;m.querySelectorAll('.way').forEach(w=>w.classList.toggle('on',w.dataset.way===playWay))}
$('settings').addEventListener('click',async e=>{const m=$('settings');if(e.target===m||e.target.closest('[data-close]')){m.hidden=true;return}
  const w=e.target.closest('.way');if(!w||w.dataset.way===playWay)return;playWay=w.dataset.way;store.set('cs-way',playWay);m.querySelectorAll('.way').forEach(x=>x.classList.toggle('on',x===w));
  toast(playWay==='app'?'Spielt über die Spotify-App':'Spielt direkt im Browser');
  try{
    if(playWay==='web'){activateSdk();const id=await loadSdk();activateSdk();if(playing&&!playing.paused)await api('/me/player',{method:'PUT',body:{device_ids:[id],play:true}})}
    else if(playing&&!playing.paused){const d=await api('/me/player/devices');const ad=((d&&d.devices)||[]).find(x=>x.type==='Computer'&&!isMine(x)&&!/web player/i.test(x.name));
      if(ad)await api('/me/player',{method:'PUT',body:{device_ids:[ad.id],play:true}});else toast('Die Spotify-App ist nicht offen. Es läuft weiter im Browser.')}
    pollSoon(900)}catch(err){fail(err)}});
document.addEventListener('click',e=>{if(!e.target.closest('.pmenu,.dpop,.more,#avatar,#mdev,[data-a="more"],#pedit'))closePops()});
let toastT;function toast(t){const el=$('toast');el.textContent=t;el.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>el.classList.remove('show'),t.length>60?7000:2600)}

/* =====================================================================
   Playlists anlegen und bearbeiten
   ===================================================================== */
let newCover=null;
function createForm(it){newCover=null;
  const ph=it.id==='c2'?'Gemeinsame Playlist':`Meine Playlist #${ownPlaylists().length+1}`;
  return `<li class="cform"><label class="cimg" id="cimg" tabindex="0">Bild wählen<input type="file" id="cfile" accept="image/*" hidden></label>
    <div class="cfields"><input class="cname" id="cname" value="${esc(ph)}" maxlength="100" aria-label="Name"><div><button class="btn" id="cmake">Playlist erstellen</button></div>
    ${it.id==='c2'?'<p class="note">Danach teilst du den Link, und alle mit dem Link können Songs hinzufügen.</p>':''}</div></li>`}
function pickImage(input,cb){input.addEventListener('change',()=>{const f=input.files&&input.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{const img=new Image();img.onload=()=>{const c=document.createElement('canvas');c.width=c.height=500;const g=c.getContext('2d'),s=Math.min(img.width,img.height);g.drawImage(img,(img.width-s)/2,(img.height-s)/2,s,s,0,0,500,500);cb(c)};img.src=r.result};r.readAsDataURL(f)})}
async function uploadCover(p,canvas){let q=.85,data;do{data=canvas.toDataURL('image/jpeg',q).split(',')[1];q-=.12}while(data.length>250000&&q>.3);
  await api(`/playlists/${p.id}/images`,{method:'PUT',raw:{data,type:'image/jpeg'}})}
function applyCover(p,canvas){p.cover=p.coverL=canvas.toDataURL('image/jpeg',.86);p.colors=null;p.lum=null;measure(p,canvas)}
function bindCreate(it){const f=$('cfile');if(f)pickImage(f,c=>{newCover=c;const l=$('cimg');l.style.backgroundImage=`url(${c.toDataURL('image/jpeg',.86)})`;l.classList.add('has')});
  const n=$('cname');if(n){setTimeout(()=>{n.focus();n.select()},1100);n.addEventListener('keydown',e=>{if(e.key==='Enter')$('cmake').click();e.stopPropagation()})}
  const mk=$('cmake');if(mk)mk.addEventListener('click',async()=>{const name=(n.value||'').trim();if(!name){n.focus();return}mk.disabled=true;
    try{const r=await api('/me/playlists',{method:'POST',body:{name,public:false,collaborative:it.id==='c2'}});
      const p=fromPlaylist(r);p.own=true;p.collab=it.id==='c2';p.tracks=[];p.total=0;p.rank=-Date.now();
      if(newCover){applyCover(p,newCover);uploadCover(p,newCover).catch(e=>toast('Bild konnte nicht hochgeladen werden: '+friendly(e)))}
      LIB.playlists.unshift(p);toast(`„${name}“ liegt jetzt in deiner Bibliothek`);close()}
    catch(e){mk.disabled=false;fail(e)}})}
let delArm=false;
/* Bestätigungsfenster */
function confirmBox(title,text,okLabel,onOk){const w=document.createElement('div');w.className='modal';
  w.innerHTML=`<div class="mbox cbox" role="dialog" aria-label="${esc(title)}"><div class="mhead"><h3>${esc(title)}</h3></div><p class="ctext">${esc(text)}</p><div class="cacts"><button class="btn ghost" data-c="no">Abbrechen</button><button class="btn danger" data-c="ok">${esc(okLabel)}</button></div></div>`;
  app.appendChild(w);const done=()=>{w.remove();document.removeEventListener('keydown',kd,true)};
  const kd=e=>{if(e.key==='Escape'){e.stopImmediatePropagation();done()}else if(e.key==='Enter'){e.stopImmediatePropagation();e.preventDefault();done();onOk()}};
  document.addEventListener('keydown',kd,true);
  w.addEventListener('click',e=>{e.stopPropagation();const b=e.target.closest('[data-c]');if(e.target===w||(b&&b.dataset.c==='no')){done();return}if(b&&b.dataset.c==='ok'){done();onOk()}});
  setTimeout(()=>{const n=w.querySelector('[data-c="no"]');if(n)n.focus()},30)}
async function deletePlaylist(p){const t=p.title;let ok=false,last=null;
  /* beide Wege probieren: neue Bibliotheks-Schnittstelle und klassisches Entfolgen */
  try{await api('/me/library',{method:'DELETE',query:{uris:p.uri}});ok=true}catch(e){last=e}
  try{await api(`/playlists/${p.id}/followers`,{method:'DELETE'});ok=true}catch(e){if(!ok)last=e}
  if(!ok){toast('Löschen ging nicht: '+friendly(last)+(last&&last.status?` (${last.status})`:''));console.warn(last);return}
  const k=LIB.playlists.indexOf(p);if(k>=0)LIB.playlists.splice(k,1);ITEMS.delete(p.uri);
  const after=()=>{if(tab==='library'&&state==='browse')setList(listFor(),false)};
  if(state==='open'&&list[openIdx]===p)close(after);else after();
  toast(`„${t}“ gelöscht`)}
function openEdit(anchor,p){const m=$('more');closePops(m);delArm=false;
  const render=()=>{m.innerHTML=(p.fixed?'':`<button data-e="rename">Umbenennen</button>`)+(p.fixed?'':`<label class="mi"><button data-e="img" type="button">Bild ändern</button><input type="file" id="efile" accept="image/*" hidden></label>`)+(p.fixed?'':`<button data-e="share">Link kopieren</button>`)+(p.fixed?'':`<hr><button data-e="del" class="danger">Playlist löschen</button>`);
    const ef=$('efile');if(ef)pickImage(ef,async c=>{const old=[p.cover,p.coverL,p.colors,p.lum];applyCover(p,c);refreshCover(p);setBg(p);try{await uploadCover(p,c);toast('Bild geändert')}catch(e){[p.cover,p.coverL,p.colors,p.lum]=old;refreshCover(p);fail(e)}})};
  if(p.fixed){toast('Lieblingssongs lassen sich nicht umbenennen oder löschen.');return}
  render();
  m.onclick=async e=>{e.stopPropagation();const b=e.target.closest('[data-e]');if(!b)return;const a=b.dataset.e;
    if(a==='img'){$('efile').click();m.hidden=true;return}
    if(a==='del'){m.hidden=true;confirmBox(`„${p.title}“ löschen?`,'Die Playlist verschwindet aus deiner Bibliothek und von Spotify. Das lässt sich hier nicht rückgängig machen.','Löschen',()=>deletePlaylist(p));return}
    m.hidden=true;
    if(a==='share'){const url='https://open.spotify.com/playlist/'+p.id;try{await navigator.clipboard.writeText(url);toast('Link kopiert')}catch(err){toast(url)}return}
    if(a==='rename'){const h=$('tltitle');h.contentEditable='true';h.focus();document.getSelection().selectAllChildren(h);
      const done=async save=>{h.contentEditable='false';h.onblur=null;const v=h.textContent.trim();
        if(save&&v&&v!==p.title){const old=p.title;p.title=v;try{await api(`/playlists/${p.id}`,{method:'PUT',body:{name:v}});if(p.style!=null&&!/^https?:/.test(p.cover||'')&&!p.customCover)paint(p);refreshCover(p);toast('Umbenannt')}catch(err){p.title=old;h.textContent=old;fail(err)}}
        else h.textContent=p.title};
      h.onkeydown=ev=>{ev.stopPropagation();if(ev.key==='Enter'){ev.preventDefault();h.blur()}if(ev.key==='Escape'){h.onblur=null;done(false)}};h.onblur=()=>done(true)}};
  placeUnder(m,anchor,false)}

/* =====================================================================
   Anmeldung, Laden, Offline
   ===================================================================== */
const login=$('login');
function showLogin(msg){
  const saved=store.get('cs-covers',[]);let covers=saved.slice(0,24);
  if(covers.length<8){covers=[];for(let k=0;k<16;k++){const d={id:'login'+k,title:'',artist:'',colors:PAL[k%PAL.length],style:k%5};paint(d);covers.push(d.cover)}}
  $('lbg').innerHTML=[...covers,...covers].map(c=>`<i style="background-image:url('${c}')"></i>`).join('');$('llabel').style.backgroundImage=`url('${covers[0]}')`;
  login.hidden=false;login.classList.remove('out');const b=$('lbtn');b.classList.remove('wait');b.querySelector('span').textContent='Mit Spotify anmelden';
  const st=$('lstatus');if(msg){st.textContent=msg;st.classList.add('lerr')}else{st.textContent='Du brauchst Spotify Premium. Die Anmeldung läuft direkt über Spotify.';st.classList.remove('lerr')}}
$('lbtn').addEventListener('click',()=>{const b=$('lbtn');b.classList.add('wait');b.querySelector('span').innerHTML='<i class="ld"></i>';b.querySelector('span').append(' Weiter zu Spotify …');startLogin().catch(e=>showLogin(e.message))});
function hideLogin(){if(login.hidden)return;login.classList.add('out');setTimeout(()=>{login.hidden=true},650)}
addEventListener('offline',()=>{$('offline').hidden=false});addEventListener('online',()=>{$('offline').hidden=true;toast('Wieder online');pollSoon(200)});

/* =====================================================================
   Hörprotokoll, eigener Rückblick, „Lange nicht gehört“, echter Zufall
   ===================================================================== */
let PLOG=store.get('cs-log',[]);        /* [uri, Startzeit ms, gehörte Sekunden] */
let PTRK=store.get('cs-logt',{});       /* uri → [Titel, Künstler, Cover, Länge s, Album-URI, Albumname] */
if(!Array.isArray(PLOG))PLOG=[];
let curPlay=null,logDirty=false;const TOPURIS=new Set();
function remember(t){if(!t||!t.uri)return;PTRK[t.uri]=[t.t,t.a||'',/^https?:/.test(t.cover||'')?t.cover:'',Math.round(t.s||t.dur||0),t.albumUri||'',t.albumName||'']}
function logPush(uri,ts,sec){const d=(PTRK[uri]?PTRK[uri][3]:0)*1000;
  for(let k=PLOG.length-1;k>=0&&k>PLOG.length-300;k--){const e=PLOG[k];if(e[0]===uri&&Math.abs(e[1]-ts)<Math.max(90000,d*.8))return false}
  PLOG.push([uri,Math.round(ts),Math.round(sec)]);return true}
function saveLog(){if(!logDirty)return;logDirty=false;PLOG.sort((a,b)=>a[1]-b[1]);if(PLOG.length>40000)PLOG=PLOG.slice(-40000);
  const used=new Set(PLOG.map(e=>e[0]));for(const u in PTRK)if(!used.has(u))delete PTRK[u];store.set('cs-log',PLOG);store.set('cs-logt',PTRK)}
setInterval(saveLog,15000);addEventListener('pagehide',saveLog);addEventListener('beforeunload',saveLog);
/* ein Song zählt als gehört ab 30 s (oder der Hälfte bei sehr kurzen Songs) */
function finishPlay(){if(!curPlay)return;const c=curPlay;curPlay=null;if(c.sec>=30||(c.sec>=10&&c.sec>=(c.t.dur||0)*.5)){remember({...c.t,s:c.t.dur});if(logPush(c.uri,c.ts,c.sec))logDirty=true}}
function logTick(dt){if(!playing||playing.paused||playing.episode||!playing.uri)return;
  if(!curPlay||curPlay.uri!==playing.uri||playing.el<curPlay.lastEl-5){finishPlay();curPlay={uri:playing.uri,ts:Date.now()-playing.el*1000,sec:0,lastEl:playing.el,t:{...playing}}}
  curPlay.sec+=dt/1000;curPlay.lastEl=playing.el}
const RANGE={month:'Dieser Monat',year:'Dieses Jahr',all:'Gesamt'};
function rangeFrom(r){const n=new Date();return r==='month'?new Date(n.getFullYear(),n.getMonth(),1).getTime():r==='year'?new Date(n.getFullYear(),0,1).getTime():0}
function statsData(r){const from=rangeFrom(r),cnt=new Map(),art=new Map();let sec=0,n=0;
  PLOG.forEach(([u,ts,sc])=>{if(ts<from)return;n++;sec+=sc;cnt.set(u,(cnt.get(u)||0)+1);const m=PTRK[u];if(m)String(m[1]).split(', ').filter(Boolean).forEach(a=>art.set(a,(art.get(a)||0)+1))});
  return{n,sec,songs:[...cnt].sort((a,b)=>b[1]-a[1]),artists:[...art].sort((a,b)=>b[1]-a[1]).slice(0,3).map(x=>x[0])}}
function statsTracks(r){return statsData(r).songs.slice(0,50).map(([u,c])=>{const m=PTRK[u]||['?','', '',0,'',''];return{t:m[0],a:m[1],s:m[3],uri:u,id:u.split(':')[2],cover:m[2],coverL:m[2],albumUri:m[4],albumName:m[5],count:c}})}
function statsMeta(r){const d=statsData(r);if(!d.n)return RANGE[r];const h=Math.floor(d.sec/3600),mi=Math.round(d.sec%3600/60);
  const since=PLOG.length&&r==='all'?' · seit '+new Date(PLOG[0][1]).toLocaleDateString('de-DE',{day:'numeric',month:'long'}):'';
  return `${RANGE[r]} · ${d.n} Mal gehört · ${h?h+' Std. ':''}${mi} Min${d.artists.length?' · am meisten: '+esc(d.artists.join(', ')):''}${since}`}
const STATS={id:'stats',uri:'cs:stats',type:'stats',title:'Dein Rückblick',artist:'Deine Hör-Statistik',kind:'Statistik',style:'sec',icon:'chart',pre:'Nur für dich',colors:['#15122e','#3b2a8f','#7ee0ff'],range:'month',tracks:null};
const FORGOT={id:'forgot',uri:'cs:forgot',type:'forgot',title:'Lange nicht gehört',artist:'Lieblingssongs, die du vergessen hast',kind:'Playlist',style:'sec',icon:'loop',pre:'Wiederentdecken',colors:['#2a1020','#a33a5f','#ffd0a0'],tracks:null};
/* vergessene Lieblingssongs: lange gespeichert, zuletzt nicht gehört, nicht in deinen Top-Songs; jeden Tag eine neue Auswahl */
async function forgottenTracks(){await ensureTracks(LIKED_PL);const all=LIKED_PL.tracks||[];const now=Date.now();
  const heard=since=>{const st=new Set(TOPURIS);PLOG.forEach(e=>{if(e[1]>=since)st.add(e[0])});return st};
  let pick=[];for(const days of [90,45,20]){const h=heard(now-days*864e5);pick=all.filter(t=>t.uri&&!t.local&&(t.added||now)<now-days*864e5&&!h.has(t.uri));if(pick.length>=15)break}
  const r=rng(Math.floor(now/864e5));for(let k=pick.length-1;k>0;k--){const j=Math.floor(r()*(k+1));[pick[k],pick[j]]=[pick[j],pick[k]]}
  return pick.slice(0,50).map(t=>({...t}))}
/* Echter Zufall: gleichmäßig gemischt, kürzlich Gehörtes nach hinten, möglichst nie zweimal derselbe Künstler hintereinander */
let MIX=null;/* {it, src, set, shuffled} */
const mainArtist=t=>String(t.a||'').split(',')[0].trim().toLowerCase();
function smartShuffle(tracks,startUri){const recent=new Set(PLOG.filter(e=>e[1]>Date.now()-8*3600e3).map(e=>e[0]));
  const rest=tracks.filter(t=>t&&t.uri&&!t.local&&!t.episode).map(t=>({t,k:Math.random()+(recent.has(t.uri)?1:0)})).sort((a,b)=>a.k-b.k).map(x=>x.t);
  const out=[];if(startUri){const k=rest.findIndex(t=>t.uri===startUri);if(k>=0)out.push(rest.splice(k,1)[0])}
  while(rest.length){const last=out.length?mainArtist(out[out.length-1]):null;let k=rest.findIndex(t=>mainArtist(t)!==last);if(k<0||k>10)k=0;out.push(rest.splice(k,1)[0])}
  return out}
function mixSource(){if(!playing)return null;const c=playing.ctx||'';
  if(/:collection$/.test(c))return LIKED_PL;if(c&&ITEMS.has(c)){const it=ITEMS.get(c);return it.type==='album'||it.type==='playlist'?it:null}
  if(!c&&MIX&&MIX.it)return MIX.it;return null}
async function playMix(it,startUri,posMs){
  try{await ensureTracks(it)}catch(e){return false}
  if(!it.tracks||!it.tracks.length||it.blocked)return false;
  const mix=smartShuffle(it.tracks,startUri).slice(0,400);if(!mix.length)return false;
  MIX={it,src:it.uri,set:new Set(mix.map(t=>t.uri)),shuffled:true};
  const f=mix[0];playing={...f,dur:f.s,el:(posMs||0)/1000,paused:false,ctx:null,coverL:f.coverL||it.coverL||f.cover};onTrack();
  shufOn=true;syncShuf();hold(3000);
  try{await api('/me/player/shuffle',{method:'PUT',query:{state:false}}).catch(()=>{});
    await playReq({uris:mix.map(t=>t.uri),position_ms:posMs||0});
    api('/me/player/shuffle',{method:'PUT',query:{state:false}}).catch(()=>{})}
  catch(e){holdUntil=0;fail(e)}
  pollSoon(900);return true}

function SEC(id,title,p,icon,items,extra){const s=Object.assign({id:'sec-'+id,uri:'sec:'+id,type:'sec',title,kind:'Bereich',colors:PAL[p%PAL.length],style:'sec',icon,tracks:[]},extra||{});
  if(typeof items==='function'){s.items=null;s.load=items}else{s.items=items;if(!s.artist)s.artist=`${items.length} ${s.unit||'Einträge'}`}
  paint(s);return s}
function uniq(a){const s=new Set();return a.filter(x=>x&&!s.has(x.uri)&&s.add(x.uri))}
async function buildHome(){
  [STATS,FORGOT].forEach(paint);
  const [rp,ta,tt]=await Promise.all([
    api('/me/player/recently-played',{query:{limit:50}}).catch(()=>null),
    api('/me/top/artists',{query:{limit:10,time_range:'short_term'}}).catch(()=>null),
    api('/me/top/tracks',{query:{limit:50,time_range:'short_term'}}).catch(()=>null)]);
  /* Zuletzt gehört: der Kontext (Album/Playlist) wenn bekannt, sonst das Album des Songs */
  RECENT=[];
  ((rp&&rp.items)||[]).forEach(x=>{const c=x.context;let it=null;
    if(c&&c.uri&&ITEMS.has(c.uri))it=ITEMS.get(c.uri);
    else if(c&&c.type==='collection')it=LIKED_PL;
    if(!it&&x.track&&x.track.album)it=fromAlbum(x.track.album);
    if(it&&!RECENT.includes(it))RECENT.push(it)});
  RECENT.forEach((it,i)=>recentRank.set(it.uri,i));
  /* Hörprotokoll mit den letzten 50 Songs aus Spotify ergänzen (auch was lief, während Clean Spotify zu war) */
  ((rp&&rp.items)||[]).forEach(x=>{const t=x.track&&trackOf(x.track);if(!t||!t.uri)return;const end=Date.parse(x.played_at)||0;if(!end)return;remember(t);if(logPush(t.uri,end-t.s*1000,t.s))logDirty=true});saveLog();
  ((tt&&tt.items)||[]).forEach(t=>t&&TOPURIS.add(t.uri));
  api('/me/top/tracks',{query:{limit:50,time_range:'medium_term'}}).then(j=>((j&&j.items)||[]).forEach(t=>t&&TOPURIS.add(t.uri))).catch(()=>{});
  const topAlbums=uniq(((tt&&tt.items)||[]).map(t=>t&&t.album&&t.album.album_type!=='single'?fromAlbum(t.album):null)).slice(0,20);
  const fresh=LIB.albums.slice().sort((a,b)=>(b.added||0)-(a.added||0)).slice(0,20);
  const tops=((ta&&ta.items)||[]).filter(Boolean).slice(0,4).map(fromArtist);
  const more=tops.map((a,k)=>{wireArtist(a);const s=SEC('more'+k,a.title,hash(a.id),'disc',a.load,{pre:'Mehr von',artist:'Alben und Singles'});
    if(a.cover&&/^https?:/.test(a.cover))loadImg(a.cover).then(img=>{s.fromImg=img;paint(s);refreshCover(s)}).catch(()=>{});return s});
  const S={
    recent:RECENT.length?SEC('recent','Zuletzt gehört',3,'clock',RECENT.slice(0,25),{unit:'Einträge'}):null,
    top:topAlbums.length>2?SEC('top','Deine Alben gerade',12,'heart',topAlbums,{unit:'Alben'}):null,
    mine:ownPlaylists().length?SEC('mine','Deine Playlists',2,'eq',[LIKED_PL,...ownPlaylists()],{unit:'Playlists'}):null,
    fresh:fresh.length>2?SEC('fresh','Neu gespeichert',6,'spark',fresh,{unit:'Alben'}):null,
    artists:tops.length?SEC('artists','Deine Top-Künstler',9,'mic',((ta&&ta.items)||[]).filter(Boolean).map(a=>wireArtist(fromArtist(a))),{unit:'Künstler'}):null,
    pods:LIB.shows.length?SEC('pods','Deine Podcasts',9,'waves',LIB.shows,{unit:'Podcasts'}):null,
    books:LIB.books.length?SEC('books','Deine Hörbücher',1,'book',LIB.books,{unit:'Hörbücher'}):null};
  SECTIONS_MUSIC=[S.recent,FORGOT,S.top,more[0],S.mine,more[1],S.fresh,more[2],S.artists,more[3]].filter(Boolean);
  SECTIONS_ALL=[S.recent,FORGOT,S.top,more[0],S.pods,S.mine,more[1],S.books,S.fresh,more[2],S.artists,more[3]].filter(Boolean);
}
async function loadLibrary(){
  const first=(path,query,pickF)=>api(path,{query}).then(j=>pickF?pickF(j):j).catch(()=>null);
  const [pl,al,ar,sh,bk,lt]=await Promise.all([
    first('/me/playlists',{limit:50}),first('/me/albums',{limit:50}),first('/me/following',{type:'artist',limit:50},j=>j.artists),
    first('/me/shows',{limit:50}),first('/me/audiobooks',{limit:50}),first('/me/tracks',{limit:1})]);
  let ri=0;
  const addPl=items=>items.filter(Boolean).forEach(p=>{const it=fromPlaylist(p);if(it.rank==null)it.rank=100+ri++;if(!LIB.playlists.includes(it))LIB.playlists.push(it)});
  let ai=0;const addAl=items=>items.filter(x=>x&&x.album).forEach(x=>{const it=fromAlbum(x.album);it.added=Date.parse(x.added_at)||0;if(it.rank==null)it.rank=100+ai++;if(!LIB.albums.includes(it))LIB.albums.push(it)});
  let ti=0;const addAr=items=>items.filter(Boolean).forEach(a=>{const it=wireArtist(fromArtist(a));if(it.rank==null)it.rank=100+ti++;if(!LIB.artists.includes(it))LIB.artists.push(it)});
  let si=0;const addSh=items=>items.filter(x=>x&&(x.show||x.id)).forEach(x=>{const it=fromShow(x.show||x);if(it.rank==null)it.rank=100+si++;if(!LIB.shows.includes(it))LIB.shows.push(it)});
  let bi=0;const addBk=items=>items.filter(x=>x&&(x.audiobook||x.id)).forEach(x=>{const it=fromBook(x.audiobook||x);if(it.rank==null)it.rank=100+bi++;if(!LIB.books.includes(it))LIB.books.push(it)});
  pl&&addPl(pl.items||[]);al&&addAl(al.items||[]);ar&&addAr(ar.items||[]);sh&&addSh(sh.items||[]);bk&&addBk(bk.items||[]);
  likedTotal=lt?lt.total:0;LIKED_PL.total=likedTotal;
  /* Rest im Hintergrund nachladen */
  const rest=async(j,pickF,add,max)=>{let n=(j&&j.items||[]).length;while(j&&j.next&&n<max){try{j=pickF(await api(j.next))}catch(e){break}add(j.items||[]);n+=(j.items||[]).length}};
  return {rest:Promise.all([rest(pl,x=>x,addPl,3000),rest(al,x=>x,addAl,3000),rest(ar,x=>x.artists,addAr,2000),rest(sh,x=>x,addSh,500),rest(bk,x=>x,addBk,500)])};
}
function setMe(me){ME=me;MYID=me.id;const name=me.display_name||me.id;const img=pickImg(me.images,300);
  const av=$('avatxt');if(img){av.textContent='';av.style.background=`url("${img}") center/cover`}else av.textContent=initials(name);
  const aa=$('acctav');if(img){aa.textContent='';aa.style.background=`url("${img}") center/cover`}else aa.textContent=initials(name);
  $('acctname').textContent=name;$('acctsub').textContent=(me.product==='premium'?'Premium · ':me.product?'Kein Premium · ':'')+'Mit Spotify verbunden';
  MEIT={id:'me',uri:'me:'+me.id,type:'me',title:name,artist:'Deine Playlists',stats:me.product==='premium'?'Spotify Premium':'',kind:'Profil',round:true,style:'me',colors:PAL[hash(me.id)%PAL.length],cover:img,coverL:pickImg(me.images,640),items:null,tracks:[]};
  if(!img)paint(MEIT)}
async function start(){
  showLoad('Lade deine Bibliothek …');
  try{setMe(await api('/me'))}
  catch(e){hideLoad();if(e.status===403)showLogin('Dein Spotify-Konto ist für diese App noch nicht freigeschaltet. Trag es im Spotify-Dashboard unter „User Management“ ein.');else if(e.status===401||/token|anmeld/i.test(e.message))logout();else showLogin('Spotify antwortet gerade nicht: '+friendly(e));return}
  hideLogin();
  if(ME.product&&ME.product!=='premium')toast('Ohne Spotify Premium lässt Spotify keine Wiedergabe über eigene Apps zu.');
  const lib=await loadLibrary();
  await buildHome().catch(e=>console.warn(e));
  loadHist();renderSub();hideLoad();
  setList(listFor(),true);
  store.set('cs-covers',[...RECENT,...LIB.albums,...LIB.playlists].map(x=>x.cover).filter(c=>/^https?:/.test(c||'')).slice(0,24));
  if(playWay==='web')loadSdk().catch(e=>toast(e.message));
  poll();
  lib.rest.then(()=>{if(tab==='library')refreshList();if(tab==='home'||tab==='library')renderSub();
    const mine=SECTIONS_ALL.find(s=>s.id==='sec-mine');if(mine)mine.items=[LIKED_PL,...ownPlaylists()]}).catch(()=>{});
}
function logout(){tok=null;store.del('cs-token');clearTimeout(pollT);if(sdk){try{sdk.disconnect()}catch(e){}sdk=null;sdkId=null;sdkReady=null}showLogin()}

/* =====================================================================
   Start
   ===================================================================== */
async function boot(){
  [...CREATE,LIKED_PL].forEach(paint);geo();renderSub();requestAnimationFrame(frame);
  if(navigator.onLine===false)$('offline').hidden=false;
  try{await finishLogin()}catch(e){showLogin(e.message);return}
  if(!tok){showLogin();return}
  start();
}
let booted=false;const b1=()=>{if(!booted){booted=true;boot()}};
(document.fonts&&document.fonts.ready?document.fonts.ready:Promise.resolve()).then(b1);setTimeout(b1,1500);
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});

/* =====================================================================
   Desktop-App: drehende Schallplatte als Taskleisten-Symbol
   (das Cover des laufenden Songs ist das Etikett; dreht nur, wenn Musik läuft)
   ===================================================================== */
(function(){const T=window.__TAURI_INTERNALS__;
  /* vorübergehend: Diagnose, ob die Verbindung zur Desktop-App steht */
  if(window.__CS_DESKTOP&&T)setTimeout(async()=>{const to=()=>new Promise(res=>setTimeout(()=>res('keine Antwort'),4000));
    let r='Song: '+(playing?'ja':'nein')+' · Bilder: '+(frames?frames.length:(building?'in Arbeit':'keine'));
    const c=document.createElement('canvas');c.width=c.height=32;const g=c.getContext('2d');g.fillStyle='#e33';g.fillRect(0,0,32,32);
    const bytes=Array.from(new Uint8Array(await (await new Promise(x=>c.toBlob(x,'image/png'))).arrayBuffer()));
    r+=' · Test-Symbol: '+await Promise.race([setIcon(bytes).then(()=>'ok',e=>'Fehler: '+String(e&&e.message||e).slice(0,120)),to()]);
    toast(r)},8000);
  if(!T)return;let errShown=false;
  const N=18,S=64;let key='',frames=null,building=null,k=0,lastSent=-1,failed=0;
  function setIcon(bytes){return T.invoke('plugin:window|set_icon',{label:'main',value:bytes})}
  async function build(cover){
    let img=null;if(cover){try{img=await loadImg(cover)}catch(e){img=null}}
    const c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d'),m=S/2,R=S/2-1,out=[];
    for(let i=0;i<N;i++){g.clearRect(0,0,S,S);
      g.save();g.translate(m,m);g.rotate(i/N*Math.PI*2);
      g.beginPath();g.arc(0,0,R,0,7);g.fillStyle='#141318';g.fill();
      g.strokeStyle='rgba(255,255,255,.07)';g.lineWidth=1;for(let r=R*.5;r<R-2;r+=3){g.beginPath();g.arc(0,0,r,0,7);g.stroke()}
      const L=R*.46;g.save();g.beginPath();g.arc(0,0,L,0,7);g.clip();
      if(img)g.drawImage(img,-L,-L,L*2,L*2);else{g.fillStyle='#c9b8d8';g.fillRect(-L,-L,L*2,L*2);g.fillStyle='#8f7aa6';g.fillRect(-L,-L,L*2,L*.7)}
      g.restore();
      g.beginPath();g.arc(0,0,S*.045,0,7);g.fillStyle='#0c0b11';g.fill();
      g.restore();
      /* Glanz steht still, die Platte dreht darunter: so sieht man die Drehung auch klein */
      const sh=g.createLinearGradient(0,0,S,S);sh.addColorStop(0,'rgba(255,255,255,0)');sh.addColorStop(.45,'rgba(255,255,255,.10)');sh.addColorStop(.55,'rgba(255,255,255,0)');
      g.save();g.beginPath();g.arc(m,m,R,0,7);g.clip();g.fillStyle=sh;g.fillRect(0,0,S,S);g.restore();
      const b=await new Promise(r=>c.toBlob(r,'image/png'));out.push(Array.from(new Uint8Array(await b.arrayBuffer())))}
    return out}
  async function tick(){
    const p=playing,cover=p&&(p.cover||p.coverL)||'';
    if(cover!==key&&!building){const want=cover;building=build(want).then(f=>{frames=f;key=want;lastSent=-1}).catch(e=>{if(!errShown){errShown=true;toast('Taskleisten-Symbol: '+String(e&&e.message||e).slice(0,140))}}).finally(()=>{building=null})}
    if(!frames)return;
    const spin=p&&!p.paused;if(spin)k=(k+1)%N;
    if(k===lastSent)return;lastSent=k;
    try{await setIcon(frames[k]);failed=0}catch(e){if(++failed===3){console.warn('[Desktop] Symbol setzen klappt nicht',e);toast('Taskleisten-Symbol: '+String(e&&e.message||e).slice(0,160))}}}
  setInterval(()=>{if(failed<3)tick().catch(e=>{if(!errShown){errShown=true;toast('Taskleisten-Symbol: '+String(e&&e.message||e).slice(0,140))}})},110)})();
})();
