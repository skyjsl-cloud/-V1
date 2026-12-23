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
  if(reading||!inbox.length||!running||state!=='idle'||coverOpen()||document.hidden||Native.inCall())return;
  reading=true;const z=document.body.dataset.z||'',list=inbox.splice(0);
  try{stopAll();const my=token;await pause(300);
    if(list.length>3&&my===token)await tellApp(`알림이 ${list.length}개 왔어요. 최근 세 개만 읽을게요.`,my);
    for(const n of list.slice(-3)){if(my!==token)break;await tellApp(noteText(n),my)}
    if(my===token){zNext=z;loop()}
  }finally{reading=false}},700);

/* 말로 한 명령이 앱 기능이면 처리하고 true */
async function appCmd(q,my){
  const c=parseCall(q);if(c){await callFlow(c,my);return true}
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
const useVoice=v=>Native.setVoice(v.engine,v.name,v.rate,v.pitch);
function voiceForm(){return {engine:$('vEng').value,name:$('vName').value,rate:+$('vRate').value,pitch:+$('vPitch').value}}
function drawVoice(){const i=JSON.parse(Native.voiceInfo());
  $('vEng').replaceChildren(new Option('자동 (구글 음성 먼저)',''),...i.engines.map(e=>new Option(e.name,e.id)));$('vEng').value=vNow.engine;if($('vEng').selectedIndex<0)$('vEng').value='';
  $('vName').replaceChildren(new Option('기본 목소리',''),...i.voices.map((v,n)=>new Option('목소리 '+(n+1)+(v.net?' (인터넷 필요)':''),v.name)));$('vName').value=vNow.name;if($('vName').selectedIndex<0)$('vName').value='';
  $('vRate').value=vNow.rate;$('vPitch').value=vNow.pitch;$('vRateT').textContent=vNow.rate.toFixed(2)+'배';$('vPitchT').textContent=vNow.pitch.toFixed(2)}
function fillVoice(v){vNow={...VOICE,...v};$('vMsg').textContent='마음에 들면 아래 저장을 누르세요.';drawVoice()}
window.__voice=drawVoice;
async function trial(){useVoice(vNow);drawVoice();speechSynthesis.cancel();await say(['안녕하세요. 이 목소리로 말할게요. Nice to meet you.'],token)}
$('vEng').onchange=()=>{vNow={...voiceForm(),name:''};useVoice(vNow);$('vMsg').textContent='음성 엔진을 바꿨어요. 들어보기를 눌러 보세요.'};
for(const k of ['vName','vRate','vPitch'])$(k).onchange=()=>{vNow=voiceForm();trial()};
$('vTest').onclick=trial;
$('vReset').onclick=()=>{vNow={...VOICE};useVoice(vNow);drawVoice()};
/* 저장하거나 닫으면 저장된 목소리로 */
{const old=closeSet;closeSet=()=>{speechSynthesis.cancel();useVoice({...VOICE,...cfg.voice});old()};$('lockX').onclick=$('setX').onclick=()=>closeSet()}
useVoice({...VOICE,...cfg.voice});

/* ---------- 설정 화면 ---------- */
function showPerm(){const s=has();$('permMsg').textContent=`마이크 ${s.mic?'허용됨':'꺼짐'} · 연락처와 전화 ${s.phone?'허용됨':'꺼짐'} · 알림 접근 ${s.note?'켜짐':'꺼짐'}`}
$('pPhone').onclick=async()=>{const ok=await askPerm('phone');showPerm();if(!ok)Native.appSettings()};
$('pNote').onclick=()=>Native.noteSettings();
$('pApp').onclick=()=>Native.appSettings();
window.__resume=showPerm;showPerm();

/* 새 버전이 나왔는지 확인 (설정 화면을 열 때) */
async function checkUpdate(){const v=Native.version();$('verMsg').textContent='지금 버전 1.'+v;
  try{const r=await fetch('https://api.github.com/repos/skyjsl-cloud/-V1/releases/latest');if(!r.ok)return;
    const n=+((await r.json()).tag_name||'').replace('app-v','');if(!n)return;
    $('verMsg').textContent=n>v?`새 버전 1.${n}이 있어요. 지금은 1.${v}이에요. 지우지 말고 덮어서 설치하면 설정이 남아요.`:`최신 버전이에요 (1.${v})`;$('verGo').hidden=n<=v}catch{}}
$('verGo').onclick=()=>Native.openUpdate();
{const old=showSet;showSet=()=>{old();checkUpdate()}}
