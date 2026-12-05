// Fits the chlorine plant (feeder strength, lags, demand) to the controller logs.
// Method: the logs hold the controller's output % every 5 minutes, so the recorded output can be replayed into the model and
// the modelled probe compared with the logged probe. Each 12-hour segment starts 3 hours early, with the model fed the recorded
// outputs, so that dosing already in the pipe is in the model when scoring starts. Nelder-Mead finds the parameters
// that minimise the (robust) error. Bathers are the actual staff head counts, not the average day.
// Usage: node tools/identify.js [spa leisure lap] [--fit a,b,c]   (see PARAMS)
const {load,loadBathers}=require('./controller-data');
const fs=require('fs'),vm=require('vm'),path=require('path');
// pull DEF and DT from the page so there is one source of truth
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const ui=html.match(/const COMMON=[\s\S]*?const META/)[0].replace(/const META$/,'');
const ctx=vm.createContext({});vm.runInContext(core+'\n'+ui+'\nthis.DEF=DEF;',ctx);
const DEF=ctx.DEF;
const D=load(null,f=>f.name.startsWith('2611')),B=loadBathers();
const day0=new Date(2026,10,1);
// ---- the chlorine path, same equations as step() in index.html, driven by recorded output instead of a controller ----
const H=15; // identification step, s (the page uses 5 s; the shortest lag is 12 s, so 15 s is close and 3x quicker)
function simulate(p,rows,bath,i0,i1,warm){
  const nq=m=>Math.max(1,Math.round(m*60/H)),fq=new Array(nq(p.td)).fill(0),sq=new Array(nq(p.ts)).fill(rows[i0].cl);
  let fi=0,si=0,d1=0,d2=0,mx=0,C=rows[i0].cl,probe=rows[i0].cl;
  const t1=Math.max(.2,p.dis*.6)*60,t2=Math.max(.2,p.dis*.4)*60,tm=Math.max(.2,p.mix)*60,tp=Math.max(.2,p.tp)*60,out=[];
  for(let i=i0;i<=i1;i++){const u=rows[i].ucl==null?0:rows[i].ucl,b=bath(rows[i].t);
    for(let k=0;k<300/H;k++){
      const g=p.cap/3600*H*(u/100)*1000*p.avail/100;
      const arr=fq[fi];fq[fi]=g;fi=(fi+1)%fq.length;
      d1+=arr;let f=d1*H/t1;d1-=f;d2+=f;f=d2*H/t2;d2-=f;mx+=f;f=mx*H/tm;mx-=f;
      const demand=(p.z0+p.k1/100*C+b*p.gb/p.vol)*(C/(C+0.1))/3600*H;
      C=Math.max(0,C+f/p.vol-demand);
      const old=sq[si];sq[si]=C;si=(si+1)%sq.length;probe+=(old-probe)*H/tp}
    if(i>=i0+warm)out.push(probe)}
  return out}
// 12 h segments (3 h warm-up + 9 h scored) that don't contain a probe fault or a sensor range limit
const ok=r=>r.cl!=null&&r.cl>0.05&&r.cl<9.9&&r.ucl!=null;
function segments(rows){const seg=[],N=144,W=36;
  for(let i=0;i+N<rows.length;i+=N/2){let good=true;for(let j=i;j<=i+N;j++)if(!ok(rows[j])){good=false;break}if(good)seg.push([i,i+N])}return seg}
const huber=(e,d)=>Math.abs(e)<d?0.5*e*e:d*(Math.abs(e)-0.5*d);
function loss(p,rows,bath,seg){let s=0,n=0;for(const [a,b] of seg){const pred=simulate(p,rows,bath,a,b,36);for(let j=0;j<pred.length;j++){s+=huber(pred[j]-rows[a+36+j].cl,0.3);n++}}return s/n}
function nelder(f,x0,scale,iters){const n=x0.length;let S=[x0.slice()];for(let i=0;i<n;i++){const x=x0.slice();x[i]+=scale[i];S.push(x)}let F=S.map(f);
  for(let it=0;it<iters;it++){const idx=F.map((_,i)=>i).sort((a,b)=>F[a]-F[b]);S=idx.map(i=>S[i]);F=idx.map(i=>F[i]);
    const c=S[0].map((_,j)=>S.slice(0,n).reduce((a,x)=>a+x[j],0)/n),mv=(a,b,t)=>a.map((v,j)=>v+t*(b[j]-v));
    const xr=mv(c,S[n],-1),fr=f(xr);
    if(fr<F[0]){const xe=mv(c,S[n],-2),fe=f(xe);if(fe<fr){S[n]=xe;F[n]=fe}else{S[n]=xr;F[n]=fr}}
    else if(fr<F[n-1]){S[n]=xr;F[n]=fr}
    else{const xc=fr<F[n]?mv(c,S[n],-.5):mv(c,S[n],.5),fc=f(xc);if(fc<Math.min(fr,F[n])){S[n]=xc;F[n]=fc}else{for(let i=1;i<=n;i++){S[i]=mv(S[0],S[i],.5);F[i]=f(S[i])}}}}
  const b=F.indexOf(Math.min(...F));return {x:S[b],f:F[b]}}
