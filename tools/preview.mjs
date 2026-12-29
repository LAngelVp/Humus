import { accessSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import sirv from 'sirv';

const root = new URL('../dist/crimson-vault/browser/', import.meta.url);
accessSync(new URL('index.html', root));
const serve = sirv(fileURLToPath(root));
const [rule] = JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8')).rewrites;
const spa = new RegExp('^'+rule.source+'$');
createServer((req,res)=>serve(req,res,()=>{
	if (!spa.test(new URL(req.url,'http://localhost').pathname)) {res.writeHead(404);res.end();return;}
	req.url=rule.destination;serve(req,res);
})).listen(4318, '127.0.0.1');