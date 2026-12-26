// Calibrates the plant to all post-closure controller logs (Sep 2025 - Dec 2026, after the 2025 closure and Aug 2025
// commissioning) by closed-loop behaviour at night (pools empty, no bather term): the real controller settings for each
// post-closure regime (recovered from the logs) are run in the simulator, and its mean level, swing size, cycle rate and
// mean output are matched simultaneously across regimes (weighted by sqrt(n), i.e. 1/SE).
// Usage: node tools/calibrate.js [spa leisure lap] [--comp-on] [--cap=leisure:1.40]
// Supply independently measured kg/h to pin a feeder instead of estimating it.
const {load}=require('./controller-data'),fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const defs=html.match(/(const COMMON=[\s\S]*?const DEF=[\s\S]*?\};)\s*\nconst META=/)[1];
vm.runInThisContext(core+'\n'+defs+'\nglobalThis.DEF=DEF;');
const POST_CLOSURE=f=>f.name>='2509'; // post-2025-closure normal operation (skips Aug 2025 commissioning)
// The logs so far predate the late-December 2026 spout change: 18 g/min and no basic load.
const fixedCap={spa:1.08};DEF.spa.basic=0;
for(const opt of process.argv.slice(2).filter(a=>a.startsWith('--cap='))){
  const match=opt.match(/^--cap=(spa|lap|leisure):([0-9.]+)$/);
  if(!match||!(Number(match[2])>0))throw Error('Expected --cap=pool:kg_per_hour');
  fixedCap[match[1]]=Number(match[2]);
}
for(const [id,rate] of Object.entries(fixedCap))DEF[id].cap=rate;
const before=process.argv.find(x=>x.startsWith('--before='));
const D=load(null,POST_CLOSURE);
if(before){
  const date=before.slice(9),cutoff=new Date(date+'T00:00:00');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(+cutoff))throw Error('Expected --before=YYYY-MM-DD');
  for(const pool in D)D[pool]=D[pool].filter(r=>r.t<cutoff);
  console.log('Fitting controller rows strictly before '+date+'. Historical defaults and attendance still come from the original fit.');
}
// The chlorine probe's pH compensation has been OFF on all three pools (confirmed by the plant operator), so the reading follows pH.
// --comp-on runs the same fit with it on, for comparison.
const COMP=process.argv.includes('--comp-on')?'on':'off';
// Every post-closure P-control settings regime (Cl and pH set points recovered from the logs by tools/settings-history.js)
const REGIMES={
  spa:[
    {name:'Xp10 SP4.0 (Sep25-Sep26)',from:new Date(2025,8,1),to:new Date(2026,8,22),set:{sp:4.0,xp:10,phsp:7.50,phxp:0.5}},
    {name:'Xp2.0 SP4.0 (Oct-Nov26)', from:new Date(2026,9,1),to:new Date(2026,10,3),set:{sp:4.0,xp:2.0,phsp:7.55,phxp:0.5}},
    {name:'Xp3.8 SP4.0 (Nov26)',     from:new Date(2026,10,5),to:new Date(2026,10,22),set:{sp:4.0,xp:3.8,phsp:7.55,phxp:0.5}},
    {name:'Xp6.0 SP4.2 (Nov-Dec26)', from:new Date(2026,10,27),to:new Date(2026,11,4),set:{sp:4.2,xp:6.0,phsp:7.55,phxp:0.5}}],
  leisure:[
    {name:'Xp1.0 SP2.5 (Sep25-Jul26)',from:new Date(2025,8,1),to:new Date(2026,6,27),set:{sp:2.5,xp:1.0,phsp:7.50,phxp:0.5}},
    {name:'Xp1.5 SP2.5 (Jul-Nov26)',  from:new Date(2026,6,29),to:new Date(2026,10,28),set:{sp:2.5,xp:1.5,phsp:7.50,phxp:0.5}},
    {name:'Xp3.0 SP2.5 (Nov-Dec26)',  from:new Date(2026,10,30),to:new Date(2026,11,4),set:{sp:2.5,xp:3.0,phsp:7.50,phxp:0.5}}],
  lap:[
    {name:'Xp1.0 SP2.5 (Sep25-Dec26)',from:new Date(2025,8,1),to:new Date(2026,11,4),set:{sp:2.5,xp:1.0,phsp:7.50,phxp:0.25}}]};
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length,sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(v=>(v-m)**2)))};
const med=a=>{const s=a.slice().sort((x,y)=>x-y);return s[Math.floor(s.length/2)]};
// statistics of one night (rows every 5 min): mean level, SD, mean output, and local maxima per hour (prominence 0.3 x set point/2.5)
function stats(cl,u,prom){let pk=0;for(let i=4;i<cl.length-4;i++){let m=true,lo=cl[i];for(let j=-4;j<=4;j++){if(cl[i+j]>cl[i])m=false;lo=Math.min(lo,cl[i+j])}if(m&&cl[i]-lo>prom)pk++}
  return {m:mean(cl),s:sd(cl),u:mean(u),pk:pk/(cl.length*5/60)}}
