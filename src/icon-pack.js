// 只处理用户主动选择的本地图片。ZIP 直接从内存读取，不写入目录，也不执行包内文件。
(() => {
  'use strict';
  const {items}=globalThis.ForgeDB;
  const rankIds=Object.freeze({guide:'rank_guide',expert:'rank_expert'});
  const isIcon=id=>Object.hasOwn(items,id)||id===rankIds.guide||id===rankIds.expert;
  const aliases = new Map();
  const norm = str=>str.normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g,'');
  for(const it of Object.values(items)) {
    for(const name of [it.id,it.en,it.name,...it.aliases]) {
      const key=norm(name);
      if(key)aliases.set(key,it.id);
    }
  }
  const extra = {
    rank_guide:['SeasonalRank3-1','rank_guide','中军','中军模式','Crusader'],
    rank_expert:['SeasonalRankTop0','rank_expert','冠绝一世','冠绝','冠绝模式','Immortal'],
    power_treads:['power treads strength','power treads agility','power treads intelligence','power treads default'],
    boots:['brown boots'], magic_wand:['wand'],ultimate_scepter:['aghanims','scepter'],
    greater_crit:['buriza'],sange_and_yasha:['sand y','sange yasha'],kaya_and_sange:['kaya sange'],
    yasha_and_kaya:['yasha kaya'],blight_stone:['orb_of_blight','blight_stone'],
    berserkers_sabatons:['sabatons_of_mordiggian','mordiggian_sabatons','mordiggian_s_boots'],
    blitz_knuckles:['blitzknuckles'],diadem:['冠冕','王冕'],boots_of_elves:['band_of_elvenskin','band_of_elvinskin'],
    bfury:['battle_fury']
  };
  for(const [id,words] of Object.entries(extra))if(isIcon(id))for(const word of words)aliases.set(norm(word),id);
  function fileLabel(name) {
    let leaf=String(name).split(/[\\/]/).pop().split(/[?#]/)[0];
    try{leaf=decodeURIComponent(leaf)}catch{}
    return leaf;
  }
  function identify(name) {
    let file=fileLabel(name).replace(/\.(?:png|webp|jpe?g|avif|gif)$/i,'').replace(/\s*\(\d+\)$/,'');
    if(/(^|[_ .-])recipe([_ .-]|$)/i.test(file))return null;
    file=file.replace(/^\d+px[-_]/i,'').replace(/@\d+x$/i,'');
    let word=norm(file.replace(/^(?:items|inv)[-_ ]+/i,''));
    for(let round=0;round<7;round++){
      if(aliases.has(word))return aliases.get(word);
      const head=word.replace(/^(?:dota2|itemicon|item|icon|image|dota)/,'');
      if(aliases.has(head))return aliases.get(head);
      const trimmed=head.replace(/(?:icon|item|items|inventory|dota2|dota|png|webp|jpeg|jpg|large|small|lg|md|sm|hd|hq|vtex|vtexc|\d{2,4}x\d{2,4})$/,'');
      if(trimmed===word)break;
      word=trimmed;
    }
    return null;
  }
  const maxPic=6*1024*1024, maxPack=128*1024*1024, maxTotal=48*1024*1024;
  const picture = name=>/\.(png|webp|jpe?g|avif|gif)$/i.test(fileLabel(name));
  const crcTable=Uint32Array.from({length:256},(_,n)=>{
    let c=n;
    for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;
    return c;
  });
  function crc32(bytes) {
    let c=0xffffffff;
    for(const v of bytes)c=crcTable[(c^v)&255]^(c>>>8);
    return (c^0xffffffff)>>>0;
  }
  async function inflate(data,size) {
    if(typeof DecompressionStream==='undefined')throw Error('当前浏览器不支持 ZIP，请解压后导入图片文件夹。');
    const ds=new DecompressionStream('deflate-raw');
    const reader=new Blob([data]).stream().pipeThrough(ds).getReader();
    const arr=new Uint8Array(size);
    let n=0;
    while(true){
      const part=await reader.read();
      if(part.done)break;
      if(n+part.value.length>size){await reader.cancel();throw Error('ZIP 图片大小异常');}
      arr.set(part.value,n);
      n+=part.value.length;
    }
    if(n!==size)throw Error('ZIP 条目不完整');
    return arr;
  }
  function unzip(buffer) {
    if(buffer.byteLength>maxPack)throw Error('ZIP 超过 128 MB，请直接选择图片文件夹。');
    const v=new DataView(buffer), u16=p=>v.getUint16(p,true), u32=p=>v.getUint32(p,true);
    let p=v.byteLength-22;
    while(p>=Math.max(0,v.byteLength-65557) && (u32(p)!==0x06054b50 || p+22+u16(p+20)!==v.byteLength))p--;
    if(p<Math.max(0,v.byteLength-65557) || u16(p+4) || u16(p+6))throw Error('无法读取 ZIP，请解压后选择文件夹。');
    const entries=u16(p+10),end=p;
    p=u32(p+16);
    if(entries>16000 || p>end)throw Error('请解压后只选择装备图片目录。');
    const files=[];
    for(let j=0;j<entries;j++) {
      if(p+46>end || u32(p)!==0x02014b50)throw Error('压缩包目录损坏，请解压后再试。');
      const flags=u16(p+8),type=u16(p+10),sum=u32(p+16),size=u32(p+24),length=u32(p+20);
      const pathLen=u16(p+28),h=u32(p+42);
      const raw=new Uint8Array(buffer,p+46,pathLen);
      let name=new TextDecoder().decode(raw);
      if(!(flags&2048) && name.includes('�')) {try{name=new TextDecoder('gb18030').decode(raw)}catch{}}
      p+=46+pathLen+u16(p+30)+u16(p+32);
      if(!picture(name) || /(?:^|\/)(?:__MACOSX|\.)/.test(name))continue;
      files.push({name,size,read:async()=>{
        if(!size || size>maxPic || flags&1 || (type!==0 && type!==8))throw Error('图片过大、已加密或格式不支持');
        if(h+30>end || u32(h)!==0x04034b50)throw Error('图片条目无效');
        const offset=h+30+u16(h+26)+u16(h+28);
        if(offset+length>end)throw Error('图片条目不完整');
        const packed=new Uint8Array(buffer,offset,length);
        const out=type===0?packed:await inflate(packed,size);
        if(out.length!==size || crc32(out)!==sum)throw Error('图片校验错误');
        return out;
      }});
    }
    return files;
  }
  function mime(b) {
    if(b[0]===137 && b[1]===80 && b[2]===78 && b[3]===71) return 'image/png';
    if(b[0]===255 && b[1]===216 && b[2]===255) return 'image/jpeg';
    const str=String.fromCharCode(...b.slice(0,16));
    if(str.startsWith('RIFF') && str.slice(8,12)==='WEBP')return 'image/webp';
    if(str.startsWith('GIF8'))return 'image/gif';
    if(str.includes('ftypavif')||str.includes('ftypavis'))return 'image/avif';
    return null;
  }
  async function readImage(entry) {
    if(!entry.size || entry.size>maxPic)throw Error('单张图片需小于 6 MB');
    const bytes=await entry.read(), type=mime(bytes);
    if(!type)throw Error('文件不是支持的图片');
    const blob=new Blob([bytes],{type});
    const url=URL.createObjectURL(blob);
    const sample=new Image();
    try{
      sample.src=url;await sample.decode();
      if(!sample.naturalWidth || sample.naturalWidth>4096 || sample.naturalHeight>4096)throw Error('图片尺寸过大');
    } finally {URL.revokeObjectURL(url)}
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(Error('无法读取图片'));
      reader.readAsDataURL(blob);
    });
  }
  async function scan(files,override,progress=()=>{}) {
    const candidates=new Map(), unmatched=[], errors=[];
    let skipped=0;
    for(const input of files){
      if(/^\./.test(input.name))continue;
      let list=[];
      if(/\.zip$/i.test(input.name)){
        if(input.size>maxPack)throw Error('ZIP 超过 128 MB，请解压后选择文件夹。');
        list=unzip(await input.arrayBuffer());
      }else if(picture(input.name)){
        list=[{name:input.name,size:input.size,read:async()=>new Uint8Array(await input.arrayBuffer())}];
      }else {skipped++;continue;}
      for(const entry of list) {
        const id=override||identify(entry.name);
        if(!id){unmatched.push(fileLabel(entry.name));continue;}
        if(entry.size>maxPic || !entry.size){errors.push(fileLabel(entry.name));continue;}
        const prev=candidates.get(id);
        if(!prev || prev.size<entry.size)candidates.set(id,entry);
        if(prev)skipped++;
      }
    }
    let total=0,i=0;
    const icons=Object.create(null);
    for(const [id,e] of candidates) {
      total+=e.size;
      if(total>maxTotal)throw Error('图片合计超过 48 MB，请分批导入或选择小图。');
      progress(++i,candidates.size);
      try{icons[id]=await readImage(e)}catch{errors.push(fileLabel(e.name))}
    }
    return {icons,unmatched,skipped,errors};
  }
  function safePack(value) {
    const found=Object.create(null);
    for(const [id,uri] of Object.entries(value||{})){
      if(isIcon(id) && typeof uri==='string' && /^data:image\/(png|jpeg|webp|avif|gif);base64,[a-z0-9+/=]+$/i.test(uri))found[id]=uri;
    }
    return found;
  }
  const slot='icons-v1';
  function access(write,data) {
    return new Promise((resolve,reject)=>{
      const ref=indexedDB.open('arcane-forge-icons',1);
      ref.onupgradeneeded=()=>ref.result.createObjectStore('library');
      ref.onerror=()=>reject(ref.error);
      ref.onblocked=()=>reject(Error('图标库正在被占用'));
      ref.onsuccess=()=>{
        const db=ref.result, tx=db.transaction('library',write?'readwrite':'readonly');
        const shelf=tx.objectStore('library');
        const task=write?shelf.put(data,slot):shelf.get(slot);
        tx.oncomplete=()=>{db.close();resolve(task.result)};
        tx.onabort=()=>{db.close();reject(tx.error)};
      };
    });
  }
  async function restore() {
    try{return safePack(await access(false))}catch{return {}}
  }
  async function save(icons) {
    try{await access(true,safePack(icons));return true}catch{return false}
  }
  globalThis.ForgeArt={rankIds,identify,scan,restore,save,safePack,unzip,crc32};
})();
