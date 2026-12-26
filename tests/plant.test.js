// node --test tests/*.test.js
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const html=read('index.html');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const defs=html.slice(html.indexOf('const COMMON='),html.indexOf('const META='));
const model=new Function(core+'\n'+defs+'\nreturn {DEF,DT,step,newState,pwm,calibrateProbes,alarmSummary,'+
  'attendanceDay,BATHERS,testAttendance,challenge,evaluate,tunePool,VAL_VARIANTS,VAL_SEEDS,withSettings,enterable,settingsOf,T_MAX};')();
const {DEF,DT,step,newState}=model;
function advance(s,p,seconds){
  for(let t=0;t<seconds;t+=DT)step(s,p);
}

test('only a calibration changes the reference, water chemistry still affects the signal',()=>{
  const p={...DEF.spa,dil:0,mode:'manual',manual:0,z0:0,k1:0,co2:0,kout:0,cldrift:0,phdrift:0};
  const s=newState(p,11);
  p.phsp=7.45;
  advance(s,p,600);
  assert.equal(s.ph,7.55);
  assert.equal(s.probe,4);
  s.co2*=10**(-0.1);
  advance(s,p,1200);
  assert.ok(s.probe<3.6&&s.probe>3.4);
  assert.equal(s.C,4);
  model.calibrateProbes(s);
  assert.equal(s.clRefPh,s.ph);
  advance(s,p,1200);
  assert.ok(Math.abs(s.probe-4)<1e-6);
  p.comp='on';
  s.co2*=10**0.2;
  advance(s,p,1200);
  assert.ok(Math.abs(s.probe-4)<1e-6);
});

test('relay preserves requested seconds without exceeding the cycle',()=>{
  const s={clowed:0};
  const pulse=t=>model.pwm(s,'cl',t/60*100,60,5);
  assert.deepEqual([pulse(4),pulse(6)],[0,10]);
  assert.deepEqual([pulse(4),pulse(60),pulse(1)],[0,60,5]);
  assert.equal(s.clowed,0);
  assert.match(model.alarmSummary(0,482),/throughout/);
  assert.match(model.alarmSummary(1,482),/outside.*1 of 482/);
});

test('integer visits preserve hourly load, include empty intervals and vary by day',()=>{
  for(const [id,profile] of Object.entries(model.BATHERS)){
    const day=model.attendanceDay(id,11);
    assert.deepEqual(model.attendanceDay(id,11),day);
    profile.forEach((v,h)=>assert.equal(day.slice(60*h,60*(h+1)).reduce((x,y)=>x+y),Math.round(60*v)));
    assert.notDeepEqual(model.testAttendance(id,101,true),model.testAttendance(id,202,true));
  }
  const spa=model.attendanceDay('spa',11).slice(360,1260);
  assert.ok(spa.includes(0)&&spa.some(x=>x>=2));
});

test('maintenance replaces lost alkalinity through mixing and tracks makeup water',()=>{
  for(const maintain of ['daily','manual']){
    const p={...DEF.spa,maintain},s=newState(p,11);
    advance(s,p,7*86400);
    assert.ok(Math.abs(s.waterUsed-21)<1e-6);
    if(maintain==='daily')assert.ok(s.bicarbUsed>0&&s.alk*50>50);
    else assert.ok(s.bicarbUsed===0&&s.alk*50<40);
  }
});

test('validation interruptions end and give control back to the simulator',()=>{
  const p=DEF.spa,s=newState(p,11);
  model.challenge(s,'spa','sample',420);
  advance(s,p,600);
  assert.ok(s.probe<0.1);
  model.challenge(s,'spa','sample',435);
  advance(s,p,600);
  assert.ok(s.probe>0.1);
  model.challenge(s,'spa','stop',180);
  const before=s.dosed;
  advance(s,p,120);
  assert.equal(s.dosed,before);
  model.challenge(s,'spa','stop',300);
  assert.equal(s.stopped,false);
  model.challenge(s,'spa','wash',330);
  assert.ok(s.washPh<0);
  model.challenge(s,'spa','wash',340);
  assert.equal(s.washPh,0);
});

test('both current and tuned scores are for complete paired configurations',()=>{
  const p={...DEF.spa},t=model.tunePool('spa',p,true);
  assert.deepEqual(p,DEF.spa);
  const alt=model.withSettings(model.withSettings(p,'ph',t.phNoD.settings),'cl',t.clNoD.settings);
  assert.equal(alt.tv,0);assert.equal(alt.phtv,0);
  for(const [setup,ph,cl] of [[p,t.basePh,t.base],[t.final,t.ph,t.cl],[alt,t.phNoD,t.clNoD]]){
    for(const [loop,result] of [['ph',ph],['cl',cl]]){
      assert.equal(result.J,model.evaluate('spa',setup,loop).J);
      assert.equal(result.val,model.evaluate('spa',setup,loop,model.VAL_VARIANTS,model.VAL_SEEDS).J);
    }
  }
  assert.ok(t.cl.validation.per.some(r=>r.probeLo!==r.lo));
  assert.ok(t.cl.rob.worstMs>=t.cl.rob.Ms);
});

