/* 앱(WebView)에는 웹 음성 기능이 없어서, 같은 이름으로 폰의 음성 인식·읽기를 연결한다 */
(()=>{
  let no=0;const live=new Map();
  class Rec{
    start(){if(this.id)throw Error('이미 듣는 중');this.id=++no;live.set(this.id,this);Native.listen(this.lang||'ko-KR',this.id)}
    stop(){this.id&&Native.stopListen(this.id)}
    abort(){const id=this.id;if(!id)return;Native.cancelListen(id);setTimeout(()=>__sr(id,'end','aborted'),0)}
  }
  window.SpeechRecognition=window.webkitSpeechRecognition=Rec;
  window.__sr=(id,kind,v)=>{const r=live.get(id);if(!r)return;
    if(kind==='speech')r.onspeechstart?.();
    else if(kind==='end'){live.delete(id);r.id=0;if(v)r.onerror?.({error:v});r.onend?.()}
    else{const x=[{transcript:v}];x.isFinal=kind==='final';r.onresult?.({results:[x]})}};

  const say=new Map();
  window.SpeechSynthesisUtterance=class{constructor(t){this.text=t;this.lang='ko-KR';this.rate=1}};
  const synth={getVoices:()=>[],get speaking(){return say.size>0},
    speak(u){const id='u'+(++no);say.set(id,u);Native.speak(u.text,u.lang,u.rate,id)},
    cancel(){if(!say.size)return;Native.hush();for(const id of [...say.keys()])__tts(id,'end')}};
  Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
  window.__tts=(id,kind)=>{const u=say.get(id);if(!u||kind==='start')return;say.delete(id);
    kind==='error'?u.onerror?.({error:'폰의 음성 읽기(TTS)를 쓸 수 없어요'}):u.onend?.()};

  const wait=new Map();
  window.__perm=(id,ok)=>{wait.get(id)?.(ok);wait.delete(id)};
  window.askPerm=what=>new Promise(r=>{const id=++no;wait.set(id,r);Native.ask(what,id)});
  Element.prototype.requestFullscreen=()=>Promise.reject(Error('앱은 이미 전체 화면')); 
})();
