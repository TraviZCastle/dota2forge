// 原创工作台与远景全部由 Canvas 绘制，图标仍然使用本地原图。
(() => {
  'use strict';
  const scene=document.getElementById('valley'),dust=document.getElementById('embers'),smith=document.getElementById('smith');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let w,h,timer,particles=[],last=0,seed=236712;
  function rnd(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  function fit(canvas,w,h,ratio=1){
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    const c=canvas.getContext('2d');c.setTransform(ratio,0,0,ratio,0,0);return c;
  }
  function linear(c,x,y,u,v,...cols){
    const g=c.createLinearGradient(x,y,u,v);
    cols.forEach((col,i)=>g.addColorStop(i/(cols.length-1),col));return g;
  }
  function glow(c,x,y,rx,ry,...cols){
    c.save();c.translate(x,y);c.scale(rx,ry);
    const g=c.createRadialGradient(0,0,0,0,0,1);
    cols.push('transparent');cols.forEach((col,i)=>g.addColorStop(i/(cols.length-1),col));
    c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore();
  }
  function path(c,points,fill,line,width=1){
    const p=typeof points==='string'?new Path2D(points):new Path2D();
    if(Array.isArray(points)){
      for(let i=0;i<points.length;i+=2)p.lineTo(points[i],points[i+1]);
      if(fill)p.closePath();
    }
    if(fill){c.fillStyle=fill;c.fill(p)}
    if(line){c.strokeStyle=line;c.lineWidth=width;c.stroke(p)}
    return p;
  }
  function chain(c,x,y,len,scale,rotation,light){
    c.save();c.translate(x,y);c.rotate(rotation);c.scale(scale,scale);
    for(let i=0;i<len;i++){
      const a=i%2;
      c.beginPath();c.ellipse(0,i*23,a?3:10,17,.05,0,Math.PI*2);c.strokeStyle='#0d1015';c.lineWidth=8;c.stroke();
      c.beginPath();c.ellipse(0,i*23,a?3:10,17,.05,0,2.8);c.strokeStyle=light;c.lineWidth=1.7;c.stroke();
    }
    c.restore();
  }
  const noise=document.createElement('canvas');noise.width=noise.height=192;
  const nc=noise.getContext('2d'),pixels=nc.createImageData(192,192);
  for(let i=0;i<pixels.data.length;i+=4){
    const value=rnd()>.5?244:8;
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value;pixels.data[i+3]=Math.floor(16*rnd());
  }
  nc.putImageData(pixels,0,0);
  document.documentElement.style.setProperty('--grain','url('+noise.toDataURL()+')');
  function grain(c,width,height,alpha=1){
    c.save();c.globalAlpha=alpha;c.fillStyle=c.createPattern(noise,'repeat');c.fillRect(0,0,width,height);c.restore();
  }
  function haze(c,w,h,alpha=1){
    // 叠加不同尺度的烟尘，不依赖外部纹理。
    const buf=document.createElement('canvas');
    c.save();c.globalCompositeOperation='overlay';
    for(let n=0;n<6;n++){
      const cols=buf.width=12<<n, rows=buf.height=(7<<n);
      const ctx=buf.getContext('2d'),im=ctx.createImageData(cols,rows);
      for(let i=0;i<im.data.length;i+=4){
        const v=Math.round(255*rnd());
        im.data[i]=im.data[i+1]=im.data[i+2]=v;im.data[i+3]=255;
      }
      ctx.putImageData(im,0,0);
      c.globalAlpha=alpha*(.37-n*.052);c.drawImage(buf,0,0,w,h);
    }
    c.restore();
  }
  function forge(){
    const c=fit(smith,920,485,1.2),line=(x,y,u,v,...cols)=>linear(c,x,y,u,v,...cols);
    const draw=(pts,fill,border,weight)=>path(c,pts,fill,border,weight);
    const cut=(pts,color,width)=>draw(pts,null,color,width);
    const flare=(x,y,rx,ry,...cols)=>glow(c,x,y,rx,ry,...cols);
    c.fillStyle=line(0,0,0,478,'#19222d','#374355','#393039','#0b1015');c.fillRect(0,0,920,485);
    flare(694,209,439,380,'#ff9442','#cf471e','#6d3022cb');
    for(let i=0;i<45;i++){
      const x=295+rnd()*655,y=50+rnd()*272;
      flare(x,y,125*rnd()+33,65*rnd()+29,rnd()>.42?'#1c1823a6':'#ff742b47');
    }
    draw('M372 0H558L564 25 508 52 536 70 512 76 468 275 368 300Z','#1d2025ac');
    draw('M841 0h79v240l-67-48-17-99 24-6Z','#201d1f9e');
    chain(c,490,-18,11,.76,.34,'#a75227');
    chain(c,855,-37,10,1.15,-.19,'#db7831');
    haze(c,920,485);
    c.save();c.globalCompositeOperation='lighter';
    for(let i=0;i<250;i++){
      const x=280+rnd()*650,y=rnd()*347;
      const a=rnd();flare(x,y,a*3+1,a*3+1,'#ee5312ab');
    }
    c.restore();
    // 铁砧基座、砧角与炽热的砧面。
    draw('M361 246 690 258 811 219 894 232 876 262 849 282 826 292 819 318Q770 342 796 373L880 411 864 468 480 479 453 446 505 396Q622 361 546 312L496 302Z',line(515,245,527,431,'#b24717','#48251f','#12151c','#282530','#101219'),'#392421',3);
    draw('M710 272 894 232 878 260 849 282 826 292 819 318Q765 350 796 373L880 411 867 476 694 450 676 400Q653 368 710 343L715 308Z',line(671,301,814,407,'#75321d','#261e20','#141319','#332124'));
    draw('M356 234 469 207 559 222 676 214 822 204 894 232 711 280 535 268 491 257Z',line(390,230,875,223,'#615048','#ed7234','#ffb341','#fff4bc','#f7ac53','#bd4a16'),'#ffad53',1.7);
    draw('M356 234 492 257 535 268 711 280 705 318 540 302 487 292 Q412 278 356 234',line(555,250,549,307,'#cb6d31','#a64c24','#572618','#2c1c1c'));
    cut('M357 234 488 256 536 267 709 279 767 266 775 267 893 232','#ffd88a',3.4);
    cut('M380 245 483 260 528 273 684 283M709 280 707 319 562 307M842 256 778 272','#dd6725',2);
    cut('M503 294 551 302 568 315M706 326 659 339 630 364 636 394 669 410','#a8472194',2);
    draw('M559 310 589 343 570 373 591 349 600 339 573 317Z','#ba461d60');
    draw('M694 335 668 347 658 385 690 405 680 383 681 356Z','#070f14bb');
    for(let i=0;i<94;i++){
      const x=382+rnd()*475,y=252+rnd()*43;
      cut([x,y,x+17*rnd()+2,y-rnd()*3],rnd()>.4?'#421d1465':'#ffb65764',rnd()*1.14);
    }
    // 高温铁坯，前端拉薄，反光从锤击点向两侧衰减。
    draw('M461 244 797 203 889 216 641 265 480 253Z',line(474,234,821,220,'#d64012','#ff791b','#ffd831','#ffae20','#d64713'),'#ff8224',3);
    draw('M464 242 778 207 841 213 642 260Z','#fff9ad');
    draw('M465 245 642 260 872 217 645 269 475 252Z','#ff670c');
    c.save();c.translate(639,155);c.rotate(-.38);
    // 厚实的锤柄与包铜箍。
    draw('M39-29 384-47 390-10 349 8 72 26Z',line(0,-28,0,20,'#503323','#1b1a1b','#4e3023','#ba5b22'),'#151317',4);
    for(let i=0;i<12;i++){
      const x=i*22+113;
      draw([x,-31-i,x+19,-29-i,x+7,22-i,x-11,24-i],line(x,-32,x+2,22,'#63432c','#34241c','#130e0f','#592b1e'),'#1e1613',2);
      cut([x,-26-i,x-9,20-i],'#d591524d',2);
    }
    draw('M72-39 119-37 111 28 69 33Z',line(86,-36,84,35,'#725446','#c58c50','#51402f','#3e251a','#f58631'),'#231914',3);
    cut('M85-39 82 31M109-39 103 28','#221710',5);
    // 锤头的正面、受光侧面和铆接装饰。
    draw('M-91-98 -34-121 74-98 91-74 80 49 91 67 71 92 -48 99 -93 71 -103-71Z',line(-20,-108,9,93,'#737480','#1b2028','#171920','#633222','#e5843b'),'#241c1e',4);
    draw('M-91-98 -34-121 75-98 91-74 -40-64Z',line(-28,-116,-20,-63,'#7e8287','#465269','#101828'));
    draw('M-92-97 -39-69 -40 75 -60 92 -96 68 -101-68Z',line(-103,-25,-39,72,'#24232b','#483031','#912e15','#ff942f'),'#ba6037',1.8);
    draw('M-39-64 90-74 78 48 89 67 72 91 -58 98 -39 72Z',line(4,-71,48,82,'#404557','#212737','#1b1b21','#3a211c','#964421'),'#27202a',2);
    draw('M-38-65 88-74 76-53 -29-47Z',line(0,-75,1,-50,'#b5895d','#403536','#c88a44'));
    draw('M-35 48 79 38 89 66 -45 77Z',line(3,46,4,76,'#8c4a21','#d2823c','#76331d','#f5a03d'),'#3e2517',2);
    draw('M-98 30 -35 48 -44 76 -98 55Z',line(-101,30,-45,73,'#3d2321','#7b361c','#d5591a'));
    draw('M-34-44 -12-47 -16 43 -37 46Z',line(-31,0,-10,0,'#9d4c2b','#522d1c','#c98343'));
    draw('M57-53 74-55 66 37 49 39Z',line(50,0,74,0,'#9d653c','#513021','#493628'));
    cut('M-40-65 -45 66 -57 95 70 89 79 75M-40-65 84-75','#ffb85c',2.3);
    cut('M-57 98 65 92M-99 59 -57 98','#ffd756',3.2);
    draw('M-94-62 -57-42 -59 29 -92 12Z','#23191dcf','#ac4921',2);
    for(let i=0;i<5;i++)cut([-87,-47+12*i,-64,-34+12*i],'#e0642d96',2);
    draw('M21-43 51-6 19 36 -9-4Z','#7c4624','#b27d49',2);
    draw('M21-36 45-6 19 28 -4-5Z','#272129','#4e301b',2);
    draw('M21-27 32-8 20 19 8-6 18-16 15-5 20 3 24-8Z','#ffa024');
    for(const [x,y] of [[-25,-31],[-27,34],[64,-44],[58,28],[3,58],[52,52]]){
      c.fillStyle='#391a11';c.beginPath();c.arc(x,y,6,0,Math.PI*2);c.fill();
      c.fillStyle=line(x-2,y+5,x,y-5,'#fb9e42','#9b572d','#201419');c.beginPath();c.arc(x,y,4,0,Math.PI*2);c.fill();
    }
    for(let i=0;i<85;i++){
      const x=rnd()*140-81,y=rnd()*130-60;
      cut([x,y,x+rnd()*8,y-2-rnd()*4],i%2?'#edb4823b':'#1c0f17a6',rnd()*2+.2);
    }
    c.restore();
    c.save();c.globalCompositeOperation='lighter';
    flare(627,255,256,75,'#ff8a17b3','#ff4c0a50');
    flare(624,259,99,37,'#fff1c5','#ff8a2e9c');
    for(let i=0;i<328;i++){
      const a=Math.PI*(rnd()*.98+.01),d=16+rnd()**1.7*330;
      const x=622+Math.cos(a)*d*1.23,y=259-Math.sin(a)*d*.9+d*d*.0006;
      if(y<179&&x>537&&x<727)continue;
      const b=rnd()**2,k=rnd()*b*.16;
      cut([x,y,x+(x-620)*k,y+(y-236)*k],i%5?'#ff6416c7':'#fddb88',.6+b*2.4);
      if(b>.5)flare(x,y,10*b,10*b,'#ff4914b0');
    }
    c.restore();
    c.fillStyle=line(0,0,630,0,'#0c1016','#0d1319fe','#10161df3','#0e141bcc','#10131944','#0a0c1200');c.fillRect(0,0,920,485);
    c.fillStyle=line(0,288,0,483,'#0e141800','#100f1577','#0f1119f2');c.fillRect(0,280,920,205);
    grain(c,920,485,.72);
  }

  function paint(){
    w=innerWidth;h=innerHeight;seed=61072;
    const c=fit(scene,w,h,Math.min(devicePixelRatio||1,1.5));
    fit(dust,w,h);
    const bg=linear(c,0,0,0,h,'#0e1722','#344052','#6a656d','#63433a','#241d20','#0b1018');
    c.fillStyle=bg;c.fillRect(0,0,w,h);
    glow(c,0,h*.46,w*.46,h*.53,'#a64c34c4','#641c186e');
    glow(c,w,h*.43,w*.5,h*.49,'#ffbb7a7a','#a9634745');
    for(let i=0;i<65;i++){
      const x=w*rnd(),y=h*rnd()*.69;
      glow(c,x,y,(.09+.18*rnd())*w,h*(.015+rnd()*.09),rnd()>.55?'#17202d52':'#96645734');
    }
    haze(c,w,h,1.2);
    function ridge(base,height,rough,color,light){
      const n=Math.ceil(w/5),tops=[base,base];
      function divide(lo,hi,amp){
        if(hi-lo<=1)return;
        const mid=(lo+hi)>>1;
        tops[mid]=(tops[lo]+tops[hi])/2+(rnd()-.5)*amp;
        divide(lo,mid,amp*.59);divide(mid,hi,amp*.59);
      }
      for(let i=0;i<=n;i+=32){
        tops[i]=base-height*(.3+.7*rnd());if(i)divide(i-32,i,rough);
      }
      const end=(n>>5)*32;tops[n]=base-height*rnd();divide(end,n,rough);
      const pts=[0,h];for(let i=0;i<=n;i++)pts.push(i*w/n,tops[i]);
      pts.push(w,h);const mask=path(c,pts,color);
      if(!light)return;
      c.save();c.clip(mask);
      for(let i=0;i<=n;i++){
        if(rnd()>.6)continue;
        const x=i*w/n,y=tops[i],dx=(rnd()-.58)*h*.16,dy=(.05+rnd()*.23)*h;
        c.globalAlpha=rnd()*.39;
        path(c,[x,y-1,x+dx*.3+6,y+dy*.22,x+dx*.43+14,y+dy*.32,x+dx,y+dy,x+dx*.7-8,y+dy*.39],light);
      }
      c.restore();
    }
    function fortress(X,Y,scale){
      c.save();c.translate(X,Y);c.scale(scale,scale);
      for(let i=0;i<11;i++){
        const x=(rnd()-.5)*246,y=38-rnd()*78;
        const r=rnd()*19+9,t=r*2+rnd()*63;
        path(c,[x-r*1.5,100,x-r,y,x-r*1.2,y-20,x-r*.75,y-16,x-r*.6,y-t*.42,x-r*.46,y-t*.33,x+2,y-t,x+r*.25,y-t*.55,x+r*.42,y-t*.64,x+r*.77,y-12,x+r,y-23,x+r,y,x+r*1.21,85],'#383038');
        path(c,[x,y-t,x+r*.75,y-8,x+r*.85,y+48,x+2,y+20],'#523a39');
        for(let j=0;j<4;j++)if(rnd()>.21){
          c.fillStyle='#ff9757a6';c.fillRect(x+rnd()*r*.6,y+j*10,1+rnd(),4);
        }
      }
      c.restore();
    }
    ridge(h*.56,h*.21,h*.11,'#433b46ab','#b17964');
    fortress(w*.968,h*.457,h*.00117);fortress(w*.02,h*.476,h*.00095);
    ridge(h*.62,h*.164,h*.102,'#292735de','#934d3e');
    glow(c,w*.98,h*.5,h*.45,h*.36,'#fb99537a','#e843132b');
    glow(c,0,h*.48,h*.37,h*.4,'#f85d274d','#831c0c19');
    ridge(h*.706,h*.157,h*.102,'#221f29','#7a5550');
    // 峭壁、锻炉与燃烧的沟壑。
    for(let i=0;i<175;i++){
      const x=rnd()*w,y=(.56+rnd()*.18)*h;
      glow(c,x,y,7*rnd()+2,8*rnd()+2,'#f3501973');
      c.fillStyle='#ffd38499';c.fillRect(x,y,rnd()*1.8,1+rnd()*1.8);
    }
    ridge(h*.77,h*.105,h*.104,'#161821','#802b15');
    glow(c,0,h*.775,h*.29,h*.24,'#f25720bd','#b228115c');
    glow(c,w,h*.774,h*.38,h*.26,'#ff89048c','#d9351046');
    ridge(h*.888,h*.137,h*.126,'#0f131b','#af4217');
    // 两侧悬垂的铁链和破损的红色铸坊旗。
    c.save();c.scale(h/930,h/930);
    const span=w/h*930;
    chain(c,span-125,-22,19,.89,-.34,'#97513c');
    chain(c,138,-31,21,.69,.42,'#b46541');
    chain(c,span+28,36,12,1.36,.25,'#9f5e3a');
    const flag=path(c,'M-11 36 78 77 62 212 43 233 55 230 41 342 26 400 28 357 18 373 6 409 6 353 -18 466Z',linear(c,-8,125,74,137,'#160f1c','#6b2220','#43131a','#9e3524'),'#331f25',2);
    c.save();c.clip(flag);
    path(c,'M61 69 30 388 M65 71 34 396',null,'#c7764a6b',1.5);
    path(c,'M45 148 16 174 7 245 34 219Z M33 179 26 208 18 214 22 185Z',null,'#b05b365e',3);
    for(let i=0;i<170;i++){
      const x=rnd()*82,y=100+rnd()*275;
      path(c,[x,y,x-1,y+8*rnd(),x-4,y+12*rnd()],'#08091b4e');
    }
    c.restore();
    for(const right of [0,1]){
      c.save();if(right){c.translate(span,0);c.scale(-1,1)}
      for(let j=0;j<9;j++){
        const x=rnd()*143,y=670+rnd()*218,l=(j%3===0?220:86)*rnd()+41;
        path(c,[x+10,950,x-22,y+12,x-13,y+13,x-28,y-l,x-11,y-l*.66,x+6,y-29,x+22,y+36,x+44,948],j%2?'#11121a':'#1c181e');
        path(c,[x-28,y-l,x-11,y-l*.66,x+8,y-29,x-1,y-37],j%2?'#ab452544':'#ff6f293d');
      }
      c.restore();
    }
    c.restore();
    const shade=linear(c,0,0,0,h,'#05080fb0','#03091027','#080c183e','#05070ba9');
    c.fillStyle=shade;c.fillRect(0,0,w,h);
    c.fillStyle=linear(c,0,h*.82,0,h,'#090e1400','#080a10ed');c.fillRect(0,h*.82,w,h*.18);
    grain(c,w,h,.81);
    particles=Array.from({length:Math.floor(Math.min(180,w/7))},()=>({x:rnd()*w,y:rnd()*h,k:rnd(),dx:rnd()*16,a:rnd()*12,v:rnd()*36+11}));
    sparks(performance.now(),true);
  }
  function sparks(now,once=false){
    if(!once)requestAnimationFrame(sparks);
    if(!once&&(now-last<43||document.hidden||reduce.matches))return;
    const dt=Math.min(.1,(now-last)*.001);last=now;
    const c=dust.getContext('2d');c.clearRect(0,0,w,h);
    for(const p of particles){
      p.y-=dt*p.v;p.a+=dt*.86;p.x+=dt*(Math.sin(p.a)*p.dx+3);
      if(p.y<0||p.x>w){p.y=h*(.72+rnd()*.2);p.x=rnd()*w}
      const a=(.6+.4*Math.sin(p.a*3.7))*Math.min(1,p.y*3/h);
      const size=p.k*1.5+.5;c.globalAlpha=a;
      c.fillStyle=p.k>.6?'#ffa259':'#e95022';c.beginPath();
      c.ellipse(p.x,p.y,.48*size,1.3*size,.4,0,Math.PI*2);c.fill();
      if(p.k>.51)glow(c,p.x,p.y,4*size,4*size,'#ed4b1b99');
    }
    c.globalAlpha=1;
  }
  forge();paint();
  requestAnimationFrame(sparks);
  window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(paint,132)});
})();
