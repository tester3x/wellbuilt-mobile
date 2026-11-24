const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'..');
test('legacy administrator provisioning cannot perform any action',()=>{
 const r=cp.spawnSync(process.execPath,['scripts/register-admin.js'],{cwd:root,encoding:'utf8',env:{...process.env,ADMIN_PASSCODE:'synthetic-do-not-log',FIREBASE_DATABASE_URL:'https://example.invalid'}});
 assert.notEqual(r.status,0);assert.match(r.stderr,/BLOCKED/);assert.equal(r.stdout,'');
 assert.ok(!fs.readFileSync(path.join(root,'scripts/register-admin.js'),'utf8').includes('fetch('));
});
test('no bundled PIN account or operational export remains in the current tree',()=>{
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'src/config/drivers.json'))).drivers,[]);
 const files=cp.execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
 const dumps=files.filter(f=>/scratchpadprocessed\.json$|temp_(atlas1|processed|rejected)\.json$/i.test(f)&&fs.existsSync(path.join(root,f)));
 assert.deepEqual(dumps,[]);
});
test('hash interoperability script uses a synthetic fixture and logs no input',()=>{
 const source=fs.readFileSync(path.join(root,'scripts/test-hash.js'),'utf8');assert.match(source,/synthetic-interoperability-fixture-not-a-credential/);assert.doesNotMatch(source,/console\.log\([^\n]*,\s*(passcode|fixture)/);
});
