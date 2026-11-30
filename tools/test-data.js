// Reads the pool test exports (Pool Test Data/*.csv) and the bather-load export (Bather Data/*.csv),
// cleans them, and prints what they say about the probes, the chlorine levels and the bather numbers.
// Usage: node tools/test-data.js [--rows]   (--rows lists every cleaned leisure row and why any were moved or dropped)
// Staff names in the exports are never read or printed.
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..'),showRows=process.argv.includes('--rows');
function parseCSV(t){const rows=[];let row=[],c='',q=false;
  for(let i=0;i<t.length;i++){const ch=t[i];
    if(q){if(ch==='"'){if(t[i+1]==='"'){c+='"';i++}else q=false}else c+=ch}
    else if(ch==='"')q=true;else if(ch===','){row.push(c);c=''}
    else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&t[i+1]==='\n')i++;row.push(c);rows.push(row);row=[];c=''}else c+=ch}
  if(c||row.length){row.push(c);rows.push(row)}return rows}
const MON={Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};
function when(s){const m=s.match(/(\d+)-(\w+)-(\d+) (\d+):(\d+) (AM|PM)/);if(!m)return null;
  let h=+m[4]%12;if(m[6]==='PM')h+=12;return new Date(+m[3],MON[m[2]],+m[1],h,+m[5])}
const num=s=>{if(s==null||String(s).trim()==='')return null;const v=Number(s);return isFinite(v)?v:null};
// obvious keying slips: a missing decimal point (754 -> 7.54, 340 -> 3.40)
const fixPh=v=>v==null?null:v>100?v/100:v,fixCl=v=>v==null?null:v>30?v/100:v;

// ---------- tests ----------
const FILES={leisure:'LEISURE',main:'MAIN',spa:'SPA'};
// plant-room temperature says which pool a row really came from (several rows were logged under the wrong pool)
// Conservative: only clear cases move. Spa runs 36-39 °C, leisure 32-34, main 29-30.5. A temperature in a gap
// (30.5-32) stays with the pool it was logged under: a stalled sample flow also lets the plant-room reading drift.
const poolByTemp=(t,file)=>t==null||t<20?null:t>=35?'spa':(file==='main'&&t>=32)?'leisure':(file==='leisure'&&t<=30.3)?'main':null;
const tests=[];
for(const [pool,f] of Object.entries(FILES)){
  const file=fs.readdirSync(path.join(root,'Pool Test Data')).find(n=>n.startsWith(f+'_'));
  const r=parseCSV(fs.readFileSync(path.join(root,'Pool Test Data',file),'utf8')),h=r[0],ix=n=>h.indexOf(n);
  for(const x of r.slice(1)){const t=when(x[0]||'');if(!t)continue;
    let ph=fixPh(num(x[ix('pH')])),phP=fixPh(num(x[ix('pH Reading (Plant Room)')])),clP=num(x[ix('Chlorine Reading (Plant Room)')]);
    if(phP!=null&&clP!=null&&phP<5&&clP>6.5){const s=phP;phP=clP;clP=s}           // the two plant-room columns swapped
    let temp=num(x[ix('Temperature (Plant Room)')]);
    // a row of plant-room zeros is a blank form, not a reading (a lone 0 probe reading is kept: it may be a fault)
    if(phP===0){phP=null;if(temp===0||temp==null)clP=null}if(temp===0)temp=null;
    const to=poolByTemp(temp,pool)||pool;
    tests.push({t,file:pool,pool:to,moved:to!==pool,fc:fixCl(num(x[ix('Free Chlorine')])),
      tc:num(x[ix('Total Chlorine')]),cc:num(x[ix('Combined Chlorine')]),ph,phP,clP,temp,note:x[ix('Note')]||''})}
}
tests.sort((a,b)=>a.t-b.t);
// the same test logged twice (once under the wrong pool and once under the right one): same pool, same readings, within 40 min
for(let i=tests.length-1;i>0;i--)for(let j=i-1;j>=0&&tests[i].t-tests[j].t<40*60e3;j--){const a=tests[i],b=tests[j];
  if(a.pool===b.pool&&a.fc!=null&&a.fc===b.fc&&a.clP===b.clP){tests.splice(i,1);break}}
