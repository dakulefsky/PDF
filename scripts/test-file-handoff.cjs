const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs/promises');const path=require('node:path');const os=require('node:os');const {validatePdfPath,MAX_PDF_BYTES}=require('../desktop/file-handoff.cjs');
test('receiver checks Unicode PDF path, header, existence and regular-file status',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'otzar-handoff-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const file=path.join(root,'ספר & notes.pdf');await fs.writeFile(file,'%PDF-1.7\n');assert.equal(await validatePdfPath(file),file);
 await fs.writeFile(file,'not a PDF');await assert.rejects(validatePdfPath(file),/header/);await assert.rejects(validatePdfPath(root),/PDF/);await assert.rejects(validatePdfPath('relative.pdf'),/absolute/);
});
test('oversized sparse file is rejected before reading bytes',async()=>{
 let read=false;await assert.rejects(validatePdfPath(path.resolve('large.pdf'),{stat:async()=>({isFile:()=>true,size:MAX_PDF_BYTES+1}),open:async()=>{read=true;}}),/512/);assert.equal(read,false);
});

test('local asset service still serves the real HTML and JS independently of PDF validation',async t=>{
 const vm=require('node:vm');const http=require('node:http');const {createRequire}=require('node:module');
 const main=path.resolve(__dirname,'../desktop/main.cjs');const actualRequire=createRequire(main);
 let server;
 const electron={app:{setAppUserModelId(){},getPath:()=>os.tmpdir(),getAppPath:()=>path.resolve(__dirname,'..'),setPath(){},requestSingleInstanceLock:()=>false,quit(){}},ipcMain:{handle(){}}};
 const context=vm.createContext({require:(name)=>name==='electron'?electron:name==='electron-updater'?{autoUpdater:{}}:name==='node:http'?{createServer(handler){server=http.createServer(handler);const listen=server.listen.bind(server);server.listen=(_port,host,callback)=>listen(0,host,callback);return server;}}:actualRequire(name),__dirname:path.dirname(main),URL,process,Buffer,console,setTimeout,clearTimeout,setImmediate});
 vm.runInContext(await fs.readFile(main,'utf8'),context,{filename:main});
 await vm.runInContext('startAssetServer()',context);
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 for(const file of ['/desktop/index.html','/reader-app.mjs']) {
  const result=await fetch(base+file);assert.equal(result.status,200,file);const content=await result.text();assert.ok(content.length>1000,file);
 }
});