// Verifies a segment follows the regime's P-law (dropping the spa's ucl==cl logging fault, Oct 2025 - Oct 2026) and returns clean output %.
function cleanU(id,seg,set){
  const uPred=seg.map(x=>Math.max(0,Math.min(100,(set.sp-x.cl)/set.xp*100)));
  const isFault=x=>id==='spa'&&Math.abs(x.ucl-x.cl)<=0.001&&x.ucl>0;
  const nonFault=seg.map((x,j)=>({x,p:uPred[j]})).filter(z=>!isFault(z.x));
  if(nonFault.length<20)return null;
  if(med(nonFault.map(z=>Math.abs(z.x.ucl-z.p)))>2.0)return null;
  return seg.map((x,j)=>isFault(x)?uPred[j]:x.ucl);
}
function logNights(id,w){const r=D[id],out=[],hrs=id==='spa'?8:9,rows=hrs*12; // spa stops at 05:00 to skip the daily 05:30 ProCal acid wash
  for(let i=0;i<r.length-rows-2;i++){const t=r[i].t;if(t.getHours()!==21||t.getMinutes()>4||t<w.from||t>w.to||t.getDay()===5)continue; // Friday = super-chlorination
    const seg=r.slice(i,i+rows);if(seg.length<rows)continue;
    const durH=(seg[rows-1].t-seg[0].t)/3600e3;if(durH<hrs-0.5||durH>hrs+0.5)continue;
    if(seg.some(x=>x.cl==null||x.cl<0.1||x.cl>9.9||x.ucl==null))continue;
    const u=cleanU(id,seg,w.set);if(!u)continue;
    out.push(stats(seg.map(x=>x.cl),u,0.3*w.set.sp/2.5))}
  return out}
function simStats(p,seeds,hrs=9){const out=[];
  for(const s0 of seeds){const s=newState(p,s0);for(let i=0;i<8*3600/5;i++)step(s,p);
    const cl=[],u=[];for(let i=0;i<hrs*3600/5;i++){step(s,p);if(i%60===0){cl.push(s.probe);u.push(s.u)}}out.push(stats(cl,u,0.3*p.sp/2.5))}
  return {m:mean(out.map(o=>o.m)),s:mean(out.map(o=>o.s)),u:mean(out.map(o=>o.u)),pk:mean(out.map(o=>o.pk))}}
function targets(id){return REGIMES[id].map(w=>{const n=logNights(id,w);
  return {w,t:{n:n.length,m:med(n.map(x=>x.m)),s:med(n.map(x=>x.s)),u:med(n.map(x=>x.u)),pk:med(n.map(x=>x.pk))}}})}
const nm=(f,x0,sc,it)=>{const n=x0.length;let S=[x0.slice()];for(let i=0;i<n;i++){const x=x0.slice();x[i]+=sc[i];S.push(x)}let F=S.map(f);
  for(let k=0;k<it;k++){const o=F.map((_,i)=>i).sort((a,b)=>F[a]-F[b]);S=o.map(i=>S[i]);F=o.map(i=>F[i]);const c=S[0].map((_,j)=>S.slice(0,n).reduce((a,x)=>a+x[j],0)/n),mv=(a,b,t)=>a.map((v,j)=>v+t*(b[j]-v));
    const xr=mv(c,S[n],-1),fr=f(xr);if(fr<F[0]){const xe=mv(c,S[n],-2),fe=f(xe);if(fe<fr){S[n]=xe;F[n]=fe}else{S[n]=xr;F[n]=fr}}else if(fr<F[n-1]){S[n]=xr;F[n]=fr}else{const xc=fr<F[n]?mv(c,S[n],-.5):mv(c,S[n],.5),fc=f(xc);if(fc<Math.min(fr,F[n])){S[n]=xc;F[n]=fc}else for(let i=1;i<=n;i++){S[i]=mv(S[0],S[i],.5);F[i]=f(S[i])}}}
  const b=F.indexOf(Math.min(...F));return {x:S[b],f:F[b]}};
