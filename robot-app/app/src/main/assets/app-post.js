/* 전화 걸기와 문자·카톡 읽기. 연락처와 알림 내용은 AI로 보내지 않는다. */
const has=()=>JSON.parse(Native.state());
micOk=async()=>{if(has().mic||await askPerm('mic')){tr('마이크 허용됨');return true}
  tr('마이크 막힘');$('micWhy').textContent='앱에 마이크가 허용되지 않았어요.';$('micBox').hidden=false;return false};
$('micApp').onclick=()=>Native.appSettings();

/* ---------- 전화 ---------- */
const digits=s=>s.replace(/\D/g,'');
const key=s=>s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'').replace(/(?<=.{2})(님|씨)$/,'');
/* 전화 걸라는 말이면 {who} 또는 {num}, 아니면 null */
function parseCall(q){
  const m=q.trim().replace(/[.!?~]+$/,'').match(/^(.*?)\s*(?:한테|에게|께|으로|로|에)?\s*전화\s*(?:좀|를|한\s?통)?\s*(?:걸어|걸|해|연결|부탁)\s*(?:해)?\s*(?:줘|줄래|주세요|줘요|달라|달라고|봐|요|라|해줘|드려)?\s*$/);
  if(!m)return null;
  const who=m[1].replace(/^(지금|빨리|얼른|우리|내|나의|저희)\s+/,'').replace(/\s*(한테|에게|께)$/,'').trim(),d=digits(who);
  return d.length>=3&&/^[\d\s-]+(번|번호)?$/.test(who)?{num:d}:{who}}
function dist(a,b){a=a.normalize('NFD');b=b.normalize('NFD');let p=[...Array(b.length+1).keys()];
  for(let i=1;i<=a.length;i++){const c=[i];for(let j=1;j<=b.length;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]!==b[j-1]));p=c}return p[b.length]/Math.max(a.length,b.length)}
/* 같은 연락처이거나 이름과 번호가 같으면 한 사람으로 합침 */
function people(rows){const out=[];
  for(const r of rows){const num=digits(r.num).replace(/^82(?=1)/,'0');if(!num)continue;
    let p=out.find(p=>p.ids.has(r.id)||key(p.name)===key(r.name)&&p.nums.some(n=>n.d===num));
    if(!p)out.push(p={name:r.name,ids:new Set(),nums:[]});p.ids.add(r.id);
    const old=p.nums.find(n=>n.d===num);if(old)old.main=old.main||r.main;else p.nums.push({d:num,num:r.num,label:r.label,mobile:r.mobile,main:r.main})}
  return out}
/* sure: 이름이 똑같은 사람들, 아니면 비슷한 사람들 */
function findPeople(who,rows){const k=key(who),all=people(rows).map(p=>({p,k:key(p.name)})).filter(x=>x.k);
  const exact=all.filter(x=>x.k===k);if(exact.length)return {sure:true,list:exact.map(x=>x.p)};
  let l=k.length<2?[]:all.filter(x=>x.k.includes(k)||x.k.length>1&&k.includes(x.k));
  if(!l.length&&k.length>1)l=all.map(x=>({...x,s:dist(x.k,k)})).filter(x=>x.s<=.3).sort((a,b)=>a.s-b.s);
  return {sure:false,list:l.map(x=>x.p)}}
/* 한 사람의 번호 중 걸 번호. 정할 수 없으면 모두 돌려줌 */
function bestNums(p){const m=p.nums.filter(n=>n.main),c=p.nums.filter(n=>n.mobile);return m.length===1?m:c.length===1?c:p.nums}

let picked;
async function choose(rows,ask,my){
  picked=undefined;$('pickMsg').textContent=ask[0];
  $('pickList').replaceChildren(...rows.map((r,i)=>{const b=document.createElement('button'),n=document.createElement('b'),s=document.createElement('span');b.type='button';
    n.textContent=(rows.length>1?(i+1)+'. ':'')+r.name;s.textContent=[r.label,r.num].filter(Boolean).join(' · ');b.append(n,s);b.onclick=()=>pick(i);return b}));
  $('pick').hidden=false;
  const pick=i=>{picked=i;speechSynthesis.cancel();rec?.abort()};$('pickX').onclick=()=>pick(-1);
  try{
    setState('speak');for(const a of ask){if(picked!==undefined||my!==token)break;await say([a],my)}
    const end=Date.now()+20000;
    while(picked===undefined&&my===token&&Date.now()<end){
      setState('listen');await pause(350);if(picked!==undefined||my!==token)break;
      const r=await listen({ms:8000,onText:t=>$('pickHeard').textContent=t});
      if(picked===undefined&&r.text){const i=readPick(r.text,rows);if(i!==null)picked=i;else $('pickHeard').textContent=`"${r.text}"? 번호로 말해 주세요`}}
    return my!==token?-2:picked===undefined?-3:picked
  }finally{$('pick').hidden=true;$('pickHeard').textContent=''}}
