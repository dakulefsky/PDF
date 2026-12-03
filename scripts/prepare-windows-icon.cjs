const fs = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const iconsDir = path.join(root, 'icons');

async function main() {
  const sources = [
    { file: 'otzar-icon-192.png', size: 192 },
    { file: 'otzar-icon-512.png', size: 512 }
  ];
  const images = await Promise.all(sources.map(async source => {
    const bytes = await fs.readFile(path.join(iconsDir, source.file));
    const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (bytes.length < 24 || !bytes.subarray(0, 8).equals(pngSignature)) {
      throw new Error('Invalid PNG app icon: ' + source.file);
    }
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    if (width !== source.size || height !== source.size) {
      throw new Error(source.file + ' must be ' + source.size + '×' + source.size + ' pixels; found ' + width + '×' + height + '.');
    }
    return { size: source.size, bytes };
  }));
  const headerSize = 6 + images.length * 16;
  let offset = headerSize;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  images.forEach((image, index) => {
    const entry = 6 + index * 16;
    header.writeUInt8(image.size >= 256 ? 0 : image.size, entry);
    header.writeUInt8(image.size >= 256 ? 0 : image.size, entry + 1);
    header.writeUInt8(0, entry + 2);
    header.writeUInt8(0, entry + 3);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.bytes.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.bytes.length;
  });
  await fs.writeFile(path.join(iconsDir, 'otzar-icon.ico'), Buffer.concat([header, ...images.map(image => image.bytes)]));
  process.stdout.write('Prepared multi-resolution Windows app icon.\\n');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
