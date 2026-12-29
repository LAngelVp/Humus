import { accessSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import sirv from 'sirv';

const root = new URL('../dist/crimson-vault/browser/', import.meta.url);
accessSync(new URL('index.html', root));
createServer(sirv(fileURLToPath(root), { single: true })).listen(4318, '127.0.0.1');