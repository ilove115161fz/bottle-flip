// node scan.js > scan.csv
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const F=require('./model.js');
if(isMainThread){
 const n=Number(process.argv[2]||2048),step=Number(process.argv[3]||10),p=JSON.parse(process.argv[4]||'{}');
 const special=process.argv.length===2;
 const cap=p.cap||F.defaults.cap;
 const range=(a,b,h)=>Array.from({length:Math.floor((b-a)/h)+1},(_,i)=>a+h*i);
 const volumes=p.volumes||[...new Set(special
   ? [...range(0,cap,5),...range(110,370,1),cap]
   : [...range(0,cap,step),cap])];
 const rows=[],jobs=volumes.slice();
 const size=Math.min(jobs.length,20,require('node:os').availableParallelism());
 let done=0;
 for(let j=0;j<size;j++){
  const w=new Worker(__filename,{workerData:{n,p}});
  const next=()=>jobs.length?w.postMessage(jobs.shift()):w.terminate();
  w.on('message',r=>{
    rows.push(r);
    if(++done===volumes.length){
     console.log('ml,n,base,wins,pct,first_win,retries');
     for(const row of rows.sort((a,b)=>a[0]-b[0]))console.log(row.join(','));
    }
    next();
  });next();
 }
}else{
 const {n,p}=workerData;
 const shots=Array.from({length:n},(_,i)=>F.sample(i+1,{...F.launch,...p.mean},p.scale));
 parentPort.on('message',V=>{
  let wins=0,base=0,first=0,retries=0;
  for(let i=0;i<n;i++){
   let r=F.simulate(V,shots[i],p,false);
   if(r.win){wins++;if(!first)first=i+1}
   base+=+r.hit.candidate;retries+=+(r.retry||0);
  }
  parentPort.postMessage([V,n,base,wins,(100*wins/n).toFixed(4),first,retries]);
 });
}