const LIM={cap:[.3,200],td:[1,35],lam:[.15,3],z0:[.01,4],k1:[.1,60]};
const clampv=(k,v)=>Math.min(LIM[k][1],Math.max(LIM[k][0],v));
function plantFrom(id,x,regSet){const b=DEF[id],lam=clampv('lam',Math.exp(x[2]));
  return {...b,...regSet,mode:'p',comp:COMP,cap:fixedCap[id]??clampv('cap',Math.exp(x[0])),td:clampv('td',Math.exp(x[1])),dis:b.dis*lam,mix:b.mix*lam,tp:b.tp*lam,z0:clampv('z0',Math.exp(x[3])),k1:clampv('k1',Math.exp(x[4])),cldrift:0,phdrift:0,var:15}}
function objOne(t,st,sp){const e=(a,b,w)=>((a-b)/w)**2;return e(st.m,t.m,0.15*sp)+e(st.s,t.s,0.15*t.s+0.05)+e(st.u,t.u,0.25*t.u+1)+e(st.pk,t.pk,0.25*t.pk+0.1)}
module.exports={DT,step,newState,POST_CLOSURE,COMP,D,REGIMES,cleanU,logNights,targets,simStats,plantFrom,objOne,DEF,nm,mean,sd,med};
if(require.main===module){
  const list=process.argv.slice(2).filter(a=>!a.startsWith('--')).length?process.argv.slice(2).filter(a=>!a.startsWith('--')):['spa','leisure','lap'];
  for(const id of list){
    const targs=targets(id).filter(x=>x.t.n>0),wSum=targs.reduce((a,x)=>a+Math.sqrt(x.t.n),0),totN=targs.reduce((a,x)=>a+x.t.n,0),hrs=id==='spa'?8:9;
    console.log(`\n== ${id}: ${totN} clean post-closure nights (${hrs}h window) across ${targs.length} regime${targs.length>1?'s':''} (comp ${COMP})`);
    if(!totN){console.log("   No clean nights for a fit");continue}
    console.log(fixedCap[id]?`   Fixed feeder rate ${fixedCap[id]} kg/h`:
      '   Feeder is an estimate only. Supply --cap='+id+':kg_per_hour to fix a measured rate.');
    if(!fixedCap[id]&&targs.length===1)console.log('   Four summary statistics cannot identify five parameters uniquely.');
    for(const {w,t} of targs){
      const d0=simStats({...DEF[id],...w.set,mode:'p',comp:COMP,cldrift:0,phdrift:0},[11,29],hrs);
      console.log(`   ${w.name} (${t.n} n): logged mean ${t.m.toFixed(2)}, SD ${t.s.toFixed(2)}, out ${t.u.toFixed(1)}%, pk/h ${t.pk.toFixed(2)}  |  now: ${d0.m.toFixed(2)}, ${d0.s.toFixed(2)}, ${d0.u.toFixed(1)}%, ${d0.pk.toFixed(2)}`);
    }
    const f=x=>{let c=0;for(const {w,t} of targs)c+=(Math.sqrt(t.n)/wSum)*objOne(t,simStats(plantFrom(id,x,w.set),[11,29],hrs),w.set.sp);return c};
    let best=null;const b=DEF[id];
    const starts=[[b.cap,b.td,1,b.z0,b.k1],[id==='spa'?1.08:2.5,10,.8,.3,15],[id==='spa'?1.5:4.0,6,1.2,.15,25],[id==='spa'?0.8:1.5,14,.5,.5,8],[id==='lap'?3.0:b.cap*.5,8,1,.05,5]];
    // Remove fixed dimensions from the search simplex.
    const offset=fixedCap[id]?1:0;
    const expand=x=>offset?[Math.log(fixedCap[id]),...x]:x;
    for(const st of starts){
      const r=nm(x=>f(expand(x)),st.slice(offset).map(Math.log),[.4,.4,.4,.6,.6].slice(offset),180);
      if(!best||r.f<best.f)best={...r,x:expand(r.x)};
    }
    const p=plantFrom(id,best.x,REGIMES[id][0].set);
    console.log(`   fit (cost ${best.f.toFixed(3)}): cap ${p.cap.toFixed(2)}, td ${p.td.toFixed(1)}, dis ${p.dis.toFixed(1)}, mix ${p.mix.toFixed(1)}, tp ${p.tp.toFixed(1)}, z0 ${p.z0.toFixed(2)}, k1 ${p.k1.toFixed(1)}`);
    for(const {w,t} of targs){const s=simStats(plantFrom(id,best.x,w.set),[11,29,47],hrs);
      console.log(`   fitted ${w.name}: mean ${s.m.toFixed(2)} (${t.m.toFixed(2)}), SD ${s.s.toFixed(2)} (${t.s.toFixed(2)}), out ${s.u.toFixed(1)}% (${t.u.toFixed(1)}%), pk/h ${s.pk.toFixed(2)} (${t.pk.toFixed(2)})`)}
  }
}
