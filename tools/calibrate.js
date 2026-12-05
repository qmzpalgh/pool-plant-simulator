// Calibrates the plant to the controller logs by closed-loop behaviour at night (pools empty, no bather term): the real
// controller settings (recovered from the logs) are run in the simulator, and its mean level, swing size, cycle period and
// mean output are matched to the same statistics measured on the logged nights. Lags and feeder strength then come from
// the oscillation itself, which is a very sensitive test of dead time.
// Usage: node tools/calibrate.js [spa leisure lap]
const {load}=require('./controller-data'),fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const ui=html.match(/const COMMON=[\s\S]*?const META/)[0].replace(/const META$/,'');
const ctx=vm.createContext({Math});vm.runInContext(core+'\n'+ui+'\nthis.DEF=DEF;this.step=step;this.newState=newState;',ctx);
const {DEF,step,newState}=ctx,D=load(null,f=>f.name.startsWith('2611')); // November 2026 only
// The chlorine probe's pH compensation has been OFF on all three pools (confirmed by the plant operator), so the reading follows pH.
// --comp-on runs the same fit with it on, for comparison.
const COMP=process.argv.includes('--comp-on')?'on':'off';
// settings in force while each stretch was logged (recovered by tools/settings-from-logs.js)
const WIN={spa:{from:new Date(2026,10,5),to:new Date(2026,10,23),set:{sp:4,xp:3.8}},leisure:{from:new Date(2026,10,1),to:new Date(2026,10,29),set:{sp:2.5,xp:1.5}},lap:{from:new Date(2026,10,1),to:new Date(2026,10,30,23),set:{sp:2.5,xp:1}}};
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length,sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(v=>(v-m)**2)))};
// statistics of one night (rows every 5 min): mean level, SD, mean output, and local maxima per hour (prominence 0.3 x set point/2.5)
function stats(cl,u,prom){let pk=0;for(let i=4;i<cl.length-4;i++){let m=true,lo=cl[i];for(let j=-4;j<=4;j++){if(cl[i+j]>cl[i])m=false;lo=Math.min(lo,cl[i+j])}if(m&&cl[i]-lo>prom)pk++}
  return {m:mean(cl),s:sd(cl),u:mean(u),pk:pk/(cl.length*5/60)}}
function logNights(id){const r=D[id],w=WIN[id],out=[];
  for(let i=0;i<r.length-130;i++){const t=r[i].t;if(t.getHours()!==21||t.getMinutes()>4||t<w.from||t>w.to||t.getDay()===5)continue; // Friday nights are super-chlorination nights
    const seg=r.slice(i,i+108);// 9 h
    if(seg.some(x=>x.cl==null||x.cl<0.1||x.cl>9.9||x.ucl==null))continue;out.push(stats(seg.map(x=>x.cl),seg.map(x=>x.ucl),0.3*w.set.sp/2.5))}
  return out}
function simStats(id,p,seeds){const out=[];
  for(const sd of seeds){const s=newState(p,sd);for(let i=0;i<8*3600/5;i++)step(s,p);
    const cl=[],u=[];for(let i=0;i<9*3600/5;i++){step(s,p);if(i%60===0){cl.push(s.probe);u.push(s.u)}}out.push(stats(cl,u,0.3*p.sp/2.5))}
  return {m:mean(out.map(o=>o.m)),s:mean(out.map(o=>o.s)),u:mean(out.map(o=>o.u)),pk:mean(out.map(o=>o.pk))}}
