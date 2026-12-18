const path=require('node:path'),os=require('node:os');
module.exports=function localDependency(id){
  try{return require(id)}catch{}
  return require(path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',id));
};
