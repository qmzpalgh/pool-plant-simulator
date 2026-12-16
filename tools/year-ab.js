// Paired simulations use the same visits, feeder variation and sensor noise.
// node tools/year-ab.js [pool] [--days 365] [--years 3] [--real-probe] [--no-maintenance]
// [--variant 0-4] [--sweep 2.5,2.3] [--cl-price 5] [--co2-price 3] [--bicarb-price 0] [--water-price 0]
const fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const defs=html.match(/(const COMMON=[\s\S]*?const DEF=[\s\S]*?\};)\s*\nconst META=/)[1];
vm.runInThisContext(core+'\n'+defs+'\nObject.assign(globalThis,{DEF,DT,PROBE_SD,VAL_VARIANTS});');const ctx=globalThis;

const args=process.argv.slice(2);
const opt=(k,d)=>{const i=args.indexOf('--'+k);return i>=0?Number(args[i+1]):d};
const id=args.find(a=>Object.hasOwn(ctx.DEF,a))||'leisure';
if(args[0]&&!args[0].startsWith('--')&&!Object.hasOwn(ctx.DEF,args[0]))throw Error('Unknown pool');
const DAYS=opt('days',365),YEARS=opt('years',3),PCL=opt('cl-price',5.00),PCO2=opt('co2-price',3.00),CAL=opt('cal-days',7);
const PBIC=opt('bicarb-price',0),PWATER=opt('water-price',0);
const REAL_PROBE=args.includes('--real-probe');
const VAR=opt('variant',0),V=ctx.VAL_VARIANTS[VAR];
if(![DAYS,YEARS,CAL].every(n=>Number.isInteger(n)&&n>0)||!V||VAR>4)throw Error('Check days, years, cal-days and variant (0–4)');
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
const PROBE_SD=ctx.PROBE_SD;
function probeTrack(yearSeed){const r=ctx.mulberry32(yearSeed*104729+7),sd=PROBE_SD[id],rho=0.75,k=Math.sqrt(1-rho*rho);
  const cl=[],ph=[];let ec=0,ep=0;
  for(let d=0;d<DAYS;d++){ec=rho*ec+k*sd.cl*ctx.randnFrom(r);ep=rho*ep+k*sd.ph*ctx.randnFrom(r);
    cl.push(Math.max(-0.5,Math.min(0.5,ec)));ph.push(Math.max(-0.35,Math.min(0.35,ep)))}return {cl,ph}}
function attendance(yearSeed){const r=ctx.mulberry32(yearSeed*7919+1),f=[],k=WEEKEND[id],wd=7/(5+2*k);
  for(let d=0;d<DAYS;d++){const season=1+0.2*Math.cos(2*Math.PI*(d-15)/365),dw=(4+d)%7,dow=(dw===0||dw===6)?k*wd:wd;
    f.push(season*dow*Math.exp(0.28*ctx.randnFrom(r)-0.28*0.28/2))}return f}

function runYear(p,yearSeed){
  const f=attendance(yearSeed),pt=REAL_PROBE?probeTrack(yearSeed):null;
  const qP=REAL_PROBE?{...p,cldrift:0,phdrift:0}:p;
  const s=ctx.newState(qP,yearSeed),DT=ctx.DT,perDay=86400/DT;
  for(let i=0;i<4*3600/DT;i++)ctx.step(s,qP);
  const kg0=s.dosed,co20=s.co2used,water0=s.waterUsed;
  let n=0,sumC=0,sumPh=0,lo=0,hi=0,below2=0,below15=0,minC=Infinity,maxC=0,phOut=0;
  let lowRun=0,longest=0,deficit=0,probeLo=0,probeHi=0;
  const Cs=[];
  for(let d=0;d<DAYS;d++){
    if(REAL_PROBE){s.clErr=pt.cl[d];s.phErr=pt.ph[d]}
    else if(d%CAL===0)ctx.calibrateProbes(s);
    const visits=ctx.attendanceDay(id,yearSeed*10000+d,f[d]);
    for(let i=0;i<perDay;i++){
      if(i%12===0)s.b=visits[i/12];
      ctx.step(s,qP);
      if(i%12!==11)continue;
      n++;sumC+=s.C;sumPh+=s.ph;
      if(s.C<p.lo){
        lo++;lowRun++;longest=Math.max(longest,lowRun);deficit+=(p.lo-s.C)/60;
      }else lowRun=0;
      if(s.C>p.hi)hi++;
      if(s.probe<p.lo)probeLo++;
      if(s.probe>p.hi)probeHi++;
      if(s.C<2.0)below2++;
      if(s.C<1.5)below15++;
      minC=Math.min(minC,s.C);maxC=Math.max(maxC,s.C);
      if(Math.abs(s.ph-p.phsp)>0.2)phOut++;
      if(n%5===0)Cs.push(s.C);
    }
  }
  Cs.sort((a,b)=>a-b);const q=x=>Cs[Math.floor(x*(Cs.length-1))];
  return {kg:s.dosed-kg0,co2:(s.co2used-co20)*1.83/1000,water:s.waterUsed-water0,bicarb:s.bicarbUsed,
    meanC:sumC/n,p5:q(0.05),p95:q(0.95),lo,hi,probeLo,probeHi,longest,deficit,
    below2,below15,minC,maxC,meanPh:sumPh/n,phOut:phOut/n};
}

