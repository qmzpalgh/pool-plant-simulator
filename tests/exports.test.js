// In-memory exports only. Never read or print staff records.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const tools=path.resolve(__dirname,'../tools');
function run(file,args,deps){
  const output=[],source=fs.readFileSync(path.join(tools,file),'utf8'),module={exports:{}};
  const load=name=>deps[name]||require(name);
  new Function('require','module','process','console','__dirname',source)(load,module,
    {argv:['node',file,...args]},{log:s=>output.push(s)},tools);
  return {output:output.join('\n'),api:module.exports};
}

test('the probe cannot disqualify a hand test and calendar dates stay distinct',()=>{
  const csv=[
    'Time,Free Chlorine,Chlorine Reading (Plant Room),pH,pH Reading (Plant Room),Temperature (Plant Room),Note',
    '1-Oct-2026 03:00 PM,1.2,3.2,7.4,7.4,33,private',
    '1-Oct-2026 03:55 PM,3.3,3.1,7.4,7.4,33,private',
    '1-Nov-2026 03:00 PM,2.0,0.1,7.4,7.4,33,private'].join('\n');
  const fake={
    readdirSync:()=>['LEISURE_1.csv','MAIN_1.csv','SPA_1.csv'],
    readFileSync:name=>name.includes('Bather')?'Time,Batherload Count - Spa\n1-Oct-2026 03:00 PM,2':
      name.includes('LEISURE_')?csv:'Time\n'
  };
  const {output}=run('test-data.js',['--rows'],{fs:fake});
  assert.match(output,/DPD free chlorine, 3 tests/);
  assert.match(output,/both retained.*2026-10-01/);
  assert.match(output,/2026-11-01 15:00.*FAULT/);
  assert.doesNotMatch(output,/private/);
  const second=run('test-data.js',[],{fs:{...fake,readFileSync:name=>fake.readFileSync(name).replace('2.0,0.1','2.0,2.1')}});
  assert.match(second.output,/daily median gap: 2026-10-01:.*2026-11-01:/);
});

test('signed acid output recovers a known pH set point and Xp',()=>{
  const spa=Array.from({length:576},(_,i)=>{
    const d=0.01*(i%24+1);
    return {t:new Date(2026,10,17,0,5*i),ph:7.5+d,uph:-200*d};
  });
  const c={listFiles:()=>[{name:'2611173.txt'}],find:()=>'',load:()=>({spa})};
  let saved;
  run('settings-history.js',['spa','ph'],{'./controller-data':c,fs:{writeFileSync:(file,data)=>{saved=JSON.parse(data)}}});
  assert.equal(saved.runs[0].n,2);
  assert.equal(saved.runs[0].k,'0.5|7.50');
});

test('fitted parameters cannot move a pinned rate',()=>{
  const c={load:()=>({spa:[{t:new Date(2026,9,31,23,55)},{t:new Date(2026,10,1)}],leisure:[],lap:[]})};
  const {api}=run('calibrate.js',['--cap=leisure:1.41','--before=2026-11-01'],{'./controller-data':c});
  assert.equal(api.D.spa.length,1);
  const x=[Math.log(4),0,0,0,0];
  assert.equal(api.plantFrom('spa',x,{}).cap,1.08);
  assert.equal(api.plantFrom('leisure',x,{}).cap,1.41);
  assert.equal(api.plantFrom('lap',x,{}).cap,4);
});

test('head counts expire after 45 minutes and a blank differs from a measured zero',()=>{
  const csv='Time,Batherload Count - Spa\n27-Nov-2026 07:00 AM,2\n27-Nov-2026 08:00 AM,0\n27-Nov-2026 08:30 AM,\n';
  const fake={readdirSync:()=>['test.csv'],readFileSync:()=>csv};
  const {api}=run('controller-data.js',[],{fs:fake});
  const {spa}=api.loadBathers('example');
  const at=(h,m)=>spa(new Date(2026,10,27,h,m),null);
  assert.equal(at(7,44),2);assert.equal(at(7,45),null);
  assert.equal(at(8,0),0);assert.equal(at(8,30),null);
});
