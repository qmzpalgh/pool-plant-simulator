// A/B test over a simulated year: current controller settings vs the tuned ones, for one pool.
// Both arms see exactly the same year: the same attendance, the same feeder variation and probe noise
// (common random numbers), and the same weekly probe calibrations. Only the controller settings differ.
// Usage: node tools/year-ab.js [pool] [--days 365] [--years 3] [--cl-price 5.00] [--co2-price 3.00] [--real-probe]
//   prices are $ per kg of granules and $ per kg of CO2. The defaults are placeholders: use your invoice prices.
//   --real-probe replaces the ideal 0.5%/day linear drift with an AR(1) daily probe error fitted to the 7-week
//   probe-vs-DPD slow-drift SDs from Pool_data_2019_onwards.xlsx (common random numbers across all arms).
const fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const defs=html.match(/(const COMMON=[\s\S]*?const DEF=[\s\S]*?\};)\s*\nconst META=/)[1];
vm.runInThisContext(core+'\n'+defs+'\nObject.assign(globalThis,{DEF,DT,BATHERS,VAL_VARIANTS});');const ctx=globalThis;

const args=process.argv.slice(2);
const opt=(k,d)=>{const i=args.indexOf('--'+k);return i>=0?Number(args[i+1]):d};
const id=args.find(a=>!a.startsWith('--')&&isNaN(Number(a)))||'leisure';
const DAYS=opt('days',365),YEARS=opt('years',3),PCL=opt('cl-price',5.00),PCO2=opt('co2-price',3.00),CAL=opt('cal-days',7);
const REAL_PROBE=args.includes('--real-probe');
const VAR=opt('variant',0),V=ctx.VAL_VARIANTS[VAR];
// settings are always tuned on the as-modelled plant; --variant n (1-4) runs the year on a different version of the plant
// --k1 n: share of chlorine loss that scales with the chlorine level (%/h). The background z0 is reduced to keep the
// total demand at the set point unchanged, so this tests "how much does use depend on level" and nothing else.
const K1=opt('k1',null),d0=ctx.DEF[id];
const base=K1==null?d0:{...d0,k1:K1,z0:Math.max(0,d0.z0-(K1-d0.k1)/100*d0.sp)},plant=p=>V.f(p);

// ---- the year's attendance: same for every arm ----
// Day 0 is 1 January (a Thursday). The hourly shape and weekend ratios are from 1,059 completed forms (19 Oct - 7 Dec 2026).
// Seasonal swing (+/-20%, busiest mid-January) is a guess, and Oct-Dec is assumed to be an average period.
const WEEKEND={spa:0.99,leisure:2.34,lap:0.74};
// Observed slow probe-vs-DPD error SDs (fractional Cl, absolute pH) from 7-week pHlozone water tests (~260 pairs/pool)
const PROBE_SD={spa:{cl:0.18,ph:0.10},leisure:{cl:0.19,ph:0.08},lap:{cl:0.22,ph:0.08}};
function probeTrack(yearSeed){const r=ctx.mulberry32(yearSeed*104729+7),sd=PROBE_SD[id],rho=0.75,k=Math.sqrt(1-rho*rho);
  const cl=[],ph=[];let ec=0,ep=0;
  for(let d=0;d<DAYS;d++){ec=rho*ec+k*sd.cl*ctx.randnFrom(r);ep=rho*ep+k*sd.ph*ctx.randnFrom(r);
    cl.push(Math.max(-0.5,Math.min(0.5,ec)));ph.push(Math.max(-0.35,Math.min(0.35,ep)))}return {cl,ph}}
function attendance(yearSeed){const r=ctx.mulberry32(yearSeed*7919+1),f=[],k=WEEKEND[id],wd=7/(5+2*k);
  for(let d=0;d<DAYS;d++){const season=1+0.2*Math.cos(2*Math.PI*(d-15)/365),dw=(4+d)%7,dow=(dw===0||dw===6)?k*wd:wd;
    f.push(season*dow*Math.exp(0.28*ctx.randnFrom(r)-0.28*0.28/2))}return f}