// The comparison band is a project constraint on targets. Actual pH can deviate.
const targetPH=x=>Math.max(7.45,Math.min(7.50,+x.toFixed(2)));
const cost=r=>r.kg*PCL+r.co2*PCO2+r.bicarb*PBIC+r.water*PWATER;
function noWorse(r,a){
  return r.lo<=a.lo&&r.longest<=a.longest&&r.deficit<=a.deficit&&r.hi<=a.hi;
}
function compare(){
  const maintain=args.includes('--no-maintenance')?'manual':'daily';
  const A={...base,phsp:targetPH(base.phsp),maintain};
  const tuned=ctx.tunePool(id,{...d0,phsp:A.phsp,maintain},false).final;
  const B={...tuned,k1:A.k1,z0:A.z0};
  const Bcl={...A,mode:'pid',xp:B.xp,tn:B.tn,tv:B.tv};
  const Bph={...A,phxp:B.phxp,phtn:B.phtn,phtv:B.phtv};
  console.log(`${id} / ${V.name} / ${DAYS} days x ${YEARS} runs / dilution ${A.dil}% per day / bicarb ${maintain}`);
  console.log(REAL_PROBE?'Synthetic correlated daily probe errors':`Probes recalibrated every ${CAL} days`);
  console.log(`Prices in $/kg: granules ${PCL}, CO2 ${PCO2}, bicarb ${PBIC}. Water ${PWATER} $/m³. Zero-priced items excluded.`);
  if(id!=='spa')console.log('Unverified feeder estimate. Costs depend on the measured delivery rate.');
  if(A.phsp!==base.phsp)console.log(`Historical target ${base.phsp} outside comparison band. All comparisons use pH targets 7.45–7.50, baseline ${A.phsp.toFixed(2)}.`);
  const simulate=(p,seed)=>{
    if(p.phsp<7.45||p.phsp>7.50)throw Error('pH target outside comparison band');
    return runYear(plant(p),seed);
  };
  const runs=p=>Array.from({length:YEARS},(_,i)=>simulate(p,1001+i));
  const ref=runs(A);
  const mean=(rs,fn)=>rs.reduce((sum,r)=>sum+fn(r),0)/rs.length;
  function report(name,p,rs=runs(p)){
    const avg=(k,n=2)=>mean(rs,r=>r[k]).toFixed(n);
    const hours=k=>(mean(rs,r=>r[k])/60).toFixed(2);
    const savings=rs.map((r,i)=>cost(ref[i])-cost(r));
    console.log(`\n${name} | Cl SP ${p.sp.toFixed(2)} / ${p.mode} Xp ${p.xp.toPrecision(3)}${p.mode==='pid'?` Tn ${Math.round(p.tn)}s Tv ${Math.round(p.tv)}s`:''} | pH SP ${p.phsp.toFixed(2)} Xp ${p.phxp.toPrecision(3)} Tn ${Math.round(p.phtn)}s Tv ${Math.round(p.phtv)}s`);
    console.log(`  granules ${avg('kg')} kg / CO2 ${avg('co2')} kg / bicarb ${avg('bicarb')} kg / water ${avg('water')} m³ / cost $${mean(rs,cost).toFixed(2)}`);
    console.log(`  mean FC ${avg('meanC')} (5–95% ${avg('p5')}–${avg('p95')}, worst range ${Math.min(...rs.map(r=>r.minC)).toFixed(2)}–${Math.max(...rs.map(r=>r.maxC)).toFixed(2)}) / mean pH ${avg('meanPh',3)} / pH off by >0.2 ${(100*mean(rs,r=>r.phOut)).toFixed(2)}%`);
    console.log(`  water h<${p.lo.toFixed(1)} ${hours('lo')} / h>${p.hi.toFixed(1)} ${hours('hi')} / h<1.5 ${hours('below15')} / h<2.0 ${hours('below2')} / probe low/high hours ${hours('probeLo')}/${hours('probeHi')}`);
    console.log(`  longest low ${Math.max(...rs.map(r=>r.longest))} min / mean cumulative shortfall ${avg('deficit',3)} mg·h/L`);
    if(rs!==ref)console.log(`  saving vs A in $ by run ${savings.map(x=>x.toFixed(2)).join(', ')} / mean $${mean(savings,x=>x).toFixed(2)} / ${rs.every((r,i)=>noWorse(r,ref[i]))?'no worse on tested exposure metrics':'worse on at least one exposure metric'}`);
  }
  report('A baseline',A,ref);
  // Estimate a matched mean pH on a separate run. Show the actual bounded target.
  const cA=simulate(A,999),cB=simulate(B,999);
  const B3={...B,phsp:targetPH(B.phsp+cA.meanPh-cB.meanPh)};
  if(args.includes('--sweep')){
    const sps=args[args.indexOf('--sweep')+1].split(',').map(Number);
    if(!sps.every(x=>Number.isFinite(x)&&x>0))throw Error('Use positive set points for --sweep');
    for(const [name,p] of [['baseline gains',A],['tuned gains',B3]])
      for(const sp of sps)report(name,{...p,sp});
    return;
  }
  report('B both tuned',B);
  report('B1 chlorine tuned only',Bcl);
  report('B2 pH tuned only',Bph);
  report('B3 bounded pH comparison',B3);
  // A percentile is only a starting guess. Test the actual combined settings.
  const c3=B3.phsp===B.phsp?cB:simulate(B3,999);
  const sp=+(B3.sp-Math.max(0,c3.p5-cA.p5)).toFixed(2);
  if(sp>0&&sp<B3.sp){
    const candidate={...B3,sp};
    if(noWorse(simulate(candidate,999),cA)){
      report('B4 lower target trial',candidate);
      return;
    }
  }
  console.log('B4 skipped. No lower target from the percentile estimate passed the separate exposure check.');
}
if(require.main===module)compare();
module.exports={runYear,noWorse,targetPH};