function readPick(t,rows){const n=norm(t);
  if(/취소|아니|그만|됐어|없어|안할|하지마/.test(n))return -1;
  const W=[/첫|일번|1번|^일$|^1$|하나/,/두번|둘|이번|2번|^이$|^2$/,/세번|셋|삼번|3번|^삼$|^3$/,/네번|넷|사번|4번|^사$|^4$/,/다섯|오번|5번|^오$|^5$/];
  const i=W.findIndex(w=>w.test(n));if(i>=0)return i<rows.length?i:null;
  const d=digits(t);if(d.length>=3){const h=rows.flatMap((r,i)=>digits(r.num).endsWith(d)?[i]:[]);if(h.length===1)return h[0]}
  const h=rows.flatMap((r,i)=>[r.name,r.label].some(x=>x&&key(x).length>1&&n.includes(key(x)))?[i]:[]);if(h.length===1)return h[0];
  if(rows.length===1&&/^(네|예|응|어|맞|그래|걸어|좋|오케이|ok)/.test(n))return 0;
  return null}

const tellApp=async(t,my)=>{setState('speak');await say([t],my);return my===token};
async function callFlow(c,my){
  if(!Native.canCall())return void await tellApp('이 기기로는 전화를 걸 수 없어요. 휴대폰에서 말해 주세요.',my);
  if(!c.who&&!c.num){if(!await tellApp('누구에게 걸까요?',my))return;setState('listen','누구에게 걸까요?');
    const r=await hear(12000,my,t=>$('status').textContent=t);if(my!==token)return;
    if(!r.text||/취소|그만|아니/.test(r.text))return void await tellApp('전화를 취소할게요.',my);
    c=parseCall(r.text+' 전화해줘')||{who:r.text};if(!c.who&&!c.num)return}
  let go;
  if(c.num){
    if(/^(112|119|113|111|118|182|1388)$/.test(c.num)){await tellApp(`${[...c.num].join(' ')} 전화 화면을 열게요. 통화 버튼을 직접 눌러 주세요.`,my);if(my===token)Native.call(c.num);return}
    if(!has().phone&&!await askPerm('phone'))return void await tellApp('전화 권한이 없어요. 설정에서 허용해 주세요.',my);
    const i=await choose([{name:c.num,num:c.num}],[`${[...c.num].join(' ')} 번으로 걸까요?`],my);if(i===-2)return;if(i<0)return void await tellApp('전화를 취소할게요.',my);
    go={name:'이 번호',num:c.num}}
  else{
    if(!has().phone&&!await askPerm('phone'))return void await tellApp('연락처와 전화 권한이 없어요. 설정에서 허용해 주세요.',my);
    if(my!==token)return;
    const {sure,list}=findPeople(c.who,JSON.parse(Native.contacts()));
    if(!list.length)return void await tellApp(`연락처에서 ${c.who} 이름을 찾지 못했어요.`,my);
    const nums=p=>bestNums(p).map(n=>({name:p.name,num:n.num,label:n.label}));
    let rows=list.flatMap(nums);
    if(sure&&rows.length===1)go=rows[0]; /* 한 사람뿐이면 묻지 않고 바로 */
    else{const more=rows.length>5;rows=rows.slice(0,5);const tail=r=>digits(r.num).slice(-4).split('').join(' ');
      const ask=rows.length===1?[`${rows[0].name}, 맞나요?`]:[more?`비슷한 이름이 많아서 다섯 개만 보여드려요.`:`${rows.length}개를 찾았어요.`,...rows.slice(0,3).map((r,i)=>`${['첫','두','세'][i]} 번째, ${r.name}, 끝자리 ${tail(r)}.`),'몇 번째로 걸까요?'];
      const i=await choose(rows,ask,my);if(i===-2)return;if(i<0)return void await tellApp(i===-3?'고르지 않아서 취소할게요.':'전화를 취소할게요.',my);
      go=rows[i]}}
  $('status').textContent='누르면 취소돼요';
  setState('speak',`${go.name} 전화 거는 중 · 누르면 취소`);await say([`${go.name}에게 전화할게요.`],my);
  if(my!==token)return;await pause(700);if(my!==token)return;
  const r=Native.call(go.num);tr('전화: '+r);
  if(r==='err')await tellApp('전화를 걸지 못했어요.',my);else await pause(3000)}

/* ---------- 문자·카톡 알림 ---------- */
let inbox=[],reading=false;
const noteText=n=>n.secret?`${n.app}가 왔어요. 인증번호나 금융 내용이라 읽지 않을게요.`
  :(cfg.note==='who'||!n.text)?`${n.who||'누군가'}님이 보낸 ${n.app}이 있어요.`
  :`${n.app}, ${n.who||'보낸 사람 없음'}. ${n.text.replace(/https?:\/\/\S+/g,'링크').replace(/\s+/g,' ').slice(0,150)}${n.text.length>150?' 뒤는 생략할게요.':''}`;