function target(id){const n=logNights(id);const med=k=>{const a=n.map(x=>x[k]).sort((x,y)=>x-y);return a[Math.floor(a.length/2)]};return {n:n.length,m:med('m'),s:med('s'),u:med('u'),pk:med('pk')}}
const nm=(f,x0,sc,it)=>{const n=x0.length;let S=[x0.slice()];for(let i=0;i<n;i++){const x=x0.slice();x[i]+=sc[i];S.push(x)}let F=S.map(f);
  for(let k=0;k<it;k++){const o=F.map((_,i)=>i).sort((a,b)=>F[a]-F[b]);S=o.map(i=>S[i]);F=o.map(i=>F[i]);const c=S[0].map((_,j)=>S.slice(0,n).reduce((a,x)=>a+x[j],0)/n),mv=(a,b,t)=>a.map((v,j)=>v+t*(b[j]-v));
    const xr=mv(c,S[n],-1),fr=f(xr);if(fr<F[0]){const xe=mv(c,S[n],-2),fe=f(xe);if(fe<fr){S[n]=xe;F[n]=fe}else{S[n]=xr;F[n]=fr}}else if(fr<F[n-1]){S[n]=xr;F[n]=fr}else{const xc=fr<F[n]?mv(c,S[n],-.5):mv(c,S[n],.5),fc=f(xc);if(fc<Math.min(fr,F[n])){S[n]=xc;F[n]=fc}else for(let i=1;i<=n;i++){S[i]=mv(S[0],S[i],.5);F[i]=f(S[i])}}}
  const b=F.indexOf(Math.min(...F));return {x:S[b],f:F[b]}};
const LIM={cap:[.3,200],td:[1,35],lam:[.15,3],z0:[.01,4],k1:[.1,60]};
const clampv=(k,v)=>Math.min(LIM[k][1],Math.max(LIM[k][0],v));
function plantFrom(id,x){const b=DEF[id],lam=clampv('lam',Math.exp(x[2]));
  return {...b,...WIN[id].set,mode:'p',comp:COMP,cap:clampv('cap',Math.exp(x[0])),td:clampv('td',Math.exp(x[1])),dis:b.dis*lam,mix:b.mix*lam,tp:b.tp*lam,z0:clampv('z0',Math.exp(x[3])),k1:clampv('k1',Math.exp(x[4])),cldrift:0,var:15}}
function objective(t,st,sp){const e=(a,b,w)=>((a-b)/w)**2;return e(st.m,t.m,0.15*sp)+e(st.s,t.s,0.15*t.s+0.05)+e(st.u,t.u,0.25*t.u+1)+e(st.pk,t.pk,0.25*t.pk+0.1)}
module.exports={COMP,target,simStats,plantFrom,objective,DEF,WIN,nm};
if(require.main===module){
  const list=process.argv.slice(2).filter(a=>!a.startsWith('--')).length?process.argv.slice(2).filter(a=>!a.startsWith('--')):['spa','leisure','lap'];
  for(const id of list){const t=target(id);console.log(`\n== ${id}: ${t.n} clean nights. logged: mean ${t.m.toFixed(2)}, SD ${t.s.toFixed(2)}, mean output ${t.u.toFixed(1)}%, peaks/h ${t.pk.toFixed(2)}`);
    const d0=simStats(id,{...DEF[id],...WIN[id].set,mode:'p',comp:COMP,cldrift:0},[11,29]);console.log(`   model now: mean ${d0.m.toFixed(2)}, SD ${d0.s.toFixed(2)}, output ${d0.u.toFixed(1)}%, peaks/h ${d0.pk.toFixed(2)}`);
    let best=null;const b=DEF[id];
    for(const st of [[b.cap,b.td,1,b.z0,b.k1],[b.cap*2,12,.4,.5,20],[b.cap*.6,6,.7,.2,5],[b.cap*3,16,.3,1,30]]){
      const r=nm(x=>objective(t,simStats(id,plantFrom(id,x),[11,29]),WIN[id].set.sp),st.map(Math.log),[.4,.4,.4,.6,.6],160);if(!best||r.f<best.f)best=r}
    const p=plantFrom(id,best.x),s=simStats(id,p,[11,29,47]);
    console.log(`   fit (cost ${best.f.toFixed(2)}): cap ${p.cap.toFixed(2)}, td ${p.td.toFixed(1)}, dis ${p.dis.toFixed(1)}, mix ${p.mix.toFixed(1)}, tp ${p.tp.toFixed(1)}, z0 ${p.z0.toFixed(2)}, k1 ${p.k1.toFixed(1)}`);
    console.log(`   model: mean ${s.m.toFixed(2)}, SD ${s.s.toFixed(2)}, output ${s.u.toFixed(1)}%, peaks/h ${s.pk.toFixed(2)}`)}
}
