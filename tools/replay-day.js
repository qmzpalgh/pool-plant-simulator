// Compare a full day of probe logs with the closed-loop model driven by recorded
// head counts. Keep faults in the comparison. No staff fields are displayed.
// node tools/replay-day.js spa 2026-11-27 [--sp=4.2 --xp=6 --phsp=7.55 --phxp=0.5]
function replay(model,p,rows,counts,start){
  const end=new Date(start);
  end.setDate(end.getDate()+1);
  const day=rows.filter(r=>r.t>=start&&r.t<end);
  if(!day.length)throw Error('No controller rows for this day');
  const s=model.newState(p,101);
  for(let i=0;i<4*3600;i+=model.DT)model.step(s,p);
  let covered=0,low=0,high=0,at=0,batherMinutes=0;
  const cl=[],ph=[];
  for(let t=+start;t<+end;t+=60000){
    const count=counts(new Date(t),null);
    if(count!=null)covered++;
    s.b=count??0;
    batherMinutes+=s.b;
    while(at<day.length&&+day[at].t<t+60000){
      const r=day[at++];
      if(r.cl!=null){
        cl.push(Math.abs(s.probe-r.cl));
        if(r.cl<p.lo)low++;
        if(r.cl>p.hi)high++;
      }
      if(r.ph!=null)ph.push(Math.abs(s.phProbe-r.ph));
    }
    for(let i=0;i<60;i+=model.DT)model.step(s,p);
  }
  if(!covered)throw Error('No head count coverage for this day');
  const average=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
  return {covered,batherHours:batherMinutes/60,low,high,clRows:cl.length,phRows:ph.length,
    clError:average(cl),phError:average(ph)};
}
module.exports={replay};
if(require.main===module){
  const [id,date,...options]=process.argv.slice(2);
  const start=new Date(date+'T00:00:00');
  if(!['spa','leisure','lap'].includes(id)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(+start))
    throw Error('Expected a pool and YYYY-MM-DD');
  const model=require('./calibrate');
  const regime=model.REGIMES[id].find(w=>start>=w.from&&start<=w.to);
  const p={...model.DEF[id],...regime?.set};
  for(const opt of options){
    if(opt.startsWith('--cap='+id+':'))continue; // already applied by calibrate.js
    const m=opt.match(/^--(sp|xp|phsp|phxp|clRefPh|gb|kout|jetAir|td|dis|mix|tp|z0|k1|abs)=([\d.]+)$/);
    if(!m||!(Number(m[2])>0))throw Error('Unknown or invalid replay option');
    p[m[1]]=Number(m[2]);
  }
  const counts=require('./controller-data').loadBathers()[id];
  const result=replay(model,p,model.D[id],counts,start);
  const fmt=x=>x==null?'no readings':x.toFixed(3);
  console.log(`${id} ${date} / ${regime?'historical regime':'app defaults, verify against logs'} plus any overrides`);
  console.log(`Cl SP ${p.sp}, Xp ${p.xp}, pH SP ${p.phsp}, Xp ${p.phxp}, reference pH ${p.clRefPh}, feeder ${p.cap} kg/h`);
  console.log(`${result.covered} minutes covered by head counts, ${result.batherHours.toFixed(1)} bather-hours. Uncovered minutes assume an empty pool.`);
  console.log(`Mean absolute probe errors including faults: Cl ${fmt(result.clError)} mg/L (${result.clRows} pairs), pH ${fmt(result.phError)} (${result.phRows} pairs)`);
  console.log(`Logged chlorine samples below / above alarm: ${result.low} / ${result.high}. The model uses its own controller and a four-hour warm-up.`);
}