/* 조용한 시간 (기본 밤 10시 ~ 아침 7시). 이때 온 알림은 모아 두지도 않음 */
const night=(h=new Date().getHours())=>{const a=cfg.nFrom??22,b=cfg.nTo??7;return a===b?false:a<b?h>=a&&h<b:h>=a||h<b};
window.__note=n=>{if((cfg.note||'full')==='off'||night())return;inbox.push(n);if(inbox.length>10)inbox.shift()};
const coverOpen=()=>[...document.querySelectorAll('.cover')].some(c=>!c.hidden);
/* 대화 중에는 기다렸다가, 쉬고 있을 때만 읽고 원래 화면으로 돌아감 */
setInterval(async()=>{
  if(inbox.length&&night())inbox=[];
  if(inbox.length&&Native.musicOn()&&!reading)return; /* 음악 중에는 기다렸다가 읽음 */
  if(reading||!inbox.length||!running||state!=='idle'||coverOpen()||document.hidden||Native.inCall())return;
  reading=true;const z=document.body.dataset.z||'',list=inbox.splice(0);
  try{stopAll();const my=token;await pause(300);
    if(list.length>3&&my===token)await tellApp(`알림이 ${list.length}개 왔어요. 최근 세 개만 읽을게요.`,my);
    for(const n of list.slice(-3)){if(my!==token)break;await tellApp(noteText(n),my)}
    if(my===token){zNext=z;loop()}
  }finally{reading=false}},700);

/* ---------- 지도 ---------- */
const ADDR=/^(\S+(도|시|군|구|읍|면)\s*)*\S*[가-힣\d](로|길|동|리|가)\s*\d+(\s*번?길\s*\d*)?(\s*(-|다시)\s*\d+)?\s*(번지)?$/;
const SPOT=/(역|터미널|공항|병원|의원|약국|학교|대학|학원|마트|시장|식당|맛집|카페|주유소|충전소|은행|우체국|시청|구청|군청|도청|주민센터|복지센터|경찰서|파출소|소방서|공원|도서관|박물관|미술관|극장|영화관|호텔|펜션|아파트|백화점|편의점|휴게소|해수욕장|캠핑장|스키장|체육관|수영장|주차장|화장실|톨게이트|나들목|교회|성당|센터|빌딩|타워|[가-힣]점)$/;
/* 이름만 말해도 장소로 볼 만큼 분명한 것 */
const SURE=/([가-힣]{2,}역|터미널|공항|병원|시청|군청|구청|도청|대학교|초등학교|중학교|고등학교|휴게소|해수욕장|톨게이트|도서관|박물관|백화점)$/;
const NOTSPOT=/(지역|영역|구역|번역|통역|무역|면역|반역|현역|전역|배역|성역|용역|노역|직역)$/;
const tidy=s=>s.replace(/^(저기|그럼|혹시|지금|나|내|제일|가장)\s+/,'').replace(/\s*(을|를|좀|의|까지|으로|에서)$/,'').trim();
const isSpot=s=>s.length>1&&!NOTSPOT.test(s)&&(SPOT.test(s)||ADDR.test(s));
/* 내 위치면 {me:true}, 장소면 {find:'이름'}, 아니면 null */
function parseMap(q){
  const t=q.trim().replace(/[.!?~]+$/,'').replace(/\s+/g,' '),n=norm(t);
  if(/^(지금|현재)?(나의|내가|나는|내|나|현재|우리)?(지금|현재)?(있는)?(위치|곳)(를|을|가|는|좀)*(지도)?(에|에서|로)?(좀)?(보여|알려|표시|띄워|찾아|확인|어디|켜)/.test(n)&&/위치|있는곳/.test(n)
   ||/^(지금|현재)?(여기가|여기는|여기|내가|나는|나)?(지금|현재)?(여기가|여기|있는곳이)?(어디야|어디지|어디에있어|어디있어|어디있지|어디쯤이야|어디예요|어디임)$/.test(n)
   ||/^(지금)?(나의|내|현재)위치$/.test(n))return {me:true};
  const V='(?:찾아|보여|열어|띄워|띠워|검색|알려|표시|켜)';let m;
  if(m=t.match(new RegExp('^지도\\s?(?:앱)?\\s?(?:에서|에|로|를)?\\s+(.+?)\\s*(?:을|를|좀)?\\s*'+V)))return {find:tidy(m[1])};
  if(m=t.match(new RegExp('^(.+?)\\s*(?:을|를|좀)?\\s*지도\\s?(?:앱)?\\s?(?:에서|에|로|를|좀)*\\s*'+V)))return {find:tidy(m[1])};
  if(m=t.match(new RegExp('^(.+?)\\s*(?:의)?\\s*위치\\s*(?:를|좀|가)?\\s*(?:'+V+'|어디)')))return {find:tidy(m[1])};
  if(m=t.match(/^(.+?)\s*(?:까지|으로|로)?\s*(?:가는\s?길|길\s?찾|길\s?안내|내비|네비|안내해)/))return tidy(m[1])?{find:tidy(m[1])}:null;
  if(m=t.match(/^(?:이\s?)?(?:근처|주변|가까운|여기서 가까운)\s*(?:에|에 있는)?\s*(.+?)\s*(?:을|를|좀|이|가|은|는)?\s*(?:찾아|보여|알려|검색|어디|있어)/))return {find:tidy(m[1])};
  if((m=t.match(/^(.+?)\s*(?:은|는|이|가)?\s*(?:어디야|어디에 ?있|어디 ?있|어디지|어디예요|어딨)/))||(m=t.match(/^(.+?)\s*(?:을|를|좀)?\s*(?:찾아|검색)\s?(?:줘|줄래|주세요|봐|달라|해줘|해)?$/)))
    {const p=tidy(m[1]);return isSpot(p)?{find:p}:null}
  return t.length<=30&&!NOTSPOT.test(t)&&(SURE.test(t)||ADDR.test(t))&&t.split(' ').length<=6?{find:t}:null}
