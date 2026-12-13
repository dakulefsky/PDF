'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const MAX_PDF_BYTES = 512 * 1024 * 1024;
async function validatePdfPath(value, io = fs) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes('\0') || path.extname(value).toLowerCase() !== '.pdf') throw new Error('Choose an absolute path to a PDF document.');
  const info = await io.stat(value);
  if (!info.isFile() || info.size === 0) throw new Error('The selected PDF is empty or is not a file.');
  if (info.size > MAX_PDF_BYTES) throw new Error('This PDF exceeds the 512 MiB desktop import limit.');
  const input = await io.open(value, 'r');
  try {
    const buffer = Buffer.alloc(1024);const { bytesRead } = await input.read(buffer,0,buffer.length,0);
    if (!/%PDF-\d\.\d/.test(buffer.subarray(0,bytesRead).toString('latin1'))) throw new Error('The selected file does not contain a PDF header.');
  } finally { await input.close(); }
  return path.resolve(value);
}
module.exports = { validatePdfPath, MAX_PDF_BYTES };