// "Trust but verify": when a result looks wrong, the duty manager retests straight away. A retest within an hour replaces
// the first test when the probe, read at the first test, sides with the retest by more than 0.5 mg/L. Without a probe
// reading to referee, both stay: the water really can change fast (shock dosing, a fault clearing).
const superseded=[];
for(let i=0;i<tests.length;i++){const a=tests[i];if(a.fc==null||a.clP==null)continue;
  const b=tests.slice(i+1).find(x=>x.pool===a.pool&&x.fc!=null&&x.t-a.t<=60*60e3);
  if(b&&Math.abs(b.fc-a.clP)+0.5<Math.abs(a.fc-a.clP)){superseded.push({a,b});a.fc0=a.fc;a.fc=null;a.tc=null}}

// ---------- bathers: leisure = Leisure Recreation + Leisure GOswim + Toddler (same body of water) ----------
const bfile=fs.readdirSync(path.join(root,'Bather Data')).find(n=>n.endsWith('.csv'));
const br=parseCSV(fs.readFileSync(path.join(root,'Bather Data',bfile),'utf8')),bh=br[0],bi=n=>bh.indexOf('Batherload Count - '+n);
const bathers=br.slice(1).map(x=>{const t=when(x[0]||'');const g=n=>num(x[bi(n)])||0;
  return t&&{t,leisure:g('Leisure - Recreation')+g('Leisure - GOswim')+g('Toddler'),
    main:g('Main - Recreation')+g('Main - Laps')+g('Main - GOswim')+g('Main - Aqua')+g('Main - Bookings'),spa:g('Spa')}}).filter(Boolean).sort((a,b)=>a.t-b.t);

// ---------- helpers ----------
const q=(a,p)=>{const s=a.slice().sort((x,y)=>x-y);if(!s.length)return NaN;const i=p*(s.length-1),lo=Math.floor(i);return s[lo]+(s[Math.ceil(i)]-s[lo])*(i-lo)};
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length,sd=a=>{const m=mean(a);return Math.sqrt(a.reduce((s,v)=>s+(v-m)**2,0)/(a.length-1))};
const f2=v=>v!=null&&isFinite(v)?v.toFixed(2):'-',p2=n=>String(n).padStart(2,'0'),ts=d=>`${p2(d.getDate())}-Nov ${p2(d.getHours())}:${p2(d.getMinutes())}`;
// robust spread: 1.4826 x median absolute deviation, which equals the SD for clean normal data but ignores outliers
const rsd=a=>{const m=q(a,.5);return 1.4826*q(a.map(v=>Math.abs(v-m)),.5)};
const ALARM={spa:[3.0,7.1],leisure:[1.0,5.4],main:[0.9,5.9]},SP={spa:4.2,leisure:2.5,main:2.5};