async function mapFlow(c,my){
  const want=cfg.map||'naver';
  if(c.find){if(!await tellApp(`지도에서 ${c.find}, 찾아볼게요.`,my))return;
    const r=Native.openMap(want,c.find,0,0);tr('지도: '+(r||'실패'));if(!r)await tellApp('지도를 열지 못했어요.',my);else await pause(1500);return}
  if(!await tellApp('지금 위치를 찾고 있어요.',my))return;setState('think');
  if(!await askPerm('place'))return void await tellApp('위치 권한이 없어요. 설정의 앱 정보에서 허용해 주세요.',my);
  let g;try{g=await new Promise((ok,no)=>navigator.geolocation.getCurrentPosition(ok,no,{enableHighAccuracy:true,timeout:15000,maximumAge:15000}))}
  catch(e){if(my===token)await tellApp('위치를 찾지 못했어요. 폰의 위치를 켜 주세요.',my);return}
  if(my!==token)return;const far=g.coords.accuracy;
  if(!await tellApp(far>500?'대략적인 위치만 알 수 있어요. 지도에 보여드릴게요.':'지금 위치를 지도에 보여드릴게요.',my))return;
  const r=Native.openMap(want,'',g.coords.latitude,g.coords.longitude);tr('내 위치 지도: '+(r||'실패'));if(!r)await tellApp('지도를 열지 못했어요.',my);else await pause(1500)}

/* ---------- 음악 (Brave에서 유튜브) ---------- */
/* 마이크를 켜면 다른 앱의 음악이 끊기므로, 음악이 나오는 동안은 눈을 눌렀을 때만 듣는다. 방금 끝난 비서 목소리는 음악으로 치지 않음 */
async function musicPlaying(){if(!Native.musicOn())return false;await pause(700);return Native.musicOn()}
/* 틀어 달라는 말이면 찾을 말(없으면 ''), 아니면 null */
function parseMusic(q){
  const t=q.trim().replace(/[.!?~]+$/,'').replace(/\s+/g,' '),end='\\s?(?:줘|줄래|주세요|줘요|달라|달라고|봐|해줘|해|라)?$';let m;
  const clean=s=>s.replace(/^(?:유튜브|유튭|브레이브|brave)\s*(?:에서|로|에)?\s*/i,'').replace(/\s*(?:을|를|좀|하나|한 곡|한곡)$/,'').trim();
  if(m=t.match(new RegExp('^(.*?)\\s*(?:틀어|재생|플레이)'+end))){const x=clean(m[1]);
    if(/(에어컨|에어콘|히터|티비|텔레비전|tv|선풍기|보일러|난로|물|수도|가습기|청정기)$/i.test(x))return null;return x}
  if((m=t.match(new RegExp('^(.*?(?:노래|음악|곡|뮤직))\\s*(?:을|를|좀|하나)*\\s*(?:들려|켜|들을래|듣고 싶어)'+end))))return clean(m[1]);
  if(m=t.match(new RegExp('^(?:유튜브|유튭)\\s*(?:에서|로|에)?\\s*(.*?)\\s*(?:을|를|좀)?\\s*(?:찾아|보여|검색|켜|열어)'+end)))return clean(m[1]);
  return null}
async function musicFlow(x,my){
  if(/^(노래|음악|곡|뮤직|영상)?$/.test(x)){if(!await tellApp('어떤 노래를 틀까요?',my))return;setState('listen','어떤 노래를 틀까요?');
    const r=await hear(12000,my,t=>$('status').textContent=t);if(my!==token)return;
    if(!r.text||/^(취소|그만|아니|됐어)/.test(norm(r.text)))return void await tellApp('음악을 취소할게요.',my);
    x=parseMusic(r.text)||r.text;if(/아무|알아서|추천/.test(x))x='인기 가요 모음'}
  setState('think');let url='https://www.youtube.com/results?search_query='+encodeURIComponent(x),hit='';
  if(cfg.yt)try{const c=new AbortController(),k=setTimeout(()=>c.abort(),8000);
    const r=await fetch('https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&regionCode=KR&q='+encodeURIComponent(x)+'&key='+encodeURIComponent(cfg.yt),{signal:c.signal});clearTimeout(k);
    const d=await r.json(),v=d.items?.[0]?.id?.videoId;if(v&&/^[\w-]{11}$/.test(v)){url='https://www.youtube.com/watch?v='+v;hit=v}else tr('유튜브 검색 실패 '+r.status+' '+(d.error?.message||'결과 없음').slice(0,120))}catch(e){tr('유튜브 검색 실패 '+e.message)}
  if(my!==token)return;if(!await tellApp(hit?`${x}, 틀어 드릴게요.`:`${x}, 유튜브에서 찾아 드릴게요.`,my))return;
  const r=Native.openVideo(url);tr('음악: '+(r||'실패'));if(!r)await tellApp('유튜브를 열지 못했어요.',my);else{if(cfg.back!==false)Native.comeBack();await pause(1500)}}
