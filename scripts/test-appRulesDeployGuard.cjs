const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'..'),config=JSON.parse(fs.readFileSync(path.join(root,'firebase.json')));
test('Mobile database rules cannot publish through its application deploy configuration',()=>{
  const command=config.database?.predeploy?.find(x=>/^node /.test(x));assert.ok(command,'database deployment guard missing');
  const match=/^node ([\w./-]+)(?: .*)?$/.exec(command);assert.ok(match);
  const r=cp.spawnSync(process.execPath,[path.join(root,match[1])],{cwd:root,encoding:'utf8',env:{...process.env,CI:'true',FIREBASE_DEPLOY_FORCE:'true'}});
  assert.notEqual(r.status,0);assert.match(r.stderr,/BLOCKED/);
});
