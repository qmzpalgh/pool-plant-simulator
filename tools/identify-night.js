// Night-time fit: the pools are empty from about 8 pm to 8 am, so demand has no bather term and the loop is a clean
// experiment. Grid over dead time and lag size; for each, fit feeder strength, background demand and decay with level.
// Usage: node tools/identify-night.js [spa leisure lap]
const I=require('./identify'),{simulate,nelder,DEF,D,B,ok}=I;
const huber=(e,d)=>Math.abs(e)<d?0.5*e*e:d*(Math.abs(e)-0.5*d);
function nightSegs(rows){const seg=[];for(let i=0;i<rows.length-130;i++){const t=rows[i].t;if(t.getHours()!==20||t.getMinutes()>4||t.getDay()===5)continue;
  const a=i,b=i+120;let good=true;for(let j=a;j<=b;j++)if(!ok(rows[j])){good=false;break}if(good)seg.push([a,b])}return seg}
function nloss(p,rows,seg){let s=0,n=0;for(const [a,b] of seg){const pr=simulate(p,rows,()=>0,a,b,36);for(let j=0;j<pr.length;j++){s+=huber(pr[j]-rows[a+36+j].cl,.3);n++}}return s/n}
module.exports={nightSegs,nloss};
if(require.main===module){
  const list=process.argv.slice(2).length?process.argv.slice(2):['spa','leisure','lap'];
  for(const id of list){const rows=D[id],seg=nightSegs(rows),base=DEF[id];console.log(`\n== ${id}: ${seg.length} clean nights`);
    let best=null;
    for(const td of [3,6,9,12,15,18,22])for(const lam of [.3,.6,1,1.8]){
      const mk=x=>({...base,td,cap:Math.exp(x[0]),z0:Math.exp(x[1]),k1:Math.exp(x[2]),dis:base.dis*lam,mix:base.mix*lam,tp:base.tp*lam});
      const r=nelder(x=>nloss(mk(x),rows,seg),[Math.log(base.cap*2),Math.log(.5),Math.log(15)],[.5,.7,.7],70);
      if(!best||r.f<best.f){best={f:r.f,td,lam,p:mk(r.x)}}}
    // refine around the best with all lags free
    const p=best.p;console.log('grid best loss',best.f.toFixed(5),'td',best.td,'lam',best.lam,JSON.stringify({cap:+p.cap.toFixed(2),z0:+p.z0.toFixed(2),k1:+p.k1.toFixed(1)}));
    const mk2=x=>({...base,cap:Math.exp(x[0]),z0:Math.exp(x[1]),k1:Math.exp(x[2]),td:Math.exp(x[3]),dis:Math.exp(x[4]),mix:Math.exp(x[5]),tp:Math.exp(x[6])});
    const r=nelder(x=>nloss(mk2(x),rows,seg),[p.cap,p.z0,p.k1,p.td,p.dis,p.mix,p.tp].map(Math.log),[.2,.3,.3,.3,.3,.3,.3],250),q=mk2(r.x);
    console.log('refined loss',r.f.toFixed(5),JSON.stringify(Object.fromEntries(['cap','z0','k1','td','dis','mix','tp'].map(k=>[k,+q[k].toFixed(2)]))))}
}