/* 노래 중에 눈을 누르면 노래를 멈추고 듣고, 대화가 끝나면 이어서 튼다 */
let resume=false;
{const old=$('face').onclick;$('face').onclick=e=>{if((state==='idle'||state==='off')&&Native.musicOn()){Native.pauseMusic();resume=true}return old(e)};
 const talk=converse;converse=async(q,my)=>{try{await talk(q,my)}finally{if(resume){resume=false;if(!document.hidden){Native.playMusic();await pause(1500)}}}}}

/* ---------- 홈페이지 열기 · 인터넷 검색 ---------- */
const SITES={네이버:'www.naver.com',다음:'www.daum.net',구글:'www.google.com',유튜브:'www.youtube.com',쿠팡:'www.coupang.com',정부24:'www.gov.kr',기상청:'www.weather.go.kr',홈택스:'www.hometax.go.kr',코레일:'www.korail.com'};
const mySites=()=>Object.fromEntries((cfg.sites||'').split('\n').map(l=>{const i=l.indexOf('=');return i<1?null:[l.slice(0,i).trim(),l.slice(i+1).trim()]}).filter(x=>x&&x[0]&&/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(x[1])));
/* 저장된 이름이면 그 주소, 아니면 '' */
function siteOf(name){const k=norm(name),all={...SITES,...mySites()},n=Object.keys(all).reverse().find(x=>norm(x)===k);return n?(/^https?:/.test(all[n])?all[n]:'https://'+all[n]):''}
/* 홈페이지를 열라면 {home}, 검색 화면이면 {search}, 아니면 null */
function parseWeb(q){
  const t=q.trim().replace(/[.!?~]+$/,'').replace(/\s+/g,' ');let m;
  const pre='^(?:(?:인터넷|엣지|에지|웹|브라우저|크롬)\\s?(?:에서|으로|로|에|창에)?\\s+)?',end='\\s?(?:줘|줄래|주세요|줘요|달라|봐|볼래|해|해줘)?$';
  if(m=t.match(new RegExp(pre+'(.+?)\\s*(?:을|를)?\\s*(?:검색해서|검색해|검색 후|찾아서)?\\s*(?:의)?\\s*(?:공식\\s?)?(?:홈페이지|홈피|웹사이트|사이트|누리집)\\s*(?:으로|로|를|을|에|좀|까지)*\\s*(?:들어가|들어 가|열어|접속|띄워|이동|가|보여|찾아|연결|켜|검색)'+end)))return {home:m[1].trim()};
  if((m=t.match(new RegExp('^(?:엣지|에지|인터넷|브라우저|크롬)\\s?(?:에서|으로|로|에)?\\s+(.+?)\\s*(?:을|를|좀)?\\s*(?:열어|들어가|접속|띄워|켜)'+end))))return {home:m[1].trim()};
  if((m=t.match(new RegExp('^(.+?)\\s*(?:에|으로|로)?\\s*(?:들어가|접속)'+end)))&&siteOf(m[1]))return {home:m[1].trim()};
  if(m=t.match(new RegExp('^(?:인터넷|엣지|에지|웹|브라우저|크롬|네이버)\\s?(?:에서|으로|로|에|창에)?\\s+(.+?)\\s*(?:을|를|좀)?\\s*(?:검색|찾아)'+end)))return {search:m[1].trim(),web:true};
  if(m=t.match(new RegExp('^(.+?)\\s*(?:을|를|좀)?\\s*검색'+end)))return {search:m[1].trim()};
  return null}
async function webFlow(c,my){
  const name=c.home||c.search,q=encodeURIComponent;let url='https://search.naver.com/search.naver?query='+q(name),say1=`${name}, 검색 화면을 열게요.`;
  if(c.home){const s=siteOf(c.home);say1=`${c.home} 홈페이지를 열게요.`;
    if(s)url=s;else if(cfg.first!==false)url='https://duckduckgo.com/?kl=kr-kr&q='+q('!ducky '+c.home+' 공식 홈페이지');else url='https://search.naver.com/search.naver?query='+q(c.home+' 홈페이지')}
  if(!await tellApp(say1,my))return;
  const r=Native.openWeb(cfg.web||'edge',url);tr('웹: '+(r||'실패')+' '+name);if(!r)await tellApp('인터넷 앱을 열지 못했어요.',my);else await pause(1500)}

