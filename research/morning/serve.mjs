import {readFileSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {loadModel,simulate} from './model.mjs'
const file=name=>new URL(name,import.meta.url)
const read=name=>readFileSync(file(name),'utf8')
const html=read('brief.template').replace('/*MODEL*/',()=>simulate.toString()+'\nconst model='+JSON.stringify(loadModel()).replaceAll('<','\\u003c')+';').replace('/*UI*/',()=>read('ui.js'))
writeFileSync(file('index.html'),html)
const routes=new Map([['/',html],['/index.html',html],['/evidence.html',read('evidence.html')]])
if(!process.argv.includes('--build'))createServer((req,res)=>{
 const body=routes.get(req.url)
 if(!body||req.headers.host!=='127.0.0.1:4178'||!['GET','HEAD'].includes(req.method)){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"})
 res.end(body)
}).listen(4178,'127.0.0.1',()=>console.log('http://127.0.0.1:4178/'))
