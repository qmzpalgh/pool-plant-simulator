// Headless, deterministic auto-tuner. Uses the exact model and defaults embedded in ../index.html.
// Usage: node tools/tune.js [spa|leisure|lap ...] [--no-d-compare]
const fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
const defs=html.match(/(const COMMON=[\s\S]*?const DEF=[\s\S]*?\};)\s*\nconst META=/)[1];
// run in this context rather than a sandbox: same code, about three times faster
vm.runInThisContext(core+'\n'+defs+'\nglobalThis.DEF=DEF;');const ctx=globalThis;
const args=process.argv.slice(2),cmp=!args.includes('--no-d-compare');
const ids=args.filter(a=>!a.startsWith('--'));const pools=ids.length?ids:['spa','leisure','lap'];
const f=x=>Number(x).toPrecision(3);
const set=s=>`Xp ${f(s.xp)}  Tn ${s.tn>0?Math.round(s.tn)+'s':'off'}  Tv ${s.tv>0?Math.round(s.tv)+'s':'off'}`;
const rob=r=>`Ms ${isFinite(r.Ms)?r.Ms.toFixed(2):'cycles'} (worst version ${isFinite(r.worstMs)?r.worstMs.toFixed(2):'cycles'}), gain margin ${f(r.gm)}, phase margin ${r.pm.toFixed(0)}°`;
const line=(label,r)=>`    ${label.padEnd(9)} ${set(r.settings)}   score ${f(r.J)}  unseen days ${f(r.val)}\n              ${rob(r.rob)}   [${r.evals} candidates tested, ${r.rejected} rejected as not robust]`;
for(const id of pools){
  const p=ctx.DEF[id];if(!p){console.error('unknown pool',id);continue}
  const o=ctx.tunePool(id,p,cmp);
  console.log(`\n${id}`);
  for(const [name,b,r,nd] of [['pH',o.basePh,o.ph,o.phNoD],['chlorine',o.base,o.cl,o.clNoD]]){
    console.log(`  ${name}\n    now       score ${f(b.J)}${b.val!=null?'  unseen days '+f(b.val):''}\n              ${rob(b.rob)}`);
    console.log(`    textbook  ${set(r.textbook.settings)}   score ${f(r.textbook.J)}   (SIMC, effective dead time ${f(r.textbook.settings.theta)} min)\n              ${rob(r.textbook.rob)}`);
    console.log(line('tuned',r));
    if(nd)console.log(line('no D',nd));
  }
  const minutes=r=>[r.lo,r.hi,r.probeLo,r.probeHi].map(x=>(x*1440).toFixed(1)).join(' / ');
  console.log('  Synthetic validation, minutes per day below / above alarms for water then probe. Original -> tuned');
  o.cl.validation.per.forEach((r,i)=>console.log('    '+r.name.padEnd(25)+minutes(o.base.validation.per[i])+'  ->  '+minutes(r)));
  if(id!=='spa')console.log('  Feeder rate is a fitted estimate. Verify independently before interpreting results.');
}
