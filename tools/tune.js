// Headless, deterministic auto-tuner. Uses the exact model and defaults embedded in ../index.html.
// Usage: node tools/tune.js [spa|leisure|lap ...] [--no-d-compare]
const fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const defs=html.match(/(const COMMON=[\s\S]*?const DEF=[\s\S]*?\};)\s*\nconst META=/)[1];
const ctx={Math,console};vm.createContext(ctx);vm.runInContext(core+'\n'+defs+'\nthis.DEF=DEF;',ctx);
const args=process.argv.slice(2),cmp=!args.includes('--no-d-compare');
const ids=args.filter(a=>!a.startsWith('--'));const pools=ids.length?ids:['spa','leisure','lap'];
const f=x=>Number(x).toPrecision(3);
const g=r=>`Xp ${f(r.settings.xp)}  Tn ${r.offI?'off':f(r.settings.tn)}  Tv ${r.offD?'off':f(r.settings.tv)}   (Kp ${f(r.gains.kp)}, Ki ${r.offI?'≈0':f(r.gains.ki)}, Kd ${r.offD?'≈0':f(r.gains.kd)})  score ${f(r.J)}`;
for(const id of pools){
  const p=ctx.DEF[id];if(!p){console.error('unknown pool',id);continue}
  const base=ctx.evaluate(id,p,'cl'),cl=ctx.tune(id,p,'cl');
  const pc=ctx.apply(p,'cl',cl.gains),basePh=ctx.evaluate(id,pc,'ph'),ph=ctx.tune(id,pc,'ph');
  console.log(`\n${id}\n  chlorine  now score ${f(base.J)}\n            tuned     ${g(cl)}`);
  if(cmp)console.log(`            no D      ${g(ctx.tune(id,p,'cl',null,true))}`);
  console.log(`  pH        now score ${f(basePh.J)}\n            tuned     ${g(ph)}`);
  if(cmp)console.log(`            no D      ${g(ctx.tune(id,pc,'ph',null,true))}`);
}
