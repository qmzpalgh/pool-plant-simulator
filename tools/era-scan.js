// Month-by-month scan of every pool's controller log: what the controller was set to (Xp and set point recovered from the logged
// output, as in tools/calibrate.js), how much data there is, and how the chlorine behaved. Used to find equipment/setting changes.
// Usage: node tools/era-scan.js [outfile.json]   (about a minute)
const fs=require('fs'),c=require('./controller-data');
const root=c.find(),files=c.listFiles(root);
const months=[...new Set(files.map(f=>f.name.slice(0,4)))].sort();
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:NaN,sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(v=>(v-m)**2)))};
function ols(x,y){const n=x.length;if(n<30)return null;const mx=mean(x),my=mean(y);let sxx=0,sxy=0,syy=0;for(let i=0;i<n;i++){sxx+=(x[i]-mx)**2;sxy+=(x[i]-mx)*(y[i]-my);syy+=(y[i]-my)**2}if(!sxx||!syy)return null;const b=sxy/sxx;return{b,a:my-b*mx,r2:sxy*sxy/(sxx*syy)}}
const out=[];
for(const ym of months){const d=c.load(root,f=>f.name.startsWith(ym));
  for(const pool of ['spa','leisure','lap']){const r=d[pool];if(!r.length)continue;
    const cl=r.filter(x=>x.cl!=null&&x.cl>0.05&&x.cl<9.9),row={ym,pool,rows:r.length,clValid:cl.length,orp:r.filter(x=>x.orp!=null).length};
    const pc=cl.filter(x=>x.ucl!=null&&x.ucl>0&&x.ucl<100),f1=ols(pc.map(x=>x.cl),pc.map(x=>x.ucl));
    if(f1&&f1.b<0){row.xp=+(-100/f1.b).toFixed(2);row.sp=+(f1.a/-f1.b).toFixed(2);row.r2=+f1.r2.toFixed(3)}
    const pp=r.filter(x=>x.ph!=null&&x.ph>6&&x.uph!=null&&x.uph<0&&x.uph>-100),f2=ols(pp.map(x=>x.ph),pp.map(x=>x.uph));
    if(f2&&f2.b<0){row.pxp=+(-100/f2.b).toFixed(2);row.psp=+(f2.a/-f2.b).toFixed(2)}
    if(cl.length){row.cl=+mean(cl.map(x=>x.cl)).toFixed(2);row.sd=+sd(cl.map(x=>x.cl)).toFixed(2);const u=r.filter(x=>x.ucl!=null).map(x=>x.ucl);row.u=+mean(u).toFixed(1)}
    out.push(row)}}
fs.writeFileSync(process.argv[2]||'era-scan.json',JSON.stringify(out));
for(const pool of ['spa','leisure','lap']){console.log('\n== '+pool+'   month rows clOK ORP | Cl Xp (SP, r2) | pH Xp (SP) | mean Cl, SD, mean out%');
  for(const x of out.filter(o=>o.pool===pool))console.log(`${x.ym} ${String(x.rows).padStart(5)} ${String(x.clValid).padStart(5)} ${String(x.orp).padStart(5)} | ${x.xp!=null?String(x.xp).padStart(6)+' ('+x.sp+', '+x.r2+')':'      -'} | ${x.pxp!=null?x.pxp+' ('+x.psp+')':'-'} | ${x.cl??'-'} ${x.sd??'-'} ${x.u??'-'}`)}