/* ---------- 앱 열기 ---------- */
const NICK={카톡:'com.kakao.talk',카카오톡:'com.kakao.talk',인스타:'com.instagram.android',인스타그램:'com.instagram.android',유튜브:'com.google.android.youtube',유튜브뮤직:'com.google.android.apps.youtube.music',페이스북:'com.facebook.katana',페북:'com.facebook.katana',넷플릭스:'com.netflix.mediaclient',네이버:'com.nhn.android.search',네이버지도:'com.nhn.android.nmap',카카오맵:'net.daum.android.map',구글지도:'com.google.android.apps.maps',티맵:'com.skt.tmap.ku',쿠팡:'com.coupang.mobile',지메일:'com.google.android.gm',크롬:'com.android.chrome',엣지:'com.microsoft.emmx',브레이브:'com.brave.browser',삼성인터넷:'com.sec.android.app.sbrowser',플레이스토어:'com.android.vending',클로드:'com.anthropic.claude',제미나이:'com.google.android.apps.bard',챗지피티:'com.openai.chatgpt',텔레그램:'org.telegram.messenger',로블록스:'com.roblox.client',구글킵:'com.google.android.keep',킵메모:'com.google.android.keep'};
/* 앱을 열라는 말이면 [찾은 앱들], '앱'이라고 했는데 없으면 [], 앱 이야기가 아니면 null */
function parseApp(q,list=null){
  const t=q.trim().replace(/[.!?~]+$/,'').replace(/\s+/g,' '),end='\\s?(?:줘|줄래|주세요|줘요|달라|봐|해|해줘)?$';
  let m=t.match(new RegExp('^(.+?)\\s*(앱|어플|어플리케이션|애플리케이션)\\s*(?:을|를|좀)*\\s*(?:열어|켜|실행|틀어|띄워|들어가)'+end)),sure=!!m;
  if(!m)m=t.match(new RegExp('^(.+?)\\s*(?:을|를|좀)?\\s*(?:열어|켜|실행|띄워)'+end));if(!m)return null;
  const k=norm(m[1]),all=list||JSON.parse(Native.apps()),nick=NICK[k]&&all.find(a=>a.pkg===NICK[k]);if(nick)return [nick];
  const exact=all.filter(a=>norm(a.name)===k);if(exact.length)return exact;
  if(!sure)return null;
  return k.length<2?[]:all.filter(a=>{const n=norm(a.name);return n.includes(k)||n.length>1&&k.includes(n)}).sort((a,b)=>a.name.length-b.name.length)}
async function appFlow(l,q,my){
  if(!l.length)return void await tellApp('그 이름의 앱을 찾지 못했어요.',my);
  let a=l[0];
  if(l.length>1){const rows=l.slice(0,5).map(x=>({name:x.name,num:'',pkg:x.pkg}));
    const i=await choose(rows,[`${rows.length}개를 찾았어요.`,...rows.slice(0,3).map((r,i)=>`${['첫','두','세'][i]} 번째, ${r.name}.`),'몇 번째를 열까요?'],my);if(i===-2)return;if(i<0)return void await tellApp('취소할게요.',my);a=rows[i]}
  if(!await tellApp(`${a.name}, 열게요.`,my))return;tr('앱: '+a.name);
  if(!Native.openApp(a.pkg))await tellApp('앱을 열지 못했어요.',my);else await pause(1200)}

/* 다른 앱을 쓰는 중에 무언가를 열려면 '다른 앱 위에 표시'가 필요함 */
async function mayOpen(my){if(!Native.away()||has().over)return true;
  await tellApp('다른 앱을 쓰는 중에 열려면 설정에서 다른 앱 위에 표시를 허용해 주세요.',my);return false}
/* 말로 한 명령이 앱 기능이면 처리하고 true */
async function appCmd(q,my){
  const tn=parseTone(q);if(tn){cfg.tone=tn;store.set('cfg',cfg);useVoice({...VOICE,...cfg.voice});history=[];await tellApp(tone().ok,my);return true}
  if(/^(이제|그만)?(그만들어|듣지마|그만듣기|호출꺼|자비스꺼)(줘|요)?$/.test(norm(q))){cfg.bg=false;store.set('cfg',cfg);Native.setBg(false);await tellApp('이제 앱을 열었을 때만 들을게요.',my);return true}
  const c=parseCall(q);if(c){resume=false;if(!await mayOpen(my))return true;await callFlow(c,my);return true}
  if(/^(음악|노래|유튜브|영상)(좀|을|를)?(꺼|끄|멈춰|멈추|정지|그만|중지)/.test(norm(q))){resume=false;Native.pauseMusic();await tellApp('음악을 멈췄어요.',my);return true}
  const u=parseMusic(q);if(u!==null){resume=false;if(!await mayOpen(my))return true;await musicFlow(u,my);return true}
  const x=/^시계(좀|를)?(켜|띄워|열어)/.test(norm(q))?null:parseApp(q);if(x){resume=false;if(await mayOpen(my))await appFlow(x,q,my);return true}
  const b=parseWeb(q);if(b&&(b.home||b.web)){resume=false;if(!await mayOpen(my))return true;await webFlow(b,my);return true}
  const p=parseMap(q);if(p&&(p.me||p.find)){resume=false;if(!await mayOpen(my))return true;await mapFlow(p,my);return true}
  if(b){resume=false;if(!await mayOpen(my))return true;await webFlow(b,my);return true}
  const n=norm(q);
  if(/^(문자|카톡|카카오톡|메시지)?알림(좀|을)?(꺼|끄|그만)/.test(n)||/^(문자|카톡|카카오톡|알림)(좀|은|을)?읽지마/.test(n)){cfg.note='off';store.set('cfg',cfg);inbox=[];await tellApp('이제 알림을 읽지 않을게요.',my);return true}
  if(/^(문자|카톡|카카오톡|메시지)?알림(좀|을)?켜/.test(n)){cfg.note='full';store.set('cfg',cfg);await tellApp(has().note?'문자와 카톡이 오면 읽어 드릴게요.':'설정에서 알림 접근을 켜 주세요.',my);return true}
  if(/^(새|온|최근|안읽은)*(문자|카톡|카카오톡|메시지|알림)(온거|온것|메시지|알림)?(좀|을|를|이|내용)?(읽어|들려|확인해|뭐|왔)/.test(n)){
    if(!has().note){await tellApp('먼저 설정에서 알림 접근을 켜 주세요.',my);return true}
    let l=JSON.parse(Native.notes());const only=/카톡|카카오톡/.test(n)?'카카오톡':/문자/.test(n)?'문자':'';if(only)l=l.filter(x=>x.app===only);inbox=[];
    if(!l.length)await tellApp(`새로 온 ${only||'문자나 카톡'} 알림이 없어요.`,my);
    for(const x of l)if(my!==token||!await tellApp(noteText(x),my))break;
    return true}
  return false}

