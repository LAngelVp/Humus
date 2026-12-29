import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = new URL('../public/', import.meta.url);
await mkdir(new URL('icons/', root), { recursive: true });
const svg = await readFile(new URL('vault.svg', root), 'utf8');
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_EXECUTABLE });
try {
  for (const [file, size, inset] of [['humus-192',192,0],['humus-512',512,0],['humus-maskable',512,14]]) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<style>*{box-sizing:border-box}body{margin:0;background:#100c11;padding:${inset}%}svg{display:block;width:100%}</style>${svg}`);
    await page.screenshot({path: fileURLToPath(new URL(`icons/${file}.png`,root))});
    await page.close();
  }
} finally { await browser.close(); }