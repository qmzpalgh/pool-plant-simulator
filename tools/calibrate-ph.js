// pH calibration against the logs: at night, with the real pH settings (P control, set points and Xp from the logs), match the
// model's mean pH and mean acid output to the logged nights by fitting how much CO2 reaches the water (abs) and the CO2 loss
// to air (kout). Usage: node tools/calibrate-ph.js [spa leisure lap]
const C=require('./calibrate'),{load}=require('./controller-data'),fs=require('fs'),vm=require('vm'),path=require('path');
const D=load(null,f=>f.name.startsWith('2611')),html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const ctx=vm.createContext({Math});vm.runInContext(core+'\nthis.step=step;this.newState=newState;',ctx);
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function logged(id){const w=C.WIN[id],o=[];for(let i=0;i<D[id].length-110;i++){const t=D[id][i].t;if(t.getHours()!==21||t.getMinutes()>4||t<w.from||t>w.to||t.getDay()===5)continue; // Friday = super-chlorination night
  const s=D[id].slice(i,i+108);if(s.some(x=>x.ph==null||x.ph<6.5||x.uph==null))continue;o.push({m:mean(s.map(x=>x.ph)),u:mean(s.map(x=>-x.uph))})}
  o.sort((a,b)=>a.u-b.u);return {n:o.length,m:o[o.length>>1].m,u:o[o.length>>1].u}}
function sim(id,p){const m=[],u=[];for(const sd of [11,29]){const s=ctx.newState(p,sd);for(let i=0;i<10*3600/5;i++)ctx.step(s,p);
  for(let i=0;i<9*3600/5;i++){ctx.step(s,p);if(i%60===0){m.push(s.phProbe);u.push(s.u2)}}}return {m:mean(m),u:mean(u)}}
for(const id of process.argv.slice(2).filter(a=>!a.startsWith('--')).length?process.argv.slice(2).filter(a=>!a.startsWith('--')):['spa','leisure','lap']){const t=logged(id),b={...C.DEF[id],...C.WIN[id].set,mode:'p',comp:C.COMP,cldrift:0,phdrift:0};
  console.log(`\n== ${id}: ${t.n} nights, logged pH ${t.m.toFixed(2)}, acid output ${t.u.toFixed(1)}% (set point ${b.phsp}, Xp ${b.phxp})`);const r0=sim(id,b);console.log(`   model now: pH ${r0.m.toFixed(2)}, acid ${r0.u.toFixed(1)}%`);
  let best=null;for(const abs of [3,6,10,15,25,40,70,120,200])for(const kout of [.05,.1,.2,.4,.8,1.6,3]){const r=sim(id,{...b,abs,kout}),c=((r.m-t.m)/0.03)**2+((r.u-t.u)/(0.2*t.u+1))**2;if(!best||c<best.c)best={c,abs,kout,r}}
  console.log(`   best abs ${best.abs}, kout ${best.kout}: pH ${best.r.m.toFixed(2)}, acid ${best.r.u.toFixed(1)}% (cost ${best.c.toFixed(2)})`)}