/* ---------- 목소리 ---------- */
const VOICE={engine:'',name:'',rate:1,pitch:1};
let vNow={...VOICE}; /* 설정 화면에서 고르는 중인 값 */
/* 성격: AI에게 주는 말투 지시와, 목소리 속도·높이·크기 */
const TONE={
  plain:{n:'기본',r:1,p:1,v:1,t:'',ok:'원래 말투로 돌아왔어요.'},
  kind:{n:'상냥하게',r:.95,p:1.1,v:1,t:'아주 상냥하고 다정하게 말한다. 부드러운 "~해요"체를 쓰고, 어울릴 때만 짧게 격려하거나 챙겨 준다.',ok:'네, 이제 상냥하게 말할게요. 언제든 편하게 불러 주세요.'},
  quiet:{n:'조용조용하게',r:.85,p:.95,v:.5,t:'조용하고 차분하게 말한다. 한두 문장으로 짧게, 감탄사와 느낌표 없이 나지막한 말투로 답한다.',ok:'네, 조용조용 말할게요.'},
  rough:{n:'거칠게',r:1.1,p:.82,v:1,t:'무뚝뚝하고 터프한 반말로 말한다. "~다", "~해라", "~거든" 같은 말투로 짧게 툭툭 답한다. 욕설, 비하, 협박은 하지 않고 내용은 정확하고 도움이 되게 한다. 사용자가 힘들거나 아프거나 위험하다고 하면 이 말투를 멈추고 따뜻하게 말한다.',ok:'알았다. 이제 거칠게 간다. 할 말 있으면 불러라.'}};
const tone=()=>TONE[cfg.tone]||TONE.plain;
const useVoice=(v,k=cfg.tone)=>{const t=TONE[k]||TONE.plain;Native.setLoud(t.v);Native.setVoice(v.engine,v.name,v.rate*t.r,v.pitch*t.p)};
{const old=rules;rules=()=>old()+(tone().t?'\n[말투. 위의 말투 지시보다 우선한다] '+tone().t:'')}
/* 말투를 바꾸라는 말이면 종류, 아니면 '' */
function parseTone(q){const n=norm(q);if(n.length>24)return '';
  const how=/(말해|말하|대답|답해|말투|성격|목소리|바꿔|변경)/.test(n)||/(하게|게)(좀)?해(줘|라|주세요|달라)?$/.test(n);if(!how)return '';
  const about=/(말투|성격|목소리)/.test(n),has=(a,b)=>a.test(n)||about&&b.test(n);
  if(has(/상냥하게|친절하게|다정하게|부드럽게/,/상냥|친절|다정|부드러/))return 'kind';
  if(has(/조용조용|조용하게|나지막하게|차분하게/,/조용|나지막|차분/))return 'quiet';
  if(has(/거칠게|터프하게|무뚝뚝하게|까칠하게/,/거친|거칠|터프|무뚝뚝|까칠/))return 'rough';
  if(/^(말투|성격|목소리)?(를|을|는|은)?(다시)?(원래|기본|평소|보통)(대로|처럼|말투|성격|목소리|으로|로)/.test(n))return 'plain';
  return ''}