test('annual comparison targets, actual alarm thresholds and dilution are explicit',()=>{
  const text=execFileSync(process.execPath,['tools/year-ab.js','spa','--days','2','--years','1','--sweep','4,3.9'],{cwd:root,encoding:'utf8'});
  const targets=[...text.matchAll(/pH SP ([\d.]+)/g)];
  assert.equal(targets.length,5);
  assert.ok(targets.every(m=>+m[1]>=7.45&&+m[1]<=7.5));
  assert.match(text,/water h<3\.0/);
  assert.match(text,/water 6\.00 m³/);
  assert.match(text,/longest low/);
  assert.match(text,/shortfall/);
});

test('day replay retains controller faults and reports attendance coverage',()=>{
  const {replay}=require('../tools/replay-day');
  const start=new Date(2026,10,27);
  const counts=(t,missing)=>t.getHours()===7?2:missing;
  const rows=[{t:start,cl:0,ph:7.5},{t:new Date(2026,10,27,23,55),cl:8,ph:null},
    {t:new Date(2026,10,28),cl:3,ph:7.5}];
  const r=replay(model,DEF.spa,rows,counts,start);
  assert.equal(r.low,1);assert.equal(r.high,1);
  assert.equal(r.covered,60);assert.equal(r.batherHours,2);
  assert.equal(r.clRows,2);assert.equal(r.phRows,1);
  assert.throws(()=>replay(model,DEF.spa,rows,()=>null,start),/No head count/);
});

test('Tn and Tv are whole seconds within what the controller accepts',()=>{
  assert.equal(model.T_MAX,9999);
  assert.deepEqual(model.enterable({xp:4.6649,tn:15432.4,tv:12000}),{xp:4.66,tn:9999,tv:9999});
  assert.deepEqual(model.enterable({xp:0.001,tn:0,tv:2.9}),{xp:0.01,tn:0,tv:0});
  assert.equal(model.settingsOf('cl',{kp:10,ki:1e-4,kd:1e-3}).tn,9999); // an unwanted integral goes to the limit, not to off
  const t=model.tunePool('lap',{...DEF.lap},false);
  for(const s of [t.ph.settings,t.cl.settings,t.ph.textbook.settings,t.cl.textbook.settings])for(const v of [s.tn,s.tv])
    assert.ok(Number.isInteger(v)&&v>=0&&v<=9999);
  assert.equal(t.cl.settings.tn,9999);
  assert.equal(t.final.tn,t.cl.settings.tn);
});

test('only the HOCl share of a chlorine dose moves pH, and using it up undoes the rise',()=>{
  const p={...DEF.spa,dil:0,mode:'manual',manual:0,z0:0,k1:0,co2:0,kout:0,cldrift:0,phdrift:0,maintain:'manual'};
  const s=newState(p,1);s.mx=p.vol; // 1 mg/L
  advance(s,p,6*3600);
  assert.ok(Math.abs(s.C-5)<1e-6);
  // hand calculation: equilibrium of TA, total carbonate and total chlorine
  const pK1=6.58-0.0092*p.temp,K=p.temp+273.15,pKa=3000/K-10.0686+0.0253*K,o=(c,ph)=>c/70.9*(1-1/(1+10**(ph-pKa)));
  const b0=p.ta/50-o(4,7.55),ct=b0+b0/10**(7.55-pK1);let ph=7.55;
  for(let i=0;i<200;i++){const b=p.ta/50+1/70.9-o(5,ph);ph=0.5*ph+0.5*(pK1+Math.log10(b/(ct-b)))}
  assert.ok(Math.abs(s.ph-ph)<1e-3,`${s.ph} against ${ph}`);
  p.k1=20;advance(s,p,36000);const c=s.C;p.k1=0;
  const b=p.ta/50+(c-4)/70.9;
  assert.ok(Math.abs(s.alk-b)<1e-6);
});

test('the spa as run in late December sits near set point and stays above the low alarm',()=>{
  const p={...DEF.spa,cldrift:0,phdrift:0},s=newState(p,1);let empty=0,low=9;
  advance(s,p,6*3600);
  for(let i=0;i<360;i++){advance(s,p,60);empty+=s.probe/360}
  s.b=3;for(let i=0;i<20;i++){advance(s,p,60);low=Math.min(low,s.probe)}
  s.b=0;for(let i=0;i<60;i++){advance(s,p,60);low=Math.min(low,s.probe)}
  assert.ok(Math.abs(empty-4)<0.25);assert.ok(low>3);
});
