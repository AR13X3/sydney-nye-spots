// Headless screenshots of the local map: node scripts/shot.mjs <url> <out.png> [WxH] [waitMs] [js to run first] [waitMs after js]
import {spawn} from 'node:child_process'; import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
const [url,out,size='1440x900',wait='8000',js='',wait2='1500']=process.argv.slice(2),[w,h]=size.split('x').map(Number),dir=mkdtempSync(join(tmpdir(),'shot-')),port=9300+Math.floor(Math.random()*600),phone=w<700;
const c=spawn(process.env.CHROME||{win32:'C:/Program Files/Google/Chrome/Application/chrome.exe',darwin:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}[process.platform]||'google-chrome',['--headless=new',`--remote-debugging-port=${port}`,`--user-data-dir=${dir}`,`--window-size=${w},${h}`,...(process.platform=='win32'?['--use-angle=d3d11']:[]),'--enable-gpu','--ignore-gpu-blocklist','--no-first-run','--hide-scrollbars','about:blank'],{stdio:'ignore'});
const z=ms=>new Promise(r=>setTimeout(r,ms)); let code=0;
try{let t;for(let i=0;i<60&&!t;i++){await z(250);try{t=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x=>x.type=='page')}catch{}}
const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let id=0;const wt={};
ws.onmessage=m=>{m=JSON.parse(m.data);if(m.id)wt[m.id]?.(m);else if(m.method=='Runtime.exceptionThrown')console.log('EXCEPTION',m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);else if(m.method=='Runtime.consoleAPICalled')console.log(m.params.type,m.params.args.map(a=>a.value??a.description).join(' '));else if(m.method=='Log.entryAdded')console.log('LOG',m.params.entry.level,m.params.entry.text,m.params.entry.url||'')};
const S=(method,params={})=>new Promise(r=>{wt[++id]=r;ws.send(JSON.stringify({id,method,params}))});
await S('Runtime.enable');await S('Log.enable');await S('Page.enable');await S('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:phone?2:1,mobile:phone});if(phone)await S('Emulation.setTouchEmulationEnabled',{enabled:true});
await S('Page.navigate',{url});await z(+wait);
if(js){const r=await S('Runtime.evaluate',{expression:`(async()=>{${js}})()`,awaitPromise:true,returnByValue:true});console.log('RESULT',JSON.stringify(r.result?.exceptionDetails?.exception?.description||r.result?.result?.value));await z(+wait2)}
const p=await S('Page.captureScreenshot',{format:'png'});writeFileSync(out,Buffer.from(p.result.data,'base64'));console.log('saved',out);await Promise.race([S('Browser.close'),z(1500)])}catch(e){console.error(e);code=1}
c.kill();await z(400);try{rmSync(dir,{recursive:true,force:true})}catch{}process.exit(code);