console.log(`tests ${tests[0].t.toDateString()} to ${tests.at(-1).t.toDateString()}; ${tests.filter(r=>r.moved).length} rows moved to another pool by plant-room temperature`);
for(const pool of ['leisure','main','spa']){
  const rows=tests.filter(r=>r.pool===pool),fcRows=rows.filter(r=>r.fc!=null);
  // a probe fault: the probe reads near zero (or far below) while the water has plenty of chlorine
  const fault=r=>r.clP!=null&&r.fc!=null&&r.fc>1.5&&r.clP<0.4*r.fc;
  const pairs=rows.filter(r=>r.fc!=null&&r.clP!=null&&!fault(r));
  const d=pairs.map(r=>r.clP-r.fc),fc=fcRows.map(r=>r.fc),[lo,hi]=ALARM[pool];
  console.log(`\n== ${pool}  (controller set point ${SP[pool]}, alarms ${lo} and ${hi})`);
  console.log(`  ${rows.length} rows, ${rows.filter(r=>r.moved).length} moved in from another pool's file`);
  const sup=superseded.filter(x=>x.a.pool===pool);
  console.log(`  replaced by a retest within the hour: ${sup.map(x=>`${ts(x.a.t)} ${f2(x.a.fc0)}->${f2(x.b.fc)}`).join(', ')||'none'}`);
  console.log(`  DPD free chlorine, ${fc.length} tests: mean ${f2(mean(fc))}, median ${f2(q(fc,.5))}, 5-95% ${f2(q(fc,.05))}-${f2(q(fc,.95))}, min ${f2(Math.min(...fc))}, max ${f2(Math.max(...fc))}`);
  console.log(`    below ${lo}: ${fc.filter(v=>v<lo).length} tests (${(100*fc.filter(v=>v<lo).length/fc.length).toFixed(1)}%), above ${hi}: ${fc.filter(v=>v>hi).length} (${(100*fc.filter(v=>v>hi).length/fc.length).toFixed(1)}%)`);
  console.log(`  probe minus DPD, ${pairs.length} pairs (faults left out): mean ${f2(mean(d))}, SD ${f2(sd(d))}, 5-95% ${f2(q(d,.05))} to ${f2(q(d,.95))}, |gap| > 0.5 in ${(100*d.filter(v=>Math.abs(v)>0.5).length/d.length).toFixed(0)}% of pairs`);
  const dm=q(d,.5),ds=rsd(d),keep=d.filter(v=>Math.abs(v-dm)<=3*ds);
  console.log(`    robust: median ${f2(dm)}, robust SD ${f2(ds)}; ${d.length-keep.length} pairs beyond 3 robust SD; without them mean ${f2(mean(keep))}, SD ${f2(sd(keep))}`);
  const rat=pairs.filter(r=>r.fc>0.5).map(r=>r.clP/r.fc);
  console.log(`    probe/DPD ratio median ${f2(q(rat,.5))} (25-75% ${f2(q(rat,.25))}-${f2(q(rat,.75))})`);
  // does the gap scale with level (a sensitivity error) or stay fixed (an offset)? robust line through the pairs (Theil-Sen)
  const sl=[];for(let i=0;i<pairs.length;i++)for(let j=i+1;j<pairs.length;j++){const dx=pairs[j].fc-pairs[i].fc;if(Math.abs(dx)>0.3)sl.push((pairs[j].clP-pairs[i].clP)/dx)}
  const b=q(sl,.5),a0=q(pairs.map(r=>r.clP-b*r.fc),.5);
  console.log(`    robust fit: probe = ${f2(a0)} + ${f2(b)} x DPD   (a perfect probe is 0 + 1.00 x DPD; slope well under 1 = the probe barely follows the water)`);
  console.log(`    probe mean ${f2(mean(pairs.map(r=>r.clP)))} vs DPD mean ${f2(mean(pairs.map(r=>r.fc)))} on the same tests; probe SD ${f2(sd(pairs.map(r=>r.clP)))}, DPD SD ${f2(sd(pairs.map(r=>r.fc)))}`);
  // How much of the gap is a drift that persists (calibration fixes that) versus test-to-test scatter (it doesn't)?
  // Persistent drift shows as consecutive gaps that agree with each other: lag-1 correlation, and a rolling 3-test median.
  const g=pairs.map(r=>r.clP-r.fc).filter(v=>Math.abs(v-dm)<=3*ds),gm=mean(g);
  let num1=0,den=0;for(let i=0;i<g.length;i++){den+=(g[i]-gm)**2;if(i)num1+=(g[i]-gm)*(g[i-1]-gm)}const r1=num1/den;
  const roll=g.map((v,i)=>q(g.slice(Math.max(0,i-1),i+2),.5)),slow=sd(roll),fast=sd(g.map((v,i)=>v-roll[i]));
  console.log(`    persistence: lag-1 correlation of the gap ${f2(r1)} (0 = pure scatter, near 1 = slow drift); slow part SD ${f2(slow)}, fast part SD ${f2(fast)}`);
  const byDay={};for(const r of pairs){const k=r.t.getDate();(byDay[k]=byDay[k]||[]).push(r.clP-r.fc)}
  console.log(`    daily median gap: ${Object.entries(byDay).map(([k,a])=>`${k}:${a.length>1?(q(a,.5)>=0?'+':'')+q(a,.5).toFixed(1):'.'}`).join(' ')}`);
  // retests: two DPD tests in the same pool within an hour, a rough upper bound on how repeatable a DPD test is
  const rt=[];for(let i=1;i<fcRows.length;i++){const a=fcRows[i-1],c=fcRows[i];if(c.t-a.t<=60*60e3)rt.push(`${ts(a.t).slice(7)} ${f2(a.fc)}->${f2(c.fc)}`)}
  console.log(`    DPD retests within 1 h: ${rt.join(', ')||'none'}`);
  const pp=rows.filter(r=>r.ph!=null&&r.phP!=null&&r.ph>6&&r.ph<9),dp=pp.map(r=>r.phP-r.ph);
  console.log(`  pH, ${pp.length} pairs: test kit mean ${f2(mean(pp.map(r=>r.ph)))} (5-95% ${f2(q(pp.map(r=>r.ph),.05))}-${f2(q(pp.map(r=>r.ph),.95))}), probe mean ${f2(mean(pp.map(r=>r.phP)))} (5-95% ${f2(q(pp.map(r=>r.phP),.05))}-${f2(q(pp.map(r=>r.phP),.95))}); probe minus kit mean ${f2(mean(dp))}, SD ${f2(sd(dp))}`);
  const cc=rows.filter(r=>r.fc!=null&&r.tc!=null).map(r=>r.tc-r.fc);
  console.log(`  combined chlorine (total - free), ${cc.length} tests: mean ${f2(mean(cc))}, 95% ${f2(q(cc,.95))}, negative (test noise) in ${cc.filter(v=>v<0).length}`);
  const F=rows.filter(fault);
  console.log(`  probe faults (probe < 40% of DPD with DPD > 1.5): ${F.length}`);
  for(const r of F)console.log(`    ${ts(r.t)}  DPD ${f2(r.fc)}  probe ${f2(r.clP)}  pH kit ${f2(r.ph)}  ${r.note.slice(0,70)}`);
  // what happens after a fault: the next tests
  for(const r of F){const nx=rows.filter(x=>x.t>r.t&&x.t-r.t<10*3600e3&&x.fc!=null).slice(0,3);
    if(nx.length)console.log(`      then: ${nx.map(x=>`${ts(x.t).slice(6)} DPD ${f2(x.fc)} probe ${f2(x.clP)}`).join(';  ')}`)}
  if(showRows&&pool==='leisure')for(const r of rows)console.log(`    ${ts(r.t)} ${r.moved?'(from '+r.file+')':''} FC ${f2(r.fc)} probe ${f2(r.clP)} pH ${f2(r.ph)}/${f2(r.phP)} T ${f2(r.temp)} ${fault(r)?'FAULT':''}`);
}

