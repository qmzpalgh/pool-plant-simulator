// Day-by-day history of the controller settings for one pool, read back from the logged output (as in tools/era-scan.js, but per day).
// A P-only controller gives output = (set point - reading) / Xp x 100 exactly, so a straight-line fit of output on reading gives Xp and set point.
// Days where the fit is poor are not plain P control (or the plant was off / in fault) and are listed separately.
// Rows where the logged output equals the chlorine reading exactly are a logging fault (seen in the spa Oct 2025 - Oct 2026) and are dropped.
// Usage: node tools/settings-history.js spa|leisure|lap [cl|ph]
const c=require('./controller-data');
const pool=process.argv[2]||'spa',loop=process.argv[3]||'cl',root=c.find();
const months=[...new Set(c.listFiles(root).map(f=>f.name.slice(0,4)))].sort();
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function ols(x,y){const n=x.length;if(n<20)return null;const mx=mean(x),my=mean(y);let sxx=0,sxy=0,syy=0;for(let i=0;i<n;i++){sxx+=(x[i]-mx)**2;sxy+=(x[i]-mx)*(y[i]-my);syy+=(y[i]-my)**2}
  if(sxx<1e-6||syy<1e-6)return null;const b=sxy/sxx;return{b,a:my-b*mx,r2:sxy*sxy/(sxx*syy),n}}
const days=[];
for(const ym of months){const r=c.load(root,f=>f.name.startsWith(ym)&&f.pool===pool)[pool],by={};
  for(const x of r){const k=x.t.getFullYear()+'-'+String(x.t.getMonth()+1).padStart(2,'0')+'-'+String(x.t.getDate()).padStart(2,'0');(by[k]??=[]).push(x)}
  for(const k in by){const a=by[k];
    const pts=loop==='cl'?a.filter(x=>x.cl!=null&&x.cl>0.05&&x.cl<9.9&&x.ucl!=null&&x.ucl>0&&x.ucl<100&&Math.abs(x.ucl-x.cl)>0.001).map(x=>[x.cl,x.ucl])
                         :a.filter(x=>x.ph!=null&&x.ph>6&&x.uph!=null&&x.uph<0&&x.uph>-100).map(x=>[x.ph,x.uph]); // signed acid output falls as pH rises
    const f=ols(pts.map(p=>p[0]),pts.map(p=>p[1]));
    const d={day:k,rows:a.length,pts:pts.length,meanOut:+mean(a.map(x=>loop==='cl'?x.ucl:x.uph==null?null:-x.uph).filter(v=>v!=null&&isFinite(v))).toFixed(1)};
    if(f&&f.b<0){d.xp=100/-f.b;d.sp=f.a/-f.b;d.r2=f.r2}days.push(d)}}
days.sort((p,q)=>p.day<q.day?-1:1);
// runs of days with the same settings (clean P fit, r2 >= 0.97)
const good=days.filter(d=>d.xp!=null&&d.r2>=0.97),runs=[];
const key=d=>loop==='cl'?`${(+d.xp.toFixed(1))}|${(Math.round(d.sp*20)/20).toFixed(2)}`:`${(+d.xp.toFixed(2))}|${(Math.round(d.sp*20)/20).toFixed(2)}`;
for(const d of good){const k=key(d),last=runs[runs.length-1];if(last&&last.k===k)last.to=d.day,last.n++;else runs.push({k,from:d.day,to:d.day,n:1})}
console.log(`${pool} ${loop}: ${days.length} days logged, ${good.length} with a clean P fit (r2>=0.97)\n`);
console.log('Settings runs (Xp | set point), first and last clean day, days:');
for(const r of runs.filter(r=>r.n>=2)){const [xp,sp]=r.k.split('|');console.log(`  Xp ${xp.padStart(6)}  SP ${sp}   ${r.from} -> ${r.to}  (${r.n} d)`)}
const odd=days.filter(d=>d.pts>=20&&!(d.xp!=null&&d.r2>=0.97));
console.log(`\nDays logged with output but NOT a clean P line (${odd.length}); by month:`);
const bm={};for(const d of odd){const m=d.day.slice(0,7);bm[m]=(bm[m]||0)+1}
console.log(Object.entries(bm).map(([m,n])=>m+':'+n).join('  '));
require('fs').writeFileSync(process.argv[4]||`settings-${pool}-${loop}.json`,JSON.stringify({days,runs}));