function voiceForm(){return {engine:$('vEng').value,name:$('vName').value,rate:+$('vRate').value,pitch:+$('vPitch').value}}
function drawVoice(){const i=JSON.parse(Native.voiceInfo());
  $('vEng').replaceChildren(new Option('자동 (구글 음성 먼저)',''),...i.engines.map(e=>new Option(e.name,e.id)));$('vEng').value=vNow.engine;if($('vEng').selectedIndex<0)$('vEng').value='';
  $('vName').replaceChildren(new Option('기본 목소리',''),...i.voices.map((v,n)=>new Option('목소리 '+(n+1)+(v.net?' (인터넷 필요)':''),v.name)));$('vName').value=vNow.name;if($('vName').selectedIndex<0)$('vName').value='';
  $('vRate').value=vNow.rate;$('vPitch').value=vNow.pitch;$('vRateT').textContent=vNow.rate.toFixed(2)+'배';$('vPitchT').textContent=vNow.pitch.toFixed(2)}
function fillVoice(v){vNow={...VOICE,...v};$('vMsg').textContent='마음에 들면 아래 저장을 누르세요.';drawVoice()}
window.__voice=drawVoice;
async function trial(){useVoice(vNow,$('fTone').value);drawVoice();speechSynthesis.cancel();await say(['안녕하세요. 이 목소리로 말할게요. Nice to meet you.'],token)}
$('vEng').onchange=()=>{vNow={...voiceForm(),name:''};useVoice(vNow);$('vMsg').textContent='음성 엔진을 바꿨어요. 들어보기를 눌러 보세요.'};
for(const k of ['vName','vRate','vPitch'])$(k).onchange=()=>{vNow=voiceForm();trial()};
$('vTest').onclick=trial;
$('fTone').onchange=()=>{speechSynthesis.cancel();useVoice(vNow,$('fTone').value);say([(TONE[$('fTone').value]||TONE.plain).ok],token)};
$('vReset').onclick=()=>{vNow={...VOICE};useVoice(vNow);drawVoice()};
/* 저장하거나 닫으면 저장된 목소리로 */
{const old=closeSet;closeSet=()=>{speechSynthesis.cancel();useVoice({...VOICE,...cfg.voice});old()};$('lockX').onclick=$('setX').onclick=()=>closeSet()}
useVoice({...VOICE,...cfg.voice});

/* ---------- 설정 화면 ---------- */
function showPerm(){const s=has();$('overMsg').textContent=s.over?'자동으로 돌아오거나 다른 앱 위에서 도울 준비가 됐어요.':'아래 버튼을 눌러 svcair를 허용해야 자동으로 돌아오고, 다른 앱을 쓰는 중에도 도울 수 있어요.';$('pOver').hidden=s.over;$('permMsg').textContent=`마이크 ${s.mic?'허용됨':'꺼짐'} · 연락처와 전화 ${s.phone?'허용됨':'꺼짐'} · 알림 접근 ${s.note?'켜짐':'꺼짐'}`}
$('pPhone').onclick=async()=>{const ok=await askPerm('phone');showPerm();if(!ok)Native.appSettings()};
$('pNote').onclick=()=>Native.noteSettings();
$('pOver').onclick=()=>Native.overSettings();
$('pApp').onclick=()=>Native.appSettings();
window.__resume=showPerm;showPerm();

/* 새 버전이 나왔는지 확인 (설정 화면을 열 때) */
async function checkUpdate(){const v=Native.version();$('verMsg').textContent='지금 버전 1.'+v;
  try{const r=await fetch('https://api.github.com/repos/skyjsl-cloud/-V1/releases/latest');if(!r.ok)return;
    const n=+((await r.json()).tag_name||'').replace('app-v','');if(!n)return;
    $('verMsg').textContent=n>v?`새 버전 1.${n}이 있어요. 지금은 1.${v}이에요. 지우지 말고 덮어서 설치하면 설정이 남아요.`:`최신 버전이에요 (1.${v})`;$('verGo').hidden=n<=v}catch{}}
$('verGo').onclick=()=>Native.openUpdate();
{const old=showSet;showSet=()=>{old();checkUpdate()}}

/* ---------- 화면 방향 ---------- */
Native.setTurn(cfg.turn||'auto');
{const old=closeSet;closeSet=()=>{old();Native.setTurn(cfg.turn||'auto')}}

/* ---------- 다른 앱을 쓰는 동안 듣기 ---------- */
const bgSync=()=>Native.setBg(cfg.bg!==false);
window.__bgOff=()=>{cfg.bg=false;store.set('cfg',cfg);if(Native.away())stopAll()};
/* 떠 있는 눈을 누르면 이름을 부르지 않고 바로 말하기 */
window.__tap=()=>$('face').onclick();
{const old=setState;setState=(s,m)=>{old(s,m);Native.mood(s)}}
{const old=micOk;micOk=async()=>{const ok=await old();if(ok)bgSync();return ok}}
{const old=closeSet;closeSet=()=>{old();if(has().mic)bgSync()}}

/* ---------- 시작 ---------- */
/* 비밀번호는 설정에 들어갈 때만. 준비가 끝났으면 앱을 열자마자 로봇 화면으로 */
const autoStart=()=>{if(!$('start').hidden&&ready(cfg)&&cfg.pin)begin()};
$('go').onclick=()=>ready(cfg)&&cfg.pin?begin():openSet();
{const old=closeSet;closeSet=()=>{old();autoStart()}}
autoStart();