// ---------- bather load ----------
console.log(`\n== bathers (${bathers.length} counts, ${bathers[0].t.toDateString()} to ${bathers.at(-1).t.toDateString()}), leisure = recreation + GOswim + toddler`);
const byHour=Array.from({length:24},()=>[]);for(const b of bathers)byHour[b.t.getHours()].push(b.leisure);
console.log('  leisure, mean count by hour: '+byHour.map((a,h)=>a.length?`${h}h ${mean(a).toFixed(1)}`:null).filter(Boolean).join(', '));
console.log(`  leisure count: mean ${f2(mean(bathers.map(b=>b.leisure)))}, 95% ${f2(q(bathers.map(b=>b.leisure),.95))}, max ${Math.max(...bathers.map(b=>b.leisure))}`);
// bather-hours per day: each count held until the next count the same day (at most 1 h)
const days={};for(let i=0;i<bathers.length;i++){const b=bathers[i],n=bathers[i+1],k=b.t.toDateString();
  const dt=n&&n.t.toDateString()===k?Math.min(1,(n.t-b.t)/3600e3):0.5;days[k]=days[k]||{l:0,m:0,s:0};days[k].l+=b.leisure*dt;days[k].m+=b.main*dt;days[k].s+=b.spa*dt}
const dl=Object.values(days);
// Hourly profile for the model: mean count in each clock hour, over the days that had a count in that hour.
// An hour counted on under a quarter of the days is treated as closed (an odd late or early count).
const nDays=new Set(bathers.map(b=>b.t.toDateString())).size,prof={};
for(const k of ['leisure','main','spa']){const hrs=Array.from({length:24},()=>({d:new Set(),v:[]}));
  for(const b of bathers){const h=hrs[b.t.getHours()];h.d.add(b.t.toDateString());h.v.push(b[k])}
  prof[k]=hrs.map(h=>h.d.size>=nDays/4?+mean(h.v).toFixed(1):0);
  console.log(`  ${k} profile (for the model): [${prof[k].join(',')}]  days counted per hour: ${hrs.map(h=>h.d.size).join(',')}`)}
const we=dl.filter((d,i)=>{const day=new Date(Object.keys(days)[i]).getDay();return day===0||day===6}),wd=dl.filter((d,i)=>{const day=new Date(Object.keys(days)[i]).getDay();return day>0&&day<6});
for(const k of ['l','m','s'])console.log(`  ${k}: weekend/weekday bather-hours ratio ${(mean(we.map(d=>d[k]))/mean(wd.map(d=>d[k]))).toFixed(2)} (${we.length} weekend days, ${wd.length} weekdays), day-to-day scatter ${(sd(wd.map(d=>d[k]))/mean(wd.map(d=>d[k]))*100).toFixed(0)}% on weekdays`);
console.log(`  bather-hours per day, ${dl.length} days: leisure mean ${mean(dl.map(d=>d.l)).toFixed(0)} (range ${Math.min(...dl.map(d=>d.l)).toFixed(0)}-${Math.max(...dl.map(d=>d.l)).toFixed(0)}), main ${mean(dl.map(d=>d.m)).toFixed(0)}, spa ${mean(dl.map(d=>d.s)).toFixed(0)}`);