function runYear(p,yearSeed){
  const f=attendance(yearSeed),pt=REAL_PROBE?probeTrack(yearSeed):null,qP=REAL_PROBE?{...p,cldrift:0,phdrift:0,dil:0}:{...p,dil:0};
  const s=ctx.newState(qP,yearSeed),DT=ctx.DT,perDay=86400/DT;
  for(let i=0;i<4*3600/DT;i++)ctx.step(s,qP);           // warm-up, not counted
  const kg0=s.dosed,co20=s.co2used;let n=0,sumC=0,sumPh=0,lo=0,hi=0,below2=0,below15=0,minC=99,phOut=0;const Cs=[],daily=[];
  for(let d=0;d<DAYS;d++){
    if(REAL_PROBE){s.clErr=pt.cl[d];s.phErr=pt.ph[d]}
    else if(d%CAL===0){s.clErr=(qP.clcal||0)/100;s.phErr=qP.phcal||0}   // routine probe calibration, both arms alike
    const dk=s.dosed;
    for(let i=0;i<perDay;i++){
      if(i%12===0){const h=Math.floor(i*DT/3600);s.b=ctx.BATHERS[id][h]*f[d]}
      ctx.step(s,qP);
      if(i%12===11){n++;sumC+=s.C;sumPh+=s.ph;if(s.C<p.lo)lo++;if(s.C>p.hi)hi++;if(s.C<2.0)below2++;if(s.C<1.5)below15++;minC=Math.min(minC,s.C);if(Math.abs(s.ph-p.phsp)>0.2)phOut++;if(n%5===0)Cs.push(s.C)}
    }
    daily.push(s.dosed-dk);
  }
  Cs.sort((a,b)=>a-b);const q=x=>Cs[Math.floor(x*(Cs.length-1))];
  return {kg:s.dosed-kg0,co2:(s.co2used-co20)*1.83/1000,meanC:sumC/n,p5:q(0.05),p95:q(0.95),lo:lo/n,hi:hi/n,below2:below2/n,below15:below15/n,minC,meanPh:sumPh/n,phOut:phOut/n,daily}}

// ---- arms ----
const t0=Date.now();
const tuned=ctx.tunePool(id,d0,false);                   // always tuned on the plant as modelled, as you would in practice
const A=base;                                            // as set on the Dulcomarin now
const B={...tuned.final,k1:base.k1,z0:base.z0};          // tuned pH, then tuned chlorine
const Bcl={...base,mode:'pid',xp:B.xp,tn:B.tn,tv:B.tv};  // chlorine tuned, pH left as it is
const Bph={...base,phxp:B.phxp,phtn:B.phtn,phtv:B.phtv}; // pH tuned, chlorine left as it is
const desc=p=>`Cl ${p.mode==='pid'?'PID':'P'} Xp ${p.xp.toPrecision(3)}${p.mode==='pid'?` Tn ${Math.round(p.tn)}s Tv ${Math.round(p.tv)}s`:''} | pH Xp ${p.phxp.toPrecision(3)}${p.phtn>0?` Tn ${Math.round(p.phtn)}s`:''}${p.phtv>0?` Tv ${Math.round(p.phtv)}s`:''}`;
const arms=[['A  now',A],['B  both tuned',B],['B1 Cl tuned only',Bcl],['B2 pH tuned only',Bph]];
// Fairness checks, both on a calibration run (seed 999, not one of the reported years).
// B3: A's P-only pH loop settles above its set point, and lower pH strips more CO2. So B3 is "both tuned, with the pH set
//     point moved so the real pH averages what A's does": any CO2 difference left is down to tuning, not to where pH is held.
// B4: tighter chlorine control is what would let you lower the chlorine set point. B4 is "B3 with the Cl set point lowered
//     until its 5th-percentile FC is no lower than A's today": the same low-chlorine exposure as now, at a lower average.
const cA=runYear(plant(A),999),cB=runYear(plant(B),999);
const phB3=+(B.phsp+cA.meanPh-cB.meanPh).toFixed(2),spB4=+(B.sp-(cB.p5-cA.p5)).toFixed(2);
arms.push(['B3 pH matched',{...B,phsp:phB3}],['B4 + Cl SP '+spB4,{...B,phsp:phB3,sp:spB4}]);

