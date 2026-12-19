// node validate.js > validation.csv
// Check the leading volumes on the fine grid as well as both initial peaks and experimental levels.
'use strict';
const {Worker, isMainThread, parentPort}=require('node:worker_threads');
const F=require('./model.js');
const fs=require('node:fs');
const path=require('node:path');
const control=[100,120,125,130,132,134,135,136,137,138,139,140,141,142,143,144,145,150,155,160,180,210,240,260,290,300,305,310,315,320,325,330,335,340,350,400];
const measured=[100,...Array.from({length:18},(_,i)=>130+i),180,...Array.from({length:9},(_,i)=>316+i)];
const isLimit=name=>/^(low|high)/.test(name);
const scenarios={
  base:{},lowHeight:{height:231},highHeight:{height:233},
  lowMass:{mb:.0264,cap:F.fullGrams-26.4},highMass:{mb:.0266,cap:F.fullGrams-26.6},lowFoot:{b:.023},highFoot:{b:.025},
  dt:{dt:.001},mesh:{nx:9},dense:{nx:12},bounce:{e:.25},friction:{mu:.25},spin:{spin:1},toss:{mean:{w:15}},
  extended:{}
};
function extendedVolumes(){
 const rows=fs.readFileSync(path.join(__dirname,'scan.csv'),'utf8').trim().split(/\r?\n/).slice(1).map(s=>s.split(',').map(Number));
 const best=rows.sort((a,b)=>b[3]-a[3]||a[0]-b[0]);
 const set=new Set([100,135,180]);
 // Initial peak neighbourhoods, plus the top 20 (including ties) of the refined scan.
 for(const centre of [136,324])for(let i=-4;i<=4;i++)set.add(centre+i);
 for(const row of best)if(row[3]>=best[19][3])set.add(row[0]);
 return [...set].sort((a,b)=>a-b);
}
if(isMainThread){
 const mode=process.argv[2]||'all';
 const group=Object.keys(scenarios).filter(s=>mode==='all'||(mode==='limits'&&isLimit(s))||(mode==='checks'&&s!=='extended')||mode===s);
 if(!group.length)throw Error('Unknown scenario');
 const jobs=group.flatMap(name=>(name==='extended'?extendedVolumes():isLimit(name)?measured:control).map(V=>[name,V]));
 const size=Math.min(jobs.length,Number(process.env.FLIP_WORKERS)||18,require('node:os').availableParallelism());
 const byScenario=new Map(group.map(s=>[s,[]]));
 let active=size;
 for(let i=0;i<size;i++){
   const worker=new Worker(__filename);
   function next(){
     if(jobs.length){worker.postMessage(jobs.shift());return}
     worker.terminate();
     if(--active===0){
       console.log('scenario,ml,n,base,wins,pct,first_win,retries');
       for(const rows of byScenario.values())for(const r of rows.sort((a,b)=>a[1]-b[1]))console.log(r.join(','));
     }
   }
   worker.on('message',row=>{
     const rows=byScenario.get(row[0]);rows.push(row);
     if(rows.length===(isLimit(row[0])?measured.length:control.length))console.error(row[0], 'done');
     next();
   });
   next();
 }
}else{
 parentPort.on('message',([name,V])=>{
   const p=scenarios[name],n=name==='extended'?4096:isLimit(name)?2048:512;
   let wins=0,base=0,first=0,retries=0;
   for(let i=1;i<=n;i++){
     const r=F.simulate(V,F.sample(i,{...F.launch,...p.mean}),p,false);
     if(r.win){wins++;if(!first)first=i}
     base+=+r.hit.candidate;retries+=r.retry;
   }
   parentPort.postMessage([name,V,n,base,wins,(100*wins/n).toFixed(4),first,retries]);
 });
}
