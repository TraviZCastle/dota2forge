// 离线 UI 回归使用的临时接口。真实接口另由 online.cjs、cloud.cjs 检查。
const crypto=require('node:crypto');
const {endpoint}=require('../cloud/config.json');
require('../src/items.js');require('../src/engine.js');
const G=ForgeGame;
const oldRules=Object.fromEntries([1,2,3,4,5,6].map(n=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../cloud/engine-v'+n+'.js'),'utf8');
 return [n,require('node:vm').runInNewContext(source+'\nglobalThis.ForgeGame',{ForgeDB})];
}));
const headers={'access-control-allow-origin':'null','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'x-forge-session,content-type','content-type':'application/json;charset=utf-8'};
const account='本地测试';
async function attach(page,shared){
 const state=shared||{account,oldRules,rejected:new Set(),readDelay:0,failFinish:false,byId:new Map(),users:new Map(),rows:[],count:0,failNextMe:false,seed:5411,calls:[]};
 await page.route(endpoint,async route=>{
   const r=route.request();
   const send=(data,status=200)=>route.fulfill({status,body:JSON.stringify(data),headers});
   if(r.method()==='OPTIONS')return route.fulfill({status:204,headers});
   const b=r.postDataJSON(),t=r.headers()['x-forge-session'],name=state.users.get(t);
   state.calls.push(b.op);
   if(b.op==='register'||b.op==='login'){
     if(state.rejectSign)return send({error:'账号或密码错误'},401);
     const token=crypto.randomBytes(32).toString('hex');
     state.users.set(token,b.account);
     return send({token,name:b.account});
   }
   if(!name||state.failNextMe&&b.op==='me')return send({error:'请重新登录'},401);
   if(b.op==='me'){
     if(state.offlineMe)return route.abort('internetdisconnected');
     if(state.meDelay)await new Promise(resolve=>setTimeout(resolve,state.meDelay));
     return send({name});
   }
   if(b.op==='logout'){
     if(state.offlineLogout)return route.abort('internetdisconnected');
     state.users.delete(t);return send({ok:true});
   }
   if(b.op==='start'){
     if(b.ruleVersion!==G.RULES.version)return send({error:'游戏规则版本不匹配'},409);
     if(b.pace!==undefined&&b.pace!=='calm')return send({error:'开局参数无效'},400);
     const run={id:crypto.randomUUID(),rule_version:G.RULES.version,seed:state.nextSeed??(state.seed+state.count++),difficulty:b.difficulty,pace:'calm',auto:b.auto};
     state.nextSeed=null;
     state.byId.set(run.id,{...run,name});
     return send(run);
   }
   if(b.op==='origins'){
     if(state.failOrigins)return route.abort('internetdisconnected');
     const run=state.byId.get(b.id);
     if(run?.name!==name)return send({error:'对局编号不匹配'},404);
     const forged=G.legacySources(run,b.moves,state.oldRules);
     return forged?send({forged}):send({error:'未能恢复本局'},422);
   }
   if(b.op==='finish'){
     if(state.failFinish)return route.abort('internetdisconnected');
     if(state.rejected.has(b.id))return send({error:'暂时无法验证本局'},422);
     const run=state.byId.get(b.id);
     if(run?.name!==name)return send({error:'对局编号不匹配'},404);
     const result=G.replay(run,b.moves,state.oldRules);
     if(!result)return send({error:'回放失败'},422);
     if(!state.rows.find(r=>r.id===b.id))state.rows.unshift({...run,...result,date:new Date().toISOString()});
     return send(result);
   }
   if(b.op==='achievements'){
     if(state.readDelay)await new Promise(resolve=>setTimeout(resolve,state.readDelay));
     if(state.failAchievements)return route.abort('internetdisconnected');
     if(state.oldAchievements)return send({error:'不支持的操作'},400);
     const items=state.rows.filter(row=>row.name===name&&row.date).flatMap(row=>
       Object.keys(row.equipment).filter(id=>ForgeDB.items[id]?.crafted&&row.equipment[id]>0));
     return send({items:[...new Set(items)]});
   }
   if(b.op==='scores'){
     if(state.readDelay)await new Promise(resolve=>setTimeout(resolve,state.readDelay));
     const rows=state.rows.filter(r=>(b.scope==='all'||name===r.name)&&r.difficulty===b.difficulty).sort((a,b)=>b.score-a.score||b.date.localeCompare(a.date)||String(b.id).localeCompare(String(a.id)));
     const offset=b.cursor?.n||0,next=b.scope==='all'&&rows.length>offset+10?{n:offset+10}:null;
     return send({entries:rows.slice(offset,offset+10),next});
   }
   return send({error:'未知操作'},400);
 });
 return state;
}
async function sign(page,user=account){
 const signField=page.locator('#account-name');
 await signField.fill(user);
 await page.locator('#password').fill('only-for-offline-checks');
 await page.locator('#sign-button').click();
 await page.locator('#lobby').waitFor();
}
async function enter(page,file){
 await page.goto(file);
 await page.locator('#access:not([hidden]),#lobby:not([hidden])').first().waitFor();
 if(await page.locator('#access').isVisible())await sign(page);
 await page.locator('#lobby').waitFor();
 await page.locator('[data-home=start]').click();
 await page.locator('#game').waitFor();
}
// --web 仍断网运行，读取本地 dist 构建，避免覆盖正在使用的单文件版。
const file=require('node:url').pathToFileURL(require('node:path').resolve(__dirname,process.argv.includes('--web')?'../dist/index.html':'../index.html')).href;
module.exports={attach,enter,sign,endpoint,oldRules,file};