// --sweep 2.5,2.3,...: chlorine set point sweep, current settings vs tuned (pH matched as in B3), one year each.
// Cost and saving are against A at its present set point. Hours are per year of real time below the line.
if(args.includes('--sweep')){
  const sps=args[args.indexOf('--sweep')+1].split(',').map(Number),hrs=x=>(x*24*DAYS).toFixed(0);
  const ref=runYear(plant(A),1001),refCost=ref.kg*PCL+ref.co2*PCO2;
  console.log(`${id} set point sweep (plant: ${V.name}${REAL_PROBE?', realistic probe drift':''}${K1==null?'':`, level-driven loss ${base.k1}%/h`}), ${DAYS} days, prices $${PCL}/kg granules, $${PCO2}/kg CO2`);
  console.log(`settings  SP    granules kg  CO2 kg   cost $   saving $   mean FC  FC 5%  FC min   h<1.0  h<1.5  h<2.0`);
  for(const [name,p] of [['now',A],['tuned',{...B,phsp:phB3}]])for(const sp of sps){
    const r=runYear(plant({...p,sp}),1001),c=r.kg*PCL+r.co2*PCO2;
    console.log(`${name.padEnd(8)} ${sp.toFixed(2)}  ${r.kg.toFixed(0).padStart(9)} ${r.co2.toFixed(0).padStart(8)} ${c.toFixed(0).padStart(8)} ${(refCost-c).toFixed(0).padStart(9)}    ${r.meanC.toFixed(2)}   ${r.p5.toFixed(2)}   ${r.minC.toFixed(2)}  ${hrs(r.lo).padStart(6)} ${hrs(r.below15).padStart(6)} ${hrs(r.below2).padStart(6)}`)}
  process.exit(0);
}
console.log(`${id} (plant: ${V.name}${REAL_PROBE?', realistic probe drift':''}${K1==null?'':`, level-driven loss ${base.k1}%/h, background ${base.z0.toFixed(3)} mg/L/h`}):${DAYS} days x ${YEARS} simulated years${REAL_PROBE?'':`, probes calibrated every ${CAL} days`}`);
for(const [n,p] of arms)console.log(`  ${n.padEnd(17)} ${desc(p)}`);

const cost=r=>r.kg*PCL+r.co2*PCO2;
const res={};for(const [n,p] of arms)res[n]=[];
for(let y=1;y<=YEARS;y++)for(const [n,p] of arms)res[n].push(runYear(plant(p),1000+y));
const mean=(a,k)=>a.reduce((s,r)=>s+(typeof k==='function'?k(r):r[k]),0)/a.length;
const pc=x=>(100*x).toFixed(2)+'%';
console.log(`\nper ${DAYS} days (mean of ${YEARS} runs)      granules kg   CO2 kg   cost $    mean FC  FC 5-95%     FC<${base.lo}  FC<2.0  FC>${base.hi}  mean pH  pH off >0.2`);
for(const [n] of arms){const a=res[n];
  console.log(`  ${n.padEnd(34)} ${mean(a,'kg').toFixed(0).padStart(8)} ${mean(a,'co2').toFixed(0).padStart(8)} ${mean(a,cost).toFixed(0).padStart(8)}   ${mean(a,'meanC').toFixed(2)}   ${mean(a,'p5').toFixed(2)}-${mean(a,'p95').toFixed(2)}   ${pc(mean(a,'lo')).padStart(6)} ${pc(mean(a,'below2')).padStart(7)} ${pc(mean(a,'hi')).padStart(6)}   ${mean(a,'meanPh').toFixed(3)}   ${pc(mean(a,'phOut'))}`)}
console.log(`\nsaving vs A per ${DAYS} days (positive = cheaper), each simulated year shown separately`);
for(const [n] of arms.slice(1)){const d=res[n].map((r,i)=>({cl:res['A  now'][i].kg-r.kg,co2:res['A  now'][i].co2-r.co2,$:cost(res['A  now'][i])-cost(r)}));
  console.log(`  ${n.padEnd(17)} granules ${d.map(x=>x.cl.toFixed(0)).join(', ')} kg   CO2 ${d.map(x=>x.co2.toFixed(0)).join(', ')} kg   $ ${d.map(x=>x.$.toFixed(0)).join(', ')}   (mean $${mean(d,'$').toFixed(0)}, ${(100*mean(d,'$')/mean(res['A  now'],cost)).toFixed(1)}% of A's bill)`)}
console.log(`\nprices used: granules $${PCL.toFixed(2)}/kg, CO2 $${PCO2.toFixed(2)}/kg   [${((Date.now()-t0)/1000).toFixed(0)} s]`);
