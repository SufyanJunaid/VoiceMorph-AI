// Static-site adapter. No visitor data is sent to a server.
const presetsWeb={Robot:[0,1,0],Chipmunk:[7,1.12,0],Monster:[-7,.88,0],Ghost:[2,.94,.48],
  Alien:[4,1,.12],Cartoon:[3,1.36,0],Custom:[0,1,0],'AI Voice':[0,1,0]};
const dbReady=new Promise((resolve,reject)=>{
  const req=indexedDB.open('VoiceMorph-AI',1);
  req.onupgradeneeded=()=>['samples','runs'].forEach(name=>req.result.createObjectStore(name,{keyPath:'id'}));
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
async function store(name,action,key){
  const db=await dbReady;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(name,action==='put'?'readwrite':'readonly');
    const req=tx.objectStore(name)[action](key);
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error);
  });
}
function wordError(a,b){
  const words=s=>s.toLowerCase().replace(/\p{P}/gu,' ').trim().split(/\s+/).filter(Boolean);
  a=words(a);b=words(b);
  if(!a.length||Math.max(a.length,b.length)>500)throw Error('Enter a reference sentence and use up to 500 words.');
  let row=Array.from({length:b.length+1},(_,i)=>i);
  a.forEach((s,i)=>{
    const prev=row;row=[i+1];
    b.forEach((t,j)=>row.push(Math.min(prev[j+1]+1,row[j]+1,prev[j]+(t!==s))));
  });
  return +(100*row.at(-1)/a.length).toFixed(2);
}
let worker;
async function processClip(d){
  const source=(await decode(d.source)).getChannelData(0);
  const target=d.target?(await decode(d.target)).getChannelData(0):null;
  worker??=new Worker('audio.js');
  return new Promise((resolve,reject)=>{
    worker.onmessage=({data})=>{
      if(data.progress)return message(data.progress);
      if(data.error)reject(Error(data.error));else resolve(data);
    };
    worker.onerror=e=>{worker.terminate();worker=null;reject(Error(e.message||'Audio worker failed. Reload and retry.'))};
    worker.postMessage({...d,source,target});
  });
}
function makeWave(samples){
  const buffer=context.createBuffer(1,samples.length,22050);
  buffer.copyToChannel(samples,0);
  return pcm(buffer);
}
async function browserApi(path,d){
  if(path==='/save'){
    await store('samples','put',{id:crypto.randomUUID(),...d,created:Date.now()});
  }
  if(path==='/studio'||path==='/save'){
    const rows=await store('samples','getAll');
    return {presets:presetsWeb,samples:rows.sort((a,b)=>b.created-a.created).map(s=>[s.id,s.language,s.speaker])};
  }
  if(path==='/transform'){
    const r=await processClip(d),id=crypto.randomUUID();
    const {preset,pitch,speed,echo}=d;
    await store('runs','put',{id,preset,pitch,speed,echo,input_f0:r.before.f0,output_f0:r.after.f0,
      processing_seconds:r.processing_seconds,similarity:r.similarity,wer:null,mos:null,count:0,sum:0});
    return {...r,id,preset,audio:makeWave(r.audio),original:makeWave(r.original)};
  }
  if(path.startsWith('/evaluate/')){
    const r=await store('runs','get',path.split('/').pop());
    if(d.score){r.sum+=d.score;r.mos=+(r.sum/++r.count).toFixed(2)}
    else r.wer=wordError(d.reference,d.heard);
    await store('runs','put',r);return r;
  }
}
document.querySelector('footer a').onclick=async e=>{
  e.preventDefault();
  const rows=await store('runs','getAll');
  if(!rows.length)return message('Transform a voice before exporting results.');
  const csv=[Object.keys(rows[0]),...rows.map(r=>Object.values(r))].map(row=>row.join(',')).join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='results.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
