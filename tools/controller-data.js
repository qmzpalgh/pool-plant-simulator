// Loads the Dulcomarin controller logs (Controller Data/<Month>/<1|2|3>/YYMMDDn.txt): one row every 5 minutes per pool.
// Pool 1 = 25 m, 2 = Leisure, 3 = Spa. Columns: pH, free Cl (spa and 25 m also show combined Cl), temperature,
// pH dosage (negative = acid, percent of full output) and chlorine dosage (percent output). No staff names in these files.
// Usage as a module: const {load}=require('./controller-data'); const d=load(); d.spa = [{t:Date, ph, cl, cc, temp, uph, ucl}, ...]
const fs=require('fs'),path=require('path');
const MON={Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};
const NAMES={1:'lap',2:'leisure',3:'spa'};
const num=s=>{const v=parseFloat(s);return isFinite(v)?v:null};
function parseLine(l){
  const m=l.match(/^(\d+)-(\w+)-(\d+)\s+(\d+):(\d+)/);if(!m)return null;
  const g=re=>{const x=l.match(re);return x?num(x[1]):null};
  return {t:new Date(+m[3],MON[m[2]],+m[1],+m[4],+m[5]),ph:g(/pH:\s*([-\d.]+)/),cl:g(/Cl(?: free)?:\s*([-\d.]+)/),cc:g(/Cl comb\.:\s*([-\d.]+)/),
    temp:g(/Temp:\s*([-\d.]+)/),uph:g(/Dosage pH:\s*([-\d.]+)/),ucl:g(/Dosage Cl(?: free)?:\s*([-\d.]+)/)}}
// the data folder is not in git, so from a worktree look upwards for it
function find(){let d=path.join(__dirname,'..');for(let i=0;i<6;i++,d=path.join(d,'..'))if(fs.existsSync(path.join(d,'Controller Data')))return path.join(d,'Controller Data');throw new Error('Controller Data folder not found')}
function load(root){
  root=root||find();const out={lap:[],leisure:[],spa:[]};
  for(const mon of fs.readdirSync(root))for(const n of [1,2,3]){const dir=path.join(root,mon,String(n));if(!fs.existsSync(dir))continue;
    for(const f of fs.readdirSync(dir).sort())for(const l of fs.readFileSync(path.join(dir,f),'latin1').split(/\r?\n/)){const r=parseLine(l);if(r)out[NAMES[n]].push(r)}}
  for(const k in out)out[k].sort((a,b)=>a.t-b.t);return out}
module.exports={load};
if(require.main===module){const d=load(process.argv[2]);for(const k in d){const r=d[k];console.log(k,r.length,'rows',r[0].t.toISOString(),'to',r.at(-1).t.toISOString())}}

// ---- bather head counts (Bather Data/*.csv), as a function of time: pool -> (Date) -> bathers in the water ----
// The staff forms come about every 30 minutes while the centre is open. A count is held until the next form, but not for
// longer than 45 minutes (after that the centre is closed and the pool is empty).
function loadBathers(root){
  root=root||(()=>{let d=path.join(__dirname,'..');for(let i=0;i<6;i++,d=path.join(d,'..'))if(fs.existsSync(path.join(d,'Bather Data')))return path.join(d,'Bather Data');throw new Error('Bather Data folder not found')})();
  const f=fs.readdirSync(root).find(n=>n.endsWith('.csv')),T=fs.readFileSync(path.join(root,f),'utf8');
  const rows=[];let row=[],c='',q=false;
  for(let i=0;i<T.length;i++){const ch=T[i];if(q){if(ch==='"'){if(T[i+1]==='"'){c+='"';i++}else q=false}else c+=ch}else if(ch==='"')q=true;else if(ch===','){row.push(c);c=''}else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&T[i+1]==='\n')i++;row.push(c);rows.push(row);row=[];c=''}else c+=ch}
  if(c||row.length){row.push(c);rows.push(row)}
  const h=rows[0],ix=n=>h.indexOf('Batherload Count - '+n),g=(x,n)=>+x[ix(n)]||0,series={lap:[],leisure:[],spa:[]};
  for(const x of rows.slice(1)){const m=(x[0]||'').match(/(\d+)-(\w+)-(\d+) (\d+):(\d+) (AM|PM)/);if(!m)continue;let hh=+m[4]%12;if(m[6]==='PM')hh+=12;
    const t=new Date(+m[3],MON[m[2]],+m[1],hh,+m[5]);
    series.leisure.push({t,n:g(x,'Leisure - Recreation')+g(x,'Leisure - GOswim')+g(x,'Toddler')});
    series.lap.push({t,n:g(x,'Main - Recreation')+g(x,'Main - Laps')+g(x,'Main - GOswim')+g(x,'Main - Aqua')+g(x,'Main - Bookings')});
    series.spa.push({t,n:g(x,'Spa')})}
  const out={};for(const k in series){const a=series[k].sort((p,q)=>p.t-q.t);
    out[k]=t=>{let lo=0,hi=a.length-1,r=-1;while(lo<=hi){const m=(lo+hi)>>1;if(a[m].t<=t){r=m;lo=m+1}else hi=m-1}
      return r>=0&&t-a[r].t<=45*60e3?a[r].n:0}}
  return out}
module.exports.loadBathers=loadBathers;
