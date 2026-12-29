// Web Worker. Mono 22.05 kHz PCM throughout.
const sr=22050, pi=Math.PI;
function normalize(x){
  let peak=0;
  for(const n of x) peak=Math.max(peak,Math.abs(n));
  if(!(peak>1e-5))throw Error('No usable sound. Try a louder recording.');
  return x.map(v=>v*.94/peak);
}
function prepare(x){
  const mean=x.reduce((a,b)=>a+b,0)/x.length;
  x=normalize(x.map(n=>n-mean));
  let a=0,b=x.length;
  while(Math.abs(x[a])<.015)a++;
  while(Math.abs(x[b-1])<.015)b--;
  x=x.slice(Math.max(0,a-1102),b+1103);
  if(x.length<sr*.35)throw Error('Record a longer phrase.');
  return x;
}
// Change pitch by resampling, then restore duration using synchronized overlap-add.
function stretch(x,pitch,speed){
  if(!pitch&&speed===1)return x;
  const ratio=2**(pitch/12), hop=512, rate=speed/ratio;
  const y=new Float32Array(Math.round(x.length/ratio));
  for(let i=0;i<y.length;i++){
    const t=i*ratio,k=Math.floor(t);
    y[i]=x[k]+(t-k)*((x[k+1]??x[k])-x[k]);
  }
  const out=new Float32Array(Math.round(x.length/speed));
  out.set(y.subarray(0,hop*2));
  for(let i=hop;i<out.length;i+=hop){
    const pos=Math.round(i*rate);
    let best=-Infinity, start=Math.min(pos,y.length-2*hop);
    for(let k=Math.max(0,pos-260);k<=Math.min(y.length-hop*2,pos+260);k+=2){
      let xy=0,yy=1e-8;
      for(let j=0;j<hop&&i+j<out.length;j+=5){
        xy+=out[i+j]*y[k+j];yy+=y[k+j]**2;
      }
      const score=xy/Math.sqrt(yy);
      if(score>best){best=score;start=k}
    }
    for(let j=0;j<2*hop&&i+j<out.length;j++){
      const w=j<hop?.5-.5*Math.cos(pi*j/hop):1;
      out[i+j]=out[i+j]*(1-w)+y[start+j]*w;
    }
  }
  return out;
}
function effects(x,d){
  x=stretch(x,+d.pitch,+d.speed);
  let low=0,high=0;
  if(d.preset==='Ghost'){
    const mix=new Float32Array(x.length+sr);mix.set(x);
    for(const delay of [661,937,1223,1699,2017]){
      const line=new Float32Array(delay);
      for(let i=0;i<mix.length;i++){
        const k=i%delay;
        mix[i]+=.15*line[k];line[k]=(x[i]||0)+.70*line[k];
      }
    }
    x=mix;
  }
  for(let i=0;i<x.length;i++){
    const t=i/sr;
    if(d.preset==='Robot')x[i]=Math.tanh(2*x[i])*(.28+.85*Math.sin(2*pi*67*t));
    if(d.preset==='Monster')x[i]=Math.tanh(2.7*x[i])*(1+.2*Math.sin(53*t));
    if(d.preset==='Alien'){
      low+=.065*(x[i]-low);high+=.73*(x[i]-low-high);
      x[i]=high*(.6+.65*Math.sin(900*t+8*Math.sin(35*t)));
    }
  }
  if(+d.echo){
    const delay=Math.floor(.235*sr), mix=new Float32Array(x.length+3*delay);
    for(let k=0;k<=3;k++)for(let i=0;i<x.length;i++)mix[i+k*delay]+=x[i]*d.echo**k;
    x=mix;
  }
  return normalize(x);
}
function spectrum(x,offset,n){
  const real=new Float32Array(n),imag=new Float32Array(n);
  for(let i=0,j=0;i<n;i++){
    let p=Math.abs(i+offset);
    if(p>=x.length)p=2*x.length-2-p;
    real[j]=x[p]*(.5-.5*Math.cos(2*pi*i/n));
    let bit=n>>1;
    while(bit&&(j&bit)){j^=bit;bit>>=1}
    j^=bit;
  }
  for(let width=2;width<=n;width*=2){
    for(let i=0;i<width/2;i++){
      const c=Math.cos(-2*pi*i/width),s=Math.sin(-2*pi*i/width);
      for(let j=i;j<n;j+=width){
        const k=j+width/2,r=c*real[k]-s*imag[k],v=c*imag[k]+s*real[k];
        real[k]=real[j]-r;imag[k]=imag[j]-v;
        real[j]+=r;imag[j]+=v;
      }
    }
  }
  return real.subarray(0,n/2+1).map((v,i)=>Math.sqrt(v*v+imag[i]**2+1e-6));
}
function analyze(x){
  const pitches=[];
  // YIN cumulative mean normalized difference avoids picking short lags
  // from the broad zero-lag peak of low-pitched voices.
  const diff=new Float32Array(492);
  for(let i=0;i+1516<x.length;i+=882){
    let sum=0,lag=0,energy=0;
    for(let j=0;j<1024;j+=3)energy+=x[i+j]**2;
    if(energy<.25)continue;
    for(let k=1;k<492;k++){
      let dist=0;
      for(let j=0;j<1024;j+=3)dist+=(x[i+j]-x[i+j+k])**2;
      sum+=dist;
      diff[k]=k*dist/(sum+1e-12);
      if(k>25&&diff[k-1]<.28&&diff[k-1]<diff[k-2]&&diff[k-1]<=diff[k]){
        lag=k-1;break;
      }
    }
    if(lag)pitches.push(sr/lag);
  }
  pitches.sort((a,b)=>a-b);
  const columns=Array.from({length:400},(_,i)=>spectrum(x,Math.floor(i*(x.length-512)/399),512).slice(0,186));
  const peak=Math.max(...columns.map(col=>Math.max(...col)));
  return {seconds:+(x.length/sr).toFixed(2),f0:+pitches[pitches.length>>1]?.toFixed(1)||null,
    spectrum:columns.map(col=>Uint8ClampedArray.from(col,v=>255*(1+20*Math.log10(v/peak)/72)))};
}
let models;
async function init(){
  importScripts('ort.wasm.min.js');
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths={
    mjs:new URL('runtime.js',location.href).href,
    wasm:new URL('ort-wasm-simd-threaded.wasm',location.href).href
  };
  const options={executionProviders:['wasm']};
  const encoder=await ort.InferenceSession.create('speaker.onnx',options);
  const parts=await Promise.all([0,1,2].map(async i=>{
    const r=await fetch('voice-'+i+'.bin');
    if(!r.ok)throw Error('AI download failed. Check the connection and try again.');
    return r.arrayBuffer();
  }));
  const bytes=new Uint8Array(await new Blob(parts).arrayBuffer());
  const decoder=await ort.InferenceSession.create(bytes,options);
  return {encoder,decoder};
}
function frames(x,transpose){
  const n=Math.floor(x.length/256),data=new Float32Array(513*n);
  for(let i=0;i<n;i++){
    const col=spectrum(x,i*256-384,1024);
    if(transpose)for(let k=0;k<513;k++)data[k*n+i]=col[k];
    else data.set(col,i*513);
  }
  return new ort.Tensor('float32',data,transpose?[1,513,n]:[1,n,513]);
}
async function speaker(x){
  const {embedding}=await models.encoder.run({spec:frames(x,false)});
  return new ort.Tensor('float32',embedding.data,[1,256,1]);
}
async function convert(x,ref){
  if(ref.length<2*sr)throw Error('Use at least two seconds of reference speech.');
  if(!models){
    postMessage({progress:'Loading OpenVoice V2 on this device (about 144 MB on first use)…'});
    models=await init();
  }
  const source=await speaker(x),target=await speaker(ref);
  const result=new Float32Array(Math.floor(x.length/256)*256);
  const step=256*256,pad=256*24;
  for(let i=0;i<result.length;i+=step){
    postMessage({progress:'Converting voice on this device… '+Math.round(100*i/result.length)+'%'});
    const start=Math.max(0,i-pad);
    const {wave}=await models.decoder.run({spec:frames(x.subarray(start,i+step+pad),true),source,target});
    result.set(wave.data.subarray(i-start,i-start+step),i);
  }
  return [result,target.data];
}
function cosine(a,b){
  const dot=(x,y)=>x.reduce((s,v,i)=>s+v*y[i],0);
  return +(dot(a,b)/Math.sqrt(dot(a,a)*dot(b,b))).toFixed(4);
}
onmessage=async({data:d})=>{
  try{
    const time=performance.now(),original=prepare(d.source);
    let x=original,target;
    if(d.preset==='AI Voice'){
      if(d.consent!=='yes')throw Error('Please confirm permission.');
      [x,target]=await convert(x,prepare(d.target));
    }
    const audio=effects(x,d),processing_seconds=+((performance.now()-time)/1000).toFixed(3);
    const similarity=target?cosine((await speaker(audio)).data,target):null;
    postMessage({original,audio,processing_seconds,similarity,before:analyze(original),after:analyze(audio)});
  }catch(err){postMessage({error:err.message||String(err)})}
};