module.exports={simulate,segments,loss,nelder,DEF,D,B,ok};
// ---- the pH path: acid (CO2) output replayed, with the chlorine path (also replayed) coupled in as in step() ----
const pK1=T=>6.58-0.0092*T,co2eq=T=>{const K=273.15+T;return 0.034*Math.exp(2400*(1/K-1/298.15))*0.00042*1000};
function simulatePh(p,rows,bath,i0,i1,warm){
  const nq=m=>Math.max(1,Math.round(m*60/H)),fq=new Array(nq(p.td)).fill(0),sq=new Array(nq(p.ts)).fill([rows[i0].cl,rows[i0].ph]);
  let fi=0,si=0,d1=0,d2=0,mx=0,C=rows[i0].cl,cmx=0,ph=rows[i0].ph,probe=ph,alk=p.ta/50,co2=alk/Math.pow(10,ph-pK1(p.temp));
  const t1=Math.max(.2,p.dis*.6)*60,t2=Math.max(.2,p.dis*.4)*60,tm=Math.max(.2,p.mix)*60,out=[];
  for(let i=i0;i<=i1;i++){const u=rows[i].ucl==null?0:rows[i].ucl,ua=rows[i].uph==null?0:Math.max(0,-rows[i].uph),b=bath(rows[i].t);
    for(let k=0;k<300/H;k++){
      const g=p.cap/3600*H*(u/100)*1000*p.avail/100;const arr=fq[fi];fq[fi]=g;fi=(fi+1)%fq.length;
      d1+=arr;let f=d1*H/t1;d1-=f;d2+=f;f=d2*H/t2;d2-=f;mx+=f;f=mx*H/tm;mx-=f;
      const clIn=f/p.vol,demand=(p.z0+p.k1/100*C+b*p.gb/p.vol)*(C/(C+0.1))/3600*H;C=Math.max(0,C+clIn-demand);
      const baseIn=clIn/70.9,acidOut=demand/70.9;alk=Math.max(0.05,alk+baseIn-acidOut);co2=co2-baseIn+acidOut;
      cmx+=p.co2/60*H*(ua/100)*p.abs/100/24.0;const fc=cmx*H/tm;cmx-=fc;co2+=fc/p.vol;
      co2-=p.kout/3600*H*(co2-co2eq(p.temp));co2=Math.max(1e-4,co2);ph=pK1(p.temp)+Math.log10(alk/co2);
      const old=sq[si];sq[si]=[C,ph];si=(si+1)%sq.length;probe+=(old[1]-probe)*H/30}
    if(i>=i0+warm)out.push(probe)}
  return out}
const okPh=r=>r.ph!=null&&r.ph>6.5&&r.uph!=null&&r.cl!=null&&r.cl>0.05&&r.cl<9.9&&r.ucl!=null;
function segmentsPh(rows){const seg=[],N=144;for(let i=0;i+N<rows.length;i+=N/2){let good=true;for(let j=i;j<=i+N;j++)if(!okPh(rows[j])){good=false;break}if(good)seg.push([i,i+N])}return seg}
function lossPh(p,rows,bath,seg){let s=0,n=0;for(const [a,b] of seg){const pred=simulatePh(p,rows,bath,a,b,36);for(let j=0;j<pred.length;j++){s+=huber((pred[j]-rows[a+36+j].ph)/0.05,1);n++}}return s/n}
const FITPH=[['abs',2,400],['ta',20,300],['kout',.01,8]];
function fitPh(id,clp,iters){const rows=D[id],bath=B[id],seg=segmentsPh(rows),base={...clp};
  const mk=x=>{const p={...base};FITPH.forEach(([k,lo,hi],i)=>p[k]=Math.min(hi,Math.max(lo,Math.exp(x[i]))));return p};
  const r=nelder(x=>lossPh(mk(x),rows,bath,seg),FITPH.map(([k])=>Math.log(base[k])),FITPH.map(()=>.5),iters);return {p:mk(r.x),f:r.f,f0:lossPh(base,rows,bath,seg),seg:seg.length}}
module.exports.fitPh=fitPh;
// parameters fitted, in order: [name, low, high]. All searched in log space so the search is scale-free.
const FIT=[['cap',.3,40],['td',1,45],['dis',.5,45],['mix',.5,90],['tp',.2,12],['z0',.01,6],['k1',.1,80],['gb',.1,40]];
const toP=(base,x)=>{const p={...base};FIT.forEach(([k,lo,hi],i)=>p[k]=Math.min(hi,Math.max(lo,Math.exp(x[i]))));return p};
const fromP=p=>FIT.map(([k])=>Math.log(p[k]));
function fit(id,starts,iters,verbose){const rows=D[id],bath=B[id],seg=segments(rows),base=DEF[id];let best=null;
  for(const st of starts){const r=nelder(x=>loss(toP(base,x),rows,bath,seg),fromP({...base,...st}),FIT.map(()=>.35),iters);
    if(verbose)console.log('  start',JSON.stringify(st),'-> loss',r.f.toFixed(5));if(!best||r.f<best.f)best=r}
  return {p:toP(base,best.x),f:best.f,seg:seg.length}}
module.exports.fit=fit;module.exports.FIT=FIT;module.exports.toP=toP;
if(require.main===module){
  const pools=process.argv.slice(2).filter(a=>!a.startsWith('--')),list=pools.length?pools:['spa','leisure','lap'];
  const STARTS=[{},{cap:5,td:14,dis:8,mix:5,tp:1,z0:.3,k1:30,gb:4},{cap:12,td:8,dis:4,mix:3,tp:.5,z0:1,k1:10,gb:8},{cap:3,td:20,dis:15,mix:15,tp:3,z0:.1,k1:50,gb:2}];
  for(const id of list){const rows=D[id],seg=segments(rows);
    console.log(`\n== ${id}: ${seg.length} usable 12 h segments; start loss ${loss(DEF[id],rows,B[id],seg).toFixed(5)}`);
    const r=fit(id,STARTS,500,true),p=r.p;
    console.log('fit loss',r.f.toFixed(5),JSON.stringify(Object.fromEntries(FIT.map(([k])=>[k,+p[k].toFixed(2)]))))}
}
