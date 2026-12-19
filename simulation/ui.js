"use strict";
const $=id=>document.getElementById(id), fmt=(x,n=1)=>x.toFixed(n).replace('.',',');
const series=[[0, 0.0], [5, 0.0], [10, 0.0], [15, 0.0], [20, 0.0], [25, 0.0], [30, 0.0], [35, 0.0], [40, 0.0], [45, 0.0], [50, 0.0], [55, 0.0], [60, 0.0], [65, 0.0], [70, 0.0], [75, 0.0], [80, 0.0], [85, 0.0], [90, 0.0], [95, 0.0], [100, 0.0], [105, 0.0], [110, 0.0], [115, 0.0], [120, 1.2695], [121, 2.9785], [122, 7.373], [123, 5.6152], [124, 4.834], [125, 5.0781], [126, 6.9336], [127, 7.1777], [128, 8.1543], [129, 7.7637], [130, 7.8613], [131, 7.9102], [132, 8.3008], [133, 8.6426], [134, 8.1055], [135, 7.9102], [136, 5.3711], [137, 6.1523], [138, 4.6387], [139, 5.1758], [140, 4.6387], [141, 4.3457], [142, 4.9805], [143, 4.1504], [144, 4.7363], [145, 4.1504], [150, 3.8086], [155, 5.0293], [160, 4.2969], [165, 5.2246], [170, 5.6641], [175, 6.2988], [180, 6.6406], [185, 6.4941], [190, 6.0059], [195, 6.543], [200, 6.8359], [205, 6.4453], [210, 6.543], [215, 6.7871], [220, 6.1523], [225, 6.4941], [230, 5.8105], [235, 5.4199], [240, 6.2012], [245, 4.9805], [250, 4.9316], [255, 5.0781], [260, 5.6641], [265, 4.6875], [270, 5.0781], [275, 4.4922], [280, 4.6387], [285, 5.5176], [290, 5.6641], [291, 5.5176], [292, 6.1035], [293, 5.9082], [294, 6.4453], [295, 6.1035], [296, 5.6641], [297, 6.1035], [298, 5.8105], [299, 5.7129], [300, 5.8105], [301, 6.3477], [302, 6.7383], [303, 6.543], [304, 6.6895], [305, 6.1523], [306, 6.8848], [307, 6.8359], [308, 6.1523], [309, 7.0313], [310, 6.8848], [311, 7.0801], [312, 7.2266], [313, 6.543], [314, 6.5918], [315, 6.0059], [316, 6.0547], [317, 5.4199], [318, 6.0547], [319, 6.1035], [320, 6.2012], [325, 3.1738], [330, 2.9297], [335, 1.5137], [340, 0.9277], [345, 0.0977], [350, 0.0488], [355, 0.0], [360, 0.0], [365, 0.0], [370, 0.0], [375, 0.0], [380, 0.0], [385, 0.0], [390, 0.0], [395, 0.0], [400, 0.0], [405, 0.0], [410, 0.0], [415, 0.0], [420, 0.0], [425, 0.0], [430, 0.0], [435, 0.0], [440, 0.0], [445, 0.0], [450, 0.0], [455, 0.0], [460, 0.0], [465, 0.0], [470, 0.0], [475, 0.0], [480, 0.0], [485, 0.0], [490, 0.0], [495, 0.0], [500, 0.0], [505, 0.0]];
const initial={...Flip.launch,...Flip.defaults,V:135,w:16.2},p={...initial};
let run,end,playing=false,t=0,last=null,frameId=null;
const defs=[
 ['water','V','Объём, мл',0,Flip.defaults.cap,1],
 ['controls','h','Высота центра масс, м',.25,1.5,.01],
 ['controls','v','Скорость, м/с',0,5,.01],
 ['controls','a','Угол скорости, °',0,180,.1],
 ['controls','w','Вращение, рад/с',-35,35,.01],
 ['controls','tilt','Наклон оси, °',-180,180,.1],
 ['extra','az','Азимут дна, °',0,72,1],
 ['extra','cap','Вместимость, мл',450,570,1],
 ['extra','mu','Трение о стол',0,1,.01],
 ['extra','e','Восстановление при ударе',0,.55,.01],
 ['extra','spin','Течение при выпуске',-2,2,.05]
];
const volumes=[100,135,180];
for(const [box,key,label,min,max,step] of defs){
 let d=document.createElement('div'); d.className='ctrl';
 d.innerHTML='<div class="line"><label for="'+key+'">'+label+'</label><input type="number" id="'+key+'"></div><input type="range" aria-label="'+label+'" id="'+key+'r">';
 $(box).append(d);
 for(const el of d.querySelectorAll('input')){
  Object.assign(el,{min,max,step});
  el.addEventListener(el.type==='range'?'input':'change',()=>{
    if(el.value!=='')p[key]=Math.min(+el.max,Math.max(+el.min,+el.value));
    update();
  });
 }
}
for(const v of volumes){
 const button=document.createElement('button');button.textContent=v+' мл';button.id='v'+v;
 button.onclick=()=>{p.V=v;update()};$('presets').append(button);
}
function update(){
 t=0;pause();p.V=Math.min(p.V,p.cap);
 $('waterMl').textContent='Вода '+p.V+' мл';
 $('airMl').textContent='Воздух '+(p.cap-p.V)+' мл';
 for(const [,key] of defs)for(const id of [key,key+'r']){
   if(key==='V')$(id).max=p.cap;$(id).value=p[key];
 }
 for(const v of volumes)$('v'+v).classList.toggle('active',p.V===v);
 $('totalMass').textContent=fmt(p.mb*1000+p.V)+' г';
 $('part').textContent=fmt(100*p.V/p.cap)+' %';
 run=Flip.simulate(p.V,p);end=run;
 const h=run.hit;
 const reason=Math.abs(h.turns)!==1?'Число оборотов отличается от одного':!h.base?'Первое касание корпусом или крышкой':run.tip?'Бутылка опрокинулась':!run.win?'Посадка неустойчива':'Устойчивая посадка';
 $('out').className=run.win?'green':'orange';$('out').textContent='Итог · '+reason;
 $('note').textContent='При касании отклонение '+fmt(h.angle/Flip.rad)+'°. Скорость вращения изменилась с '+fmt(h.w)+' до '+fmt(h.after)+' рад/с. Нормальный импульс стола на первом шаге '+fmt(h.J,3)+' Н·с.';
 $('mark').style.left=(100*h.t/end.t)+'%';
 draw();chart();
}
function paper(id){
 const el=$(id),c=el.getContext('2d'),W=el.clientWidth,H=el.clientHeight,d=devicePixelRatio||1;
 if(el.width!==Math.round(W*d)||el.height!==Math.round(H*d)){el.width=Math.round(W*d);el.height=Math.round(H*d)}
 c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,W,H);c.font='12px Segoe UI, sans-serif';c.textAlign='left';
 return {W,H,c};
}
function line(c,x,y,X,Y,color,width=1){
 c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.strokeStyle=color;c.lineWidth=width;c.stroke();
}
// Reconstruct the visible interface from the material quadrature, using
// a volume-matched contour. No raster values are fed back into the mechanics.
const liquid=document.createElement('canvas'),cw=48,ch=168;
liquid.width=cw;liquid.height=ch;
const ctx=liquid.getContext('2d'),field=new Float32Array(cw*ch);
function surface(f){
 const fill=p.V/p.cap;
 ctx.fillStyle='#ebf6f6';ctx.fillRect(0,0,cw,ch);ctx.fillStyle='#0088ce';
 if(!fill||fill===1||f.t===0){
   ctx.fillRect(0,ch*(1-fill),cw,ch*fill);return;
 }
 if(f.lanes){
   const width=cw/run.nx;
   f.lanes.forEach((lane,j)=>{
    for(const [z,size] of lane){
     const x=Math.round(j*width),r=Math.round((j+1)*width);
     ctx.fillRect(x,ch*(.5-(z+size/2)/(2*run.A)),r-x,ch*size/(2*run.A));
    }
   });return;
 }
 field.fill(0);
 const sig=3.5,r=10;
 for(let k=0;k<f.mx.length;k++){
   const x=cw*(.5+.5*f.mx[k]/run.R),y=ch*(.5-f.mz[k]/(2*run.A));
   for(let j=Math.floor(y)-r;j<=Math.floor(y)+r;j++){
     const yy=j<0?-1-j:j>=ch?2*ch-1-j:j;
     const d=(j+.5-y)**2;
     for(let i=Math.floor(x)-r;i<=Math.floor(x)+r;i++){
       const xx=i<0?-1-i:i>=cw?2*cw-1-i:i;
       field[yy*cw+xx]+=Math.exp(-((i+.5-x)**2+d)/(2*sig*sig));
     }
   }
 }
 const sorted=field.slice().sort(),cut=sorted[Math.min(field.length-1,Math.round((1-fill)*field.length))];
 const img=ctx.getImageData(0,0,cw,ch);
 for(let i=0;i<field.length;i++)if(field[i]>=cut&&field[i]>0){
   img.data[4*i]=0;img.data[4*i+1]=136;img.data[4*i+2]=206;
 }
 ctx.putImageData(img,0,0);
}
function section(f){
 const {W,H,c}=paper('section');
 const w=Math.min(W-10,(H-28)*run.A/run.R),h=w*run.R/run.A,left=(W-w)/2,top=4;
 c.save();c.translate(left+w,top);c.rotate(Math.PI/2);c.drawImage(liquid,0,0,h,w);c.restore();
 c.strokeStyle='#557e80';c.lineWidth=1;c.strokeRect(left,top,w,h);
 c.fillStyle='#45646b';c.fillText('Дно',left,top+h+17);
 c.textAlign='right';c.fillText('Горлышко',left+w,top+h+17);
 if(p.V){
  const x=left+w*(f.zw-run.zb+run.A)/(2*run.A);
  line(c,x,top,x,top+h,'#ffad39',2);
  c.textAlign='center';c.fillText('ЦМ воды',left+w/2,top+h+17);
 }
 $('spread').textContent=p.V?'Центр массы воды в '+fmt(f.zw*100)+' см от опор. Импульс воды на дно '+(p.V===p.cap?'учтён в массе полной бутылки.':fmt(f.waterJ,3)+' Н·с с момента касания.'):'В бутылке только воздух.';
}
function state(t){
 let start=0,stop=run.frames.length;
 while(stop-start>1){
   const mid=(start+stop)>>1;
   if(run.frames[mid].t<=t+1e-9)start=mid;else stop=mid;
 }
 return run.frames[start];
}
function draw(){
 const f=state(t),{W,H,c}=paper('path'),base=H-30;
 const peak=p.h+(p.v*Math.sin(p.a*Flip.rad))**2/(2*Flip.g);
 const flight=state(run.hit.t);
 const sc=Math.min((W-70)/(Math.abs(flight.xc)+.48),(base-38)/(peak+.24));
 const origin=Math.max(f.X-(W*.5-52)/sc,Math.min(f.X+(W*.5-52)/sc,flight.xc/2));
 const X=x=>W/2+10+(x-origin)*sc,Y=y=>base-y*sc;
 c.fillStyle='#a4c9c7';c.fillText('Высота, м',13,21);
 for(let i=0;i*sc*.2<base-42;i++){
   const y=Y(i*.2);line(c,41,y,W,y,'#305057');c.fillText(fmt(i*.2),12,y+4);
 }
 line(c,40,base,W,base,'#adc6bf',2);
 c.fillText('Стол',W-48,H-10);
 c.fillStyle='#ffbd64';c.textAlign='right';c.fillText('● ЦМ',W-12,21);
 c.fillStyle='#defbf3';c.textAlign='center';c.font='bold 13px Segoe UI';
 const dt=t-run.hit.t;
 c.fillText(dt<-.00001?'Полёт':dt<.012?'Удар':'После удара',W/2,21);
 for(let j=0;j<=66;j++){
   const time=run.hit.t*j/66,a=state(time);
   if(X(a.xc)<43)continue;
   c.beginPath();c.arc(X(a.xc),Y(a.yc),j%4?1:2,0,7);
   c.fillStyle=time<=t?'#f8b65d':'#98b4b8';c.fill();
 }
 surface(f);
 c.save();c.translate(X(f.X),Y(f.Y));c.rotate(-f.th);c.scale(sc/1000,sc/1000);c.translate(0,1000*run.zb);
 const body=new Path2D();
 for(const [z,r] of Flip.profile)body.lineTo(z?r:1000*run.right,-z);
 for(let j=Flip.profile.length-1;j>=0;j--){
  const [z,r]=Flip.profile[j];body.lineTo(z?-r:-1000*run.left,-z);
 }
 body.closePath();c.fillStyle='#def3ed';c.fill(body);
 c.save();c.clip(body);c.drawImage(liquid,-33,-1000*(run.zb+run.A),66,2000*run.A);c.restore();
 c.lineJoin='round';c.lineWidth=1100/sc;c.strokeStyle='#d7fff9';c.stroke(body);
 c.fillStyle='#93db65';c.fillRect(-15,-p.height,30,p.height-Flip.profile.at(-2)[0]);c.restore();
 c.beginPath();c.arc(X(f.xc),Y(f.yc),4,0,7);c.fillStyle='#ffae44';c.fill();c.strokeStyle='#182e31';c.lineWidth=1.3;c.stroke();
 section(f);
 $('clock').textContent=fmt(t,3)+' / '+fmt(end.t,3)+' с';$('time').value=10000*t/end.t;
 $('elapsed').textContent=(dt<-.00001?'До касания ':'После касания ')+fmt(Math.abs(dt),3)+' с';
 $('metrics').innerHTML=[['Поворот оси',fmt(f.th/Flip.rad,0)+'°'],['Вращение',fmt(f.w)+' рад/с'],['ЦМ от дна',fmt(f.z*100)+' см'],['Импульс стола',fmt(f.impulse,2)+' Н·с']].map(([a,b])=>'<div><small>'+a+'</small><b>'+b+'</b></div>').join('');
}
function chart(){
 const {c,W,H}=paper('chart'),x=v=>35+v/Flip.defaults.cap*(W-72),y=r=>H-28-r*(H-51)/16;
 c.fillStyle='#526c70';c.textAlign='center';
 for(let j=0;j<=16;j+=4){line(c,33,y(j),W-25,y(j),'#d9e6e5');c.fillText(j+'%',14,y(j)+4)}
 for(let j=0;j<=500;j+=W<400?200:100)c.fillText(j,x(j),H-8);
 c.fillText('мл',W-10,H-8);
 for(let i=1;i<series.length;i++){
   const [v0,y0]=series[i-1],[v1,y1]=series[i];
   line(c,x(v0),y(y0),x(v1),y(y1),'#008063',2);
 }
 if(p.V<=Flip.defaults.cap){line(c,x(p.V),y(16),x(p.V),y(0),'#c16b28',1.5);c.fillStyle='#9c501c';c.fillText(p.V+' мл',x(p.V),13)}
 for (const [v,pct] of [[100,8],[135,14],[180,8]]) {
   c.beginPath(); c.arc(x(v),y(pct),4.8,0,2*Math.PI);
   c.fillStyle='#ad501d'; c.fill(); c.strokeStyle='#fff'; c.lineWidth=1.5; c.stroke();
 }
}
function seek(v){t=Math.max(0,Math.min(end.t,v));pause();draw()}
$('before').onclick=()=>seek(run.hit.t-.03);
$('touch').onclick=()=>seek(run.hit.t);
$('after').onclick=()=>seek(Math.min(run.t,run.hit.t+.03));
$('finish').onclick=()=>seek(run.t);
function pause(){
 if(frameId!==null)cancelAnimationFrame(frameId);
 frameId=null;last=null;playing=false;
 $('play').textContent=t===0?'Бросок':t>=end.t?'Повторить':'Продолжить';
}
function frame(now){
 if(!playing)return;
 // Use the same animation clock for both timestamps, including the first frame.
 const elapsed=last===null?0:Math.max(0,Math.min(100,now-last));
 last=now;
 t=Math.min(end.t,t+elapsed*Number($('speed').value)/1000);
 draw();
 if(t>=end.t)pause();else frameId=requestAnimationFrame(frame);
}
$('play').onclick=()=>{
 if(playing)return pause();
 if(t>=end.t-1e-8)t=0;
 last=null;playing=true;$('play').textContent='Пауза';
 draw();frameId=requestAnimationFrame(frame);
};
$('time').oninput=()=>{t=end.t*($('time').value/10000);pause();draw()};
$('reset').onclick=()=>{Object.assign(p,initial);update()};
window.onresize=()=>{draw();chart()};update();
