// Sets the per-bather chlorine demand (gb) so that, with the real controller settings and the November average bather profile,
// the model's daytime (9 am to 7 pm) mean output matches the logged daytime mean output. Bisection on gb.
// Usage: node tools/calibrate-day.js [spa leisure lap]
const NOV26=f=>f.name.startsWith('2611'); // the month the plant was fitted on
const C=require('./calibrate'),{D}=require('./controller-data')&&{D:require('./controller-data').load(null,NOV26)};
const fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const ctx=vm.createContext({Math});vm.runInContext(core+'\nthis.step=step;this.newState=newState;this.bathersAt=bathersAt;',ctx);
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length,KEY={spa:'spa',leisure:'leisure',lap:'lap'};
function logged(id){const w=C.WIN[id],r=D[id],days={};
  for(const x of r){if(x.t<w.from||x.t>w.to||x.t.getDay()===5||x.cl==null||x.cl<.1||x.cl>9.9||x.ucl==null)continue;const h=x.t.getHours();if(h<9||h>=19)continue;(days[x.t.getDate()]??=[]).push(x)}
  const us=Object.values(days).filter(a=>a.length>100).map(a=>({u:mean(a.map(x=>x.ucl)),c:mean(a.map(x=>x.cl))}));
  us.sort((a,b)=>a.u-b.u);return {n:us.length,u:us[Math.floor(us.length/2)].u,c:mean(us.map(x=>x.c))}}
function sim(id,p){const us=[],cs=[];for(const sd of [11,29,47]){const s=ctx.newState(p,sd);
  for(let i=0;i<48*3600/5;i++){if(i%12===0)s.b=ctx.bathersAt(KEY[id],i*5/60)/1.3;ctx.step(s,p);
    if(i>=24*3600/5){const h=(i*5/3600)%24;if(h>=9&&h<19&&i%60===0){us.push(s.u);cs.push(s.probe)}}}}return {u:mean(us),c:mean(cs)}}
if(require.main===module)for(const id of process.argv.slice(2).filter(a=>!a.startsWith('--')).length?process.argv.slice(2).filter(a=>!a.startsWith('--')):['spa','leisure','lap']){
  const t=logged(id);console.log(`\n== ${id}: ${t.n} days. logged daytime: output ${t.u.toFixed(1)}% (median day), mean level ${t.c.toFixed(2)}`);
  let lo=0,hi=40,p;for(let i=0;i<12;i++){const gb=(lo+hi)/2;p={...C.DEF[id],...C.WIN[id].set,mode:'p',comp:C.COMP,cldrift:0,gb};const r=sim(id,p);if(r.u<t.u)lo=gb;else hi=gb}
  p.gb=(lo+hi)/2;const r=sim(id,p);console.log(`   gb ${p.gb.toFixed(1)} g/bather-h -> model output ${r.u.toFixed(1)}%, mean level ${r.c.toFixed(2)}; with current gb ${C.DEF[id].gb}: ${(()=>{const q=sim(id,{...C.DEF[id],...C.WIN[id].set,mode:'p',cldrift:0});return q.u.toFixed(1)+'% / '+q.c.toFixed(2)})()}`)}
