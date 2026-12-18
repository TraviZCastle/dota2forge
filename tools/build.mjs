import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import '../src/items.js';
import '../src/icon-pack.js';
const project=fileURLToPath(new URL('../',import.meta.url));
const read=name=>readFileSync(project+'src/'+name,'utf8').trim();
const readData=name=>JSON.parse(readFileSync(project+'assets/'+name,'utf8'));
const raw=readData('catalog.json'), names=readData('names.json'),db=globalThis.ForgeDB;
const data={catalog:{items:raw.items.map(({slug,name,internal,cost,recipes,fee})=>({slug,name,internal,category:db.items[db.bySlug[slug]].category,cost,recipes,fee}))},names};
const endpoint=JSON.parse(readFileSync(project+'cloud/config.json','utf8')).endpoint;
assert.match(endpoint,/^https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\/forge-api$/);
const scriptHead='globalThis.ForgeEndpoint='+JSON.stringify(endpoint)+';globalThis.ForgeSource='+JSON.stringify(data)+';';
const verifiedImage=meta=>{
  const bytes=readFileSync(project+'assets/original/'+meta.file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),meta.sha256,meta.file);
  return 'data:image/png;base64,'+bytes.toString('base64');
};
const pack=Object.fromEntries(raw.items.map(it=>[db.bySlug[it.slug],verifiedImage(it.asset)]));
assert.equal(Object.keys(pack).length,Object.keys(db.items).length);
const styles=['game.css','modal.css','mobile.css','lobby.css'].filter(f=>existsSync(project+'src/'+f)).map(read).join('\n');
const code=[scriptHead,"globalThis.ForgeScroll='"+verifiedImage(raw.recipe)+"';",...['items.js','engine.js','icon-pack.js','scene.js','app.js','dialogs.js','remember.js','lobby.js','controls.js'].map(read)].join('\n');
new vm.Script(code);
if (/<\/script>/i.test(code))throw Error('script end tag inside app');
const html=read('shell.html').replace('__CLOUD_ORIGIN__',new URL(endpoint).origin).replace('/* STYLE */',()=>styles).replace('<!-- SYMBOLS -->',()=>read('symbols.svg')).replace('<!-- SCRIPTS -->',()=>'<script>\n'+code+'\n</script>').replace('type="application/json">{}',()=>'type="application/json">'+JSON.stringify(pack));
const web=process.argv.includes('--web');
const output=web?project+'dist/':project;
if(web)mkdirSync(output,{recursive:true});
writeFileSync(output+'index.html',html+'\n');
if(!web){
  mkdirSync(project+'docs/',{recursive:true});
  mkdirSync(project+'qa/',{recursive:true});
  const rows=Object.values(db.items).map(x=>[x.name,x.en,x.slug+'.png',x.crafted?'成品':db.materials.includes(x.id)?'材料':'旧版物品'].join(','));
  writeFileSync(project+'docs/icon-names.csv','\uFEFF中文名,英文名,原始文件名,类型\r\n'+rows.join('\r\n')+'\r\n');
}
console.log(web?'dist/index.html':'index.html',Buffer.byteLength(html)+1,'bytes ·',db.base.length,'basic items ·',db.outputs.length,'outputs ·',db.recipes.length,'recipes ·',Object.keys(pack).length+1,'verified PNG files');
