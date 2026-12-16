// pH calibration against all post-closure logs (Sep 2025 - Dec 2026): at night, with the real pH settings (P control, set
// points and Xp from the logs), match the model's mean pH, mean acid output and pH swing (SD) to the logged nights by fitting
// how much CO2 reaches the water (abs) and the CO2 loss to air (kout). Matching pH SD alongside mean pH and acid output breaks
// the trade-off between abs and kout. Usage: node tools/calibrate-ph.js [spa leisure lap] [--comp-on]
const C=require('./calibrate');
const PH_REGS={
  spa:[
    {name:'SP7.50 Xp0.5 (Sep25-Sep26)',from:new Date(2025,8,1),to:new Date(2026,8,28),set:{phsp:7.50,phxp:0.5,sp:4.0,xp:10}},
    {name:'SP7.55 Xp0.5 (Oct-Dec26)',  from:new Date(2026,9,1),to:new Date(2026,11,4),set:{phsp:7.55,phxp:0.5,sp:4.0,xp:3.8}}],
  leisure:[
    {name:'SP7.50 Xp0.5 (Sep25-Dec26)',from:new Date(2025,8,1),to:new Date(2026,11,4),set:{phsp:7.50,phxp:0.5,sp:2.5,xp:1.0}}],
  lap:[
    {name:'SP7.50 Xp0.25 (Sep25-Dec26)',from:new Date(2025,8,1),to:new Date(2026,11,4),set:{phsp:7.50,phxp:0.25,sp:2.5,xp:1.0}}]};
function logged(id,w){const r=C.D[id],o=[],hrs=id==='spa'?8:9,rows=hrs*12; // spa stops at 05:00 to skip the daily 05:30 ProCal acid wash
  for(let i=0;i<r.length-rows-2;i++){const t=r[i].t;if(t.getHours()!==21||t.getMinutes()>4||t<w.from||t>w.to||t.getDay()===5)continue; // Friday = super-chlorination
    const s=r.slice(i,i+rows);if(s.length<rows)continue;
    const durH=(s[rows-1].t-s[0].t)/3600e3;if(durH<hrs-0.5||durH>hrs+0.5)continue;
    if(s.some(x=>x.ph==null||x.ph<6.5||x.ph>8.5||x.uph==null))continue;
    const errs=s.map(x=>Math.abs(-x.uph-Math.max(0,Math.min(100,(x.ph-w.set.phsp)/w.set.phxp*100))));
    if(C.med(errs)>3.0)continue;
    o.push({m:C.mean(s.map(x=>x.ph)),u:C.mean(s.map(x=>-x.uph)),s:C.sd(s.map(x=>x.ph))})}
  return {n:o.length,m:C.med(o.map(x=>x.m)),u:C.med(o.map(x=>x.u)),s:C.med(o.map(x=>x.s))}}
function sim(p,hrs=9){const m=[],u=[],sv=[];for(const s0 of [11,29]){const s=newState(p,s0);for(let i=0;i<10*3600/5;i++)step(s,p);
  const ph=[],us=[];for(let i=0;i<hrs*3600/5;i++){step(s,p);if(i%60===0){ph.push(s.phProbe);us.push(s.u2)}}
  m.push(C.mean(ph));u.push(C.mean(us));sv.push(C.sd(ph))}
  return {m:C.mean(m),u:C.mean(u),s:C.mean(sv)}}
for(const id of process.argv.slice(2).filter(a=>!a.startsWith('--')).length?process.argv.slice(2).filter(a=>!a.startsWith('--')):['spa','leisure','lap']){
  const targs=PH_REGS[id].map(w=>({w,t:logged(id,w)})).filter(x=>x.t.n>0),wSum=targs.reduce((a,x)=>a+Math.sqrt(x.t.n),0),totN=targs.reduce((a,x)=>a+x.t.n,0),hrs=id==='spa'?8:9;
  console.log(`\n== ${id}: ${totN} clean post-closure nights (${hrs}h window, comp ${C.COMP})`);
  if(!totN){console.log("   No clean nights for a fit");continue}
  for(const {w,t} of targs){
    const r0=sim({...C.DEF[id],...w.set,mode:'p',comp:C.COMP,cldrift:0,phdrift:0},hrs);
    console.log(`   ${w.name} (${t.n} n): logged pH ${t.m.toFixed(3)}, acid ${t.u.toFixed(1)}%, SD ${t.s.toFixed(3)}  |  now: ${r0.m.toFixed(3)}, ${r0.u.toFixed(1)}%, ${r0.s.toFixed(3)}`);
  }
  let best=null;
  // Inline CO2 diffusers realistically dissolve 30-100%; lower values (<30%) let cal-hypo dosing overpower the solenoid under probe drift.
  for(const abs of [30,35,40,50,60,70,85,100])for(const kout of [.02,.03,.04,.06,.08,.1,.15,.2,.25,.3,.35,.4,.6,.8,1.2,1.8]){
    let c=0;const rs=[];
    for(const {w,t} of targs){
      const r=sim({...C.DEF[id],...w.set,mode:'p',comp:C.COMP,cldrift:0,phdrift:0,abs,kout},hrs);rs.push(r);
      c+=(Math.sqrt(t.n)/wSum)*(((r.m-t.m)/0.02)**2+((r.u-t.u)/(0.15*t.u+1))**2+0.5*((r.s-t.s)/(0.25*t.s+0.005))**2);
    }
    if(!best||c<best.c)best={c,abs,kout,rs};
  }
  console.log(`   best abs ${best.abs}, kout ${best.kout} (cost ${best.c.toFixed(2)}):`);
  targs.forEach(({w,t},i)=>console.log(`   fitted ${w.name}: pH ${best.rs[i].m.toFixed(3)} (${t.m.toFixed(3)}), acid ${best.rs[i].u.toFixed(1)}% (${t.u.toFixed(1)}%), SD ${best.rs[i].s.toFixed(3)} (${t.s.toFixed(3)})`));
}
