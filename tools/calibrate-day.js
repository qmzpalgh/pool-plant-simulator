// Sets the per-bather chlorine demand (gb) so that, with the real post-closure controller settings (Sep 2025 - Dec 2026) and
// the November average bather profile, the model's daytime (9 am to 7 pm) mean output matches the logged daytime mean output
// across all post-closure regimes (weighted by sqrt(n)). Bisection on gb.
// Usage: node tools/calibrate-day.js [spa leisure lap] [--comp-on]
const C=require('./calibrate');
function logged(id,w){const r=C.D[id],days={};
  for(const x of r){if(x.t<w.from||x.t>w.to||x.t.getDay()===5||x.cl==null||x.cl<.1||x.cl>9.9||x.ucl==null)continue;
    const h=x.t.getHours();if(h<9||h>=19)continue;
    const k=x.t.getFullYear()+'-'+(x.t.getMonth()+1)+'-'+x.t.getDate();(days[k]??=[]).push(x)}
  const us=[];
  for(const a of Object.values(days)){if(a.length<90)continue;const u=C.cleanU(id,a,w.set);if(!u)continue;
    us.push({u:C.mean(u),c:C.mean(a.map(x=>x.cl)),s:C.sd(a.map(x=>x.cl))})}
  if(!us.length)return {n:0,u:NaN,c:NaN,s:NaN};
  return {n:us.length,u:C.med(us.map(x=>x.u)),c:C.med(us.map(x=>x.c)),s:C.med(us.map(x=>x.s))}}
function sim(id,p){const us=[],cs=[],ss=[];for(const s0 of [11,29,47]){const s=newState(p,s0),u1=[],c1=[],days=[attendanceDay(id,s0),attendanceDay(id,s0+1)];
  for(let i=0;i<48*3600/5;i++){if(i%12===0)s.b=days[Math.floor(i*5/86400)][(i/12)%1440];step(s,p);
    if(i>=24*3600/5){const h=(i*5/3600)%24;if(h>=9&&h<19&&i%60===0){u1.push(s.u);c1.push(s.probe)}}}
  us.push(C.mean(u1));cs.push(C.mean(c1));ss.push(C.sd(c1))}return {u:C.mean(us),c:C.mean(cs),s:C.mean(ss)}}
if(require.main===module)for(const id of process.argv.slice(2).filter(a=>!a.startsWith('--')).length?process.argv.slice(2).filter(a=>!a.startsWith('--')):['spa','leisure','lap']){
  const targs=C.REGIMES[id].map(w=>({w,t:logged(id,w)})).filter(x=>x.t.n>=5);
  const wSum=targs.reduce((a,x)=>a+Math.sqrt(x.t.n),0),totD=targs.reduce((a,x)=>a+x.t.n,0);
  console.log(`\n== ${id}: ${totD} clean post-closure days across ${targs.length} regime${targs.length>1?'s':''} (comp ${C.COMP})`);
  if(!totD){console.log("   Insufficient data for a fit");continue}
  const evalGb=gb=>{let err=0;const res=[];for(const {w,t} of targs){
    const r=sim(id,{...C.DEF[id],...w.set,mode:'p',comp:C.COMP,cldrift:0,phdrift:0,gb});res.push(r);err+=(Math.sqrt(t.n)/wSum)*(r.u-t.u)}return {err,res}};
  let lo=0,hi=40;for(let i=0;i<14;i++){const mid=(lo+hi)/2;if(evalGb(mid).err<0)lo=mid;else hi=mid}
  const gb=(lo+hi)/2,fin=evalGb(gb),cur=evalGb(C.DEF[id].gb);
  console.log(`   fitted gb ${gb.toFixed(1)} g/bather-h (current ${C.DEF[id].gb}):`);
  targs.forEach(({w,t},i)=>{const r=fin.res[i],q=cur.res[i];
    console.log(`   ${w.name} (${t.n} d): logged ${t.u.toFixed(1)}% / Cl ${t.c.toFixed(2)} (SD ${t.s.toFixed(2)})  |  fitted ${r.u.toFixed(1)}% / ${r.c.toFixed(2)} (SD ${r.s.toFixed(2)})  |  now ${q.u.toFixed(1)}% / ${q.c.toFixed(2)}`)});
}
