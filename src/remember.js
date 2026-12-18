  // 只在主动勾选时保存云端随机会话。localStorage 只放索引，用来在退出时通知其他标签页。
  // 密钥和密文保存在当前浏览器的 IndexedDB 中，不进入导出的游戏 HTML。
  const remembered=(()=>{
    const marker='relic.forge.remember.v1.'+location.pathname;
    const encoder=new TextEncoder();
    const current=()=>{try{return localStorage.getItem(marker)||''}catch{return ''}};
    function entry(mode,task){
      return new Promise((resolve,reject)=>{
        const open=indexedDB.open('arcane-forge-sessions',1);
        open.onupgradeneeded=()=>open.result.createObjectStore('sessions');
        open.onerror=()=>reject(open.error);
        open.onblocked=()=>reject(Error('浏览器无法打开登录记录'));
        open.onsuccess=()=>{
          const db=open.result;
          try{
            const tx=db.transaction('sessions',mode);
            const operation=task(tx.objectStore('sessions'));
            tx.oncomplete=()=>resolve(operation.result);
            tx.onabort=()=>reject(tx.error);
          }catch(e){reject(e)}
          finally{db.close()}
        };
      });
    }
    function forget(id){
      if(!id)return;
      try{if(current()===id)localStorage.removeItem(marker)}catch{}
      // 先同步移除索引，即使在请求完成前关闭窗口也不会继续自动登录。
      return entry('readwrite',store=>store.delete(id)).catch(()=>{});
    }
    function parameters(id,iv){
      return {name:'AES-GCM',iv,additionalData:encoder.encode(ForgeEndpoint+'|'+marker+'|'+id)};
    }
    async function save(token){
      const id=crypto.randomUUID(), iv=crypto.getRandomValues(new Uint8Array(12));
      const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
      const sealed=await crypto.subtle.encrypt(parameters(id,iv),key,encoder.encode(token));
      const expires=Date.now()+7*24*60*60*1000;
      await entry('readwrite',store=>store.put({key,iv,sealed,expires},id));
      const old=current();
      try{localStorage.setItem(marker,id)}catch(e){forget(id);throw e}
      if(old)forget(old);
      return id;
    }
    async function read(id){
      const row=await entry('readonly',store=>store.get(id));
      if(!row||!Number.isFinite(row.expires)||row.expires<=Date.now())return '';
      const bytes=await crypto.subtle.decrypt(parameters(id,row.iv),row.key,row.sealed);
      const token=new TextDecoder().decode(bytes);
      return /^[a-f0-9]{64}$/.test(token)?token:'';
    }
    return {marker,current,save,read,forget};
  })();
