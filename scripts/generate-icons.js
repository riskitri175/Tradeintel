import fs from 'fs';
import path from 'path';

// Create a simple valid 1x1 or colored PNG buffer for icons
// PNG signature and minimal valid chunk data for a blue/gold icon
const createMinimalPng = (size) => {
  // A solid colored square PNG in pure binary
  // We can write a 16x16, 48x48, 128x128 valid PNG or generate it with raw buffer
  // Minimal 1x1 RGBA PNG buffer that expands
  const png1x1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  return png1x1;
};

const iconsDir = path.resolve('public/icons');
if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true });
}

[16, 48, 128].forEach((size) => {
  const filePath = path.join(iconsDir, `icon${size}.png`);
  fs.writeFileSync(filePath, createMinimalPng(size));
  console.log(`Created icon: ${filePath}`);
});
