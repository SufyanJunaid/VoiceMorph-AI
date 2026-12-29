const $ = id => document.getElementById(id);
const clips = {}, controls = ['pitch','speed','echo'];
let presets, selected, run, current, recorder, context, originalUrl, version=0;
const art = {
  Robot:['#afadff','<rect x="9" y="17" width="46" height="36" rx="11"/><path d="M32 17V9M5 31v9m54-9v9M24 44h16"/><circle cx="32" cy="7" r="3"/><path d="M22 30v4m20-4v4"/>','Metallic ring modulation gives each word a mechanical buzz.'],
  Chipmunk:['#ffbd70','<circle cx="16" cy="16" r="10"/><circle cx="48" cy="16" r="10"/><path d="M32 11Q12 11 11 30C-5 52 21 57 32 55C43 57 69 52 53 30Q52 11 32 11Z"/><path d="M23 12l3 8m15-8-3 8M20 28v3m24-3v3M28 38h8l-4 4zM28 46v5h8v-5"/>','A high pitch and quicker delivery for a small, bright voice.'],
  Monster:['#ff939d','<path d="M12 29Q3 23 7 6L23 19M52 29Q61 23 57 6L41 19"/><rect x="9" y="16" width="46" height="40" rx="14"/><path d="M17 27l9 4m21-4-9 4M17 43h30m-26 0 3 6 3-6m10 0 3 6 3-6"/>','Lower pitch, slower speech and distortion add a deep growl.'],
  Ghost:['#c0e0ff','<path d="M11 54V28a21 21 0 0 1 42 0v26l-11-7-10 9-10-9Z"/><path d="M23 25v6m18-6v6"/><circle cx="32" cy="39" r="3"/>','A long reverb tail and repeating echoes create a haunting sound.'],
  Alien:['#a2ecac','<path d="M32 6C-11 6 10 49 32 58C54 49 75 6 32 6Z"/><path fill="#191922" d="M16 24q12 1 11 12-10-1-11-12m32 0q-12 1-11 12 10-1 11-12"/><path d="M29 46h6"/>','A shifting carrier and band-pass filter make speech wobble.'],
  Cartoon:['#ffc1ea','<path d="M12 43Q-6 19 22 11L42 6Q62 7 55 32L51 46Q42 62 25 50L9 56Z"/><path d="M19 26q4-8 8 0m10 0q4-8 8 0M22 34h20q-10 18-20 0Z"/>','Time compression and a light pitch lift speed up the action.'],
  Custom:['#96dfe9','<path d="M13 10v44m19-44v44m19-44v44"/><circle cx="13" cy="24" r="7"/><circle cx="32" cy="42" r="7"/><circle cx="51" cy="21" r="7"/>','Start with clean audio and set your own pitch, speed and echo.'],
  'AI Voice':['#e3b1ff','<path d="M27 7Q30 30 50 34Q30 36 27 58Q23 36 4 34Q23 30 27 7ZM50 4Q51 14 60 15Q51 17 50 26Q48 17 40 15Q48 14 50 4Z"/>','OpenVoice V2 transfers the reference speaker’s tone locally.']
};
function message(s=''){$('status').textContent=s}
function handle(error){message(error.message);$('status').scrollIntoView({block:'nearest'})}
async function api(url,data){
  const options={};
  if(data){
    options.method='POST'; options.headers={'X-Studio':'1'};
    options.body=new FormData();
    for(const [k,v] of Object.entries(data)) options.body.append(k,v);
  }
  const res=await fetch(url,options);
  const body=await res.json().catch(()=>({}));
  if(!res.ok) throw Error(body.error||'Processing failed. Check the studio console.');
  return body;
}
function button(parent,text,action){
  const b=document.createElement('button');
  b.textContent=text;b.onclick=()=>Promise.resolve().then(action).catch(handle);
  parent.append(b);return b;
}
function choose(name){
  selected=name;
  for(const b of $('presets').children)b.setAttribute('aria-pressed',b.textContent===name);
  $('description').textContent=art[name][2];
  $('ai').hidden=name!=='AI Voice';
  controls.forEach((id,i)=>{
    const el=$(id);
    el.oninput=()=>$(id+'Val').textContent=[(+el.value>0?'+':'')+el.value+' st',(+el.value).toFixed(2)+'×',Math.round(100*el.value)+'%'][i];
    el.value=presets[name][i]; el.oninput();
  });
}
function track(el,name,url,buffer,color='#cefc74'){
  el.className='track';
  el.innerHTML='<canvas class="wave" width="880" height="140"></canvas><div class="row"><button class="play" aria-label="Play or pause">▶</button><span></span><time></time></div>';
  const canvas=el.querySelector('canvas'), ctx=canvas.getContext('2d');
  const audio=url?new Audio(url):new Audio(), play=el.querySelector('button');
  el.querySelector('span').textContent=name;
  const points=buffer?.getChannelData(0), bars=[];
  for(let i=0;i<110;i++){
    let peak=0;
    if(points)for(let n=Math.floor(i*points.length/110);n<(i+1)*points.length/110;n++)peak=Math.max(peak,Math.abs(points[n]));
    bars.push(points?Math.max(3,peak*138):6+Math.abs(Math.sin(i*.32)*Math.cos(i*.13))*72);
  }
  function draw(){
    ctx.clearRect(0,0,880,140);
    bars.forEach((h,i)=>{
      ctx.fillStyle=!buffer?'#393945':i<110*audio.currentTime/buffer.duration?'#ffffff':color;
      ctx.fillRect(8*i,70-h/2,5,h);
    });
    el.querySelector('time').textContent=buffer?(audio.currentTime.toFixed(1)+' / '+buffer.duration.toFixed(1)+' s'):'60 s max';
  }
  draw();play.disabled=!buffer;
  play.onclick=()=>{
    if(!audio.paused)return audio.pause();
    current?.pause();current=audio;audio.play().catch(handle);
  };
  audio.onplay=()=>play.textContent='Ⅱ';
  audio.onpause=()=>play.textContent='▶';
  audio.ontimeupdate=draw;
  canvas.onclick=e=>{if(buffer) audio.currentTime=e.offsetX/canvas.clientWidth*buffer.duration};
}
async function decode(blob){
  context??=new AudioContext({sampleRate:22050});
  try{return await context.decodeAudioData(await blob.arrayBuffer())}
  catch{throw Error('Cannot decode this audio. Try WAV or MP3.')}
}
function pcm(buffer){
  const n=buffer.length, bytes=new ArrayBuffer(44+n*2), view=new DataView(bytes);
  const str=(i,s)=>[...s].forEach((c,j)=>view.setUint8(i+j,c.charCodeAt()));
  const u32=(i,v)=>view.setUint32(i,v,true);
  str(0,'RIFF');u32(4,36+n*2);str(8,'WAVEfmt ');u32(16,16);u32(20,65537);
  u32(24,buffer.sampleRate);u32(28,2*buffer.sampleRate);u32(32,1048578);str(36,'data');u32(40,n*2);
  const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
  for(let i=0;i<n;i++){
    let x=0;for(const ch of channels)x+=ch[i]/channels.length;
    view.setInt16(44+2*i,32767*Math.max(-1,Math.min(1,x)),true);
  }
  return new Blob([bytes],{type:'audio/wav'});
}
async function loadClip(id,blob,name){
  if(blob.size>55000000)throw Error('Select a smaller clip.');
  const buffer=await decode(blob);
  if(buffer.duration>60)throw Error('Select a recording up to 60 seconds.');
  current?.pause();message();version++;
  if(clips[id])URL.revokeObjectURL(clips[id].url);
  const file=pcm(buffer),url=URL.createObjectURL(file);
  clips[id]={file,url,name,buffer};
  track($(id).lastElementChild,name,url,buffer);
  $('result').hidden=true;
  if(id==='target')$('consent').checked=false;
  $('save').disabled=!clips.source;
}
function input(id){
  const el=$(id);
  el.innerHTML='<div class="actions"><button class="record">● &nbsp; Record</button><button>↑ &nbsp; Upload audio</button><input type="file" accept="audio/*" hidden></div><div></div>';
  const [record,upload,file]=el.firstElementChild.children;
  track(el.lastElementChild,'No audio loaded','');
  upload.onclick=()=>file.click();
  file.onchange=()=>{const f=file.files[0];if(f)loadClip(id,f,f.name).catch(handle);file.value=''};
  record.onclick=async()=>{
    if(recorder){if(recorder.state==='recording')recorder.stop();return}
    current?.pause();
    const buttons=document.querySelectorAll('.record');
    buttons.forEach(b=>b.disabled=true);
    let stream;
    const reset=()=>{
      stream?.getTracks().forEach(t=>t.stop());recorder=null;
      buttons.forEach(b=>b.disabled=false);record.textContent='●  Record';
    };
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      recorder=new MediaRecorder(stream);const chunks=[];
      recorder.ondataavailable=e=>chunks.push(e.data);
      recorder.start();record.disabled=false;
      const start=Date.now();
      record.textContent='■ Stop 0s';
      const timer=setInterval(()=>{
        const seconds=Math.floor((Date.now()-start)/1000);
        record.textContent='■ Stop '+seconds+'s';
        if(seconds>=59&&recorder.state==='recording')recorder.stop();
      },250);
      recorder.onstop=()=>{
        clearInterval(timer);reset();
        loadClip(id,new Blob(chunks),'Mic recording').catch(handle);
      };
    }catch{reset();handle(Error('Microphone unavailable. Allow microphone access or upload a clip.'))}
  };
}
function analysis(id,title,metrics,clip){
  const el=$(id);
  el.innerHTML='<h3></h3><div></div><canvas class="spec"></canvas><p>Spectrogram · 0–8 kHz · time →</p>';
  el.firstElementChild.textContent=title+'  ·  '+(metrics.f0?metrics.f0+' Hz':'F0 unavailable')+'  ·  '+metrics.seconds+' s';
  track(el.children[1],clip.name,clip.url,clip.buffer,id==='after'?'#bcacff':'#cefc74');
  const c=el.children[2],spec=metrics.spectrum;
  c.width=spec.length;c.height=spec[0].length;
  const ctx=c.getContext('2d'),image=ctx.createImageData(c.width,c.height);
  spec.forEach((col,i)=>col.forEach((v,j)=>{
    image.data.set([14+v*1.2,11+v*v/255,31+180*Math.sin(v/96),255],4*((c.height-j-1)*c.width+i));
  }));
  ctx.putImageData(image,0,0);
}
$('go').onclick=async()=>{
  const btn=$('go');
  try{
    if(recorder)throw Error('Stop recording first.');
    if(!clips.source)throw Error('Record, upload or try demo speech first.');
    const data={source:clips.source.file,preset:selected};
    if(selected==='AI Voice'){
      if(!clips.target||!$('consent').checked)throw Error('Add target audio and confirm permission.');
      data.target=clips.target.file;data.consent='yes';
    }
    controls.forEach(k=>data[k]=$(k).value);
    current?.pause();btn.disabled=true;btn.textContent='Processing locally…';
    const stamp=version;
    message('The first run can take longer while audio tools load.');
    const r=await api('/transform',data);
    const asWav=s=>new Blob([Uint8Array.from(atob(s),c=>c.charCodeAt(0))],{type:'audio/wav'});
    const blob=asWav(r.audio), original=asWav(r.original);
    const [buffer,sourceBuffer]=await Promise.all([decode(blob),decode(original)]);
    if(stamp!==version)return;
    run=r.id;
    const link=$('download');
    if(link.href)URL.revokeObjectURL(link.href);
    link.href=URL.createObjectURL(blob);link.download='VoiceMorph-'+r.preset+'-'+run.slice(0,8)+'.wav';
    $('resultName').textContent=r.preset+' output';
    $('metrics').textContent='Processing time '+r.processing_seconds+' s   ·   Median pitch (F0)'+(r.similarity===null?'':'   ·   Speaker cosine similarity '+r.similarity);
    if(originalUrl)URL.revokeObjectURL(originalUrl);
    originalUrl=URL.createObjectURL(original);
    analysis('before','Original',r.before,{name:clips.source.name,url:originalUrl,buffer:sourceBuffer});
    analysis('after','Transformed',r.after,{name:r.preset,url:link.href,buffer});
    $('mos').textContent=$('rate').textContent=$('reference').value=$('heard').value='';
    $('result').hidden=false;message();$('result').scrollIntoView({behavior:'smooth',block:'nearest'});
  }catch(e){handle(e)}
  finally{btn.disabled=false;btn.textContent='✦  Transform voice'}
};
async function evaluate(data){
  const result=await api('/evaluate/'+run,data);
  $('mos').textContent=result.count?'MOS '+result.mos+' / 5 · '+result.count+' ratings':'';
  $('rate').textContent=result.wer===null?'':result.wer+'%';
}
for(let score=1;score<=5;score++)button($('ratings'),score,()=>evaluate({score}));
$('wer').onclick=()=>evaluate({reference:$('reference').value,heard:$('heard').value}).catch(handle);
function library(data){
  $('count').textContent=data.samples.length;
  $('list').innerHTML='<p>'+data.samples.length+' / 30 recordings collected · '+data.samples.filter(s=>s[1]==='Urdu').length+' Urdu</p>';
  data.samples.forEach(([key,lang,speaker],i)=>{
    const row=document.createElement('div');row.className='sample';
    const title='#'+(data.samples.length-i)+' '+lang+' · '+speaker;
    row.innerHTML='<span>'+title+'</span>';
    for(const id of ['source','target'])button(row,id,async()=>{
      $('samples').close();
      if(id==='target')choose('AI Voice');
      await loadClip(id,await (await fetch('/sample/'+key)).blob(),title);
    });
    $('list').append(row);
  });
}
$('confirm').onclick=async()=>{
  try{
    library(await api('/save',{source:clips.source.file,language:$('language').value,speaker:$('speaker').value}));
    $('samples').close();message('Saved to your sample collection.');
  }catch(e){$('samples').close();handle(e)}
};
$('close').onclick=()=>$('samples').close();
$('library').onclick=()=>{$('collect').hidden=true;$('samples').showModal()};
$('save').onclick=()=>{$('collect').hidden=false;$('samples').showModal()};
$('demo').onclick=()=>fetch('/static/demo.wav').then(r=>r.blob()).then(b=>loadClip('source',b,'Demo speech')).catch(handle);
$('reset').onclick=()=>choose(selected);
input('source');input('target');
api('/studio').then(data=>{
  library(data);presets=data.presets;
  for(const [name,[color,shape]] of Object.entries(art)){
    const b=button($('presets'),name,()=>choose(name));
    b.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 64 64" stroke="#15151f" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="'+color+'">'+shape+'</svg>');
  }
  choose('Robot');
}).catch(handle);
