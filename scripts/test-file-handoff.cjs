const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs/promises');const path=require('node:path');const os=require('node:os');const {validatePdfPath,MAX_PDF_BYTES}=require('../desktop/file-handoff.cjs');
test('receiver checks Unicode PDF path, header, existence and regular-file status',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'otzar-handoff-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const file=path.join(root,'ספר & notes.pdf');await fs.writeFile(file,'%PDF-1.7\n');assert.equal(await validatePdfPath(file),file);
 await fs.writeFile(file,'not a PDF');await assert.rejects(validatePdfPath(file),/header/);await assert.rejects(validatePdfPath(root),/PDF/);await assert.rejects(validatePdfPath('relative.pdf'),/absolute/);
});
test('oversized sparse file is rejected before reading bytes',async()=>{
 let read=false;await assert.rejects(validatePdfPath(path.resolve('large.pdf'),{stat:async()=>({isFile:()=>true,size:MAX_PDF_BYTES+1}),open:async()=>{read=true;}}),/512/);assert.equal(read,false);
});
