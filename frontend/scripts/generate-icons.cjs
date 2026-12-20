// Generate PWA icons from an SVG using sharp
// Run with: node generate-icons.cjs

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const publicDir = path.resolve(__dirname, '..', 'public');
const svg = `<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <rect width="512" height="512" fill="#1E3A8A"/>
  <circle cx="256" cy="256" r="128" fill="#FFFFFF"/>
  <path d="M256 352L256 416L352 416L352 352Z M256 352L160 416L160 352Z M352 352L448 416L448 352Z" fill="#F6AD59"/>
</svg>`;

const base64Svg = Buffer.from(svg).toString('base64');

// Generate 192x192 PNG
sharp(Buffer.from(svg))
  .png()
  .toFile(path.join(publicDir, 'icon-192x192.png'))
  .then(() => console.log('Generated icon-192x192.png'))
  .catch(err => console.error('Error generating icon-192x192.png', err));

// Generate 512x512 PNG
sharp(Buffer.from(svg))
  .png({ width: 512, height: 512 })
  .toFile(path.join(publicDir, 'icon-512x512.png'))
  .then(() => console.log('Generated icon-512x512.png'))
  .catch(err => console.error('Error generating icon-512x512.png', err));

// Generate maskable 512x512 PNG (with 24px padding for mask)
// Maskable icons have a 24px transparent area around the edges
sharp(Buffer.from(svg))
  .png({ width: 512 + 48, height: 512 + 48 })
  .toFile(path.join(publicDir, 'icon-512-maskable.png'))
  .then(() => console.log('Generated icon-512-maskable.png'))
  .catch(err => console.error('Error generating icon-512-maskable.png', err));

console.log('All icons generated successfully');