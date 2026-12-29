// Isolated browser QA. The real Supabase library is replaced with an in-memory fixture.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
const root=resolve('.'),out=resolve('qa-booking');await mkdir(out,{recursive:true});
const sample=[{id:101,remaining:8,status:'open'},{id:102,remaining:1,status:'open'},{id:103,remaining:0,status:'open'},{id:104,remaining:0,status:'closed'}].map(e=>({
 title:'測試｜親子森林探索',event_type:'family_day',event_date:'2027-03-15',start_time:'10:00',end_time:'12:00',location:'測試地點（僅供畫面驗收）',description:'此為版型驗收用的虛構活動，非正式報名場次。',capacity:12,price:600,...e
}));
const mock='window.qaCalls=[];window.supabase={createClient(){const data='+JSON.stringify(sample)+';return {async rpc(name,args){window.qaCalls.push({name,args});const e=data.find(x=>x.id===args.p_event_id);if(name==="lookup_registration"){const status=args.p_public_reference;if(args.p_email!=="qa@example.invalid"||!["confirmed","pending","waitlisted","cancelled"].includes(status))return {data:null,error:null};return {data:{status,event:{title:"測試｜森林探索",event_date:"2027-03-15",start_time:"10:00",end_time:"12:00",location:"測試地點"},quantity:2,contact_name:"QA ONLY",public_reference:"QA-ONLY",participants:[{name:"QA 1"},{name:"QA 2"}],waitlist_position:2,payment_due_at:"2027-03-20T12:00:00Z"},error:null}}if(name==="get_event_public")return {data:e?[e]:[],error:null};if(name==="submit_registration_v3"){if(e.status!=="open")throw Error("closed event should not submit");return {data:{status:args.p_participants.length>e.remaining?"waitlisted":"pending",public_reference:"QA-ONLY",waitlist_position:2,payment_due_at:args.p_participants.length>e.remaining?null:"2027-03-20T12:00:00Z"},error:null}}throw Error("unexpected RPC "+name)}}}};';
const assets=new Map();
for(const [path,type] of Object.entries({'/shared/brand-v1.css':'text/css','/shared/brand-v1.js':'application/javascript','/assets/07_Logo/logo.webp':'image/webp','/assets/07_Logo/favicon.png':'image/png'})){
 let bytes;if(process.env.WW_ASSET_DIR)bytes=await readFile(resolve(process.env.WW_ASSET_DIR,'.'+path));
 else{const r=await fetch('https://www.weiweipaigu.com'+path);assert.equal(r.status,200);bytes=Buffer.from(await r.arrayBuffer());}
 assets.set(path,{bytes,type});
}
const server=createServer(async(req,res)=>{
 const p=new URL(req.url,'http://127.0.0.1').pathname;
 try{
  if(assets.has(p)){const a=assets.get(p);return res.writeHead(200,{'content-type':a.type}).end(a.bytes);}
  if(p==='/'||p==='/lookup/'){let html=await readFile(resolve(root,p==='/lookup/'?'lookup/index.html':'index.html'),'utf8');
   html=html.replaceAll('https://www.weiweipaigu.com/shared/brand-v1','/shared/brand-v1').replaceAll('https://www.weiweipaigu.com/assets/07_Logo/','/assets/07_Logo/');
   html=html.replace('<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>','<script>'+mock+'</script>');
   if(html.includes('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'))throw Error('mock injection failed');
   res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(html);
  }else if(['/booking-theme.css','/booking-theme.js'].includes(p)){
   res.writeHead(200,{'content-type':p.endsWith('.css')?'text/css':'text/javascript'}).end(await readFile(resolve(root,'.'+p)));
  }else res.writeHead(404).end();
 }catch(e){res.writeHead(500).end(String(e));}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const profile=await mkdtemp(resolve(tmpdir(),'booking-chrome-'));
const chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let ws,log='';chrome.stderr.on('data',b=>log=(log+b).slice(-3000));chrome.on('error',e=>log+=e.message);
try{
 let port;for(let i=0;i<200&&chrome.exitCode===null;i++){try{port=Number((await readFile(resolve(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break;}catch{}await sleep(100);}
 assert.ok(port,'Chrome startup '+log);
 const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
 let seq=0;const pending=new Map(),errors=[];
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?.description||''));});
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 await call('Runtime.enable');await call('Page.enable');await call('Network.enable');await call('Network.setBlockedURLs',{urls:['https://*']});
 await call('Emulation.setTimezoneOverride',{timezoneId:'Asia/Taipei'});
 const ev=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 let oldScript;const base='http://127.0.0.1:'+server.address().port+'/';
 async function visit(id){
  await call('Page.navigate',{url:base+'?event='+id});
  let ready=false;for(let i=0;i<80;i++){ready=await ev("!document.querySelector('#eventContent').hidden && document.documentElement.dataset.wwTheme && document.querySelector('#eventTitle').textContent.includes('測試')").catch(()=>false);if(ready)break;await sleep(100);}assert.ok(ready,'fixture loaded '+id);
 }
 async function shot(name,mobile){
  await ev("window.scrollTo({top:0,behavior:'instant'})");await sleep(150);
  const metrics=await call('Page.getLayoutMetrics'),size=metrics.cssContentSize;
  const s=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:size.width,height:Math.min(size.height,mobile?1650:1300),scale:1}});
  await writeFile(resolve(out,name+'.png'),Buffer.from(s.data,'base64'));
 }
 for(const [mode,time] of [['day','2027-03-15T02:00:00Z'],['night','2027-03-15T12:00:00Z']]){
  if(oldScript)await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:oldScript});
  oldScript=(await call('Page.addScriptToEvaluateOnNewDocument',{source:'{const OriginalDate=Date;const mockNow=OriginalDate.parse('+JSON.stringify(time)+');window.Date=class extends OriginalDate{constructor(...args){super(...(args.length?args:[mockNow]));}static now(){return mockNow;}};}'})).identifier;
  for(const [label,width,height,mobile] of [['desktop',1280,1000,false],['mobile',390,844,true],['narrow',320,640,true]]){
   await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
   await visit(101);
   const state=await ev(`(()=>{const d=document.documentElement,art=document.querySelector('.hero-forest'),field=document.querySelector('#contactName'),button=document.querySelector('#submitButton'),card=document.querySelector('.card'),f=field.getBoundingClientRect(),b=button.getBoundingClientRect();return {theme:d.dataset.wwTheme,day:getComputedStyle(art.querySelector('.day-detail')).display,night:getComputedStyle(art.querySelector('.night-detail')).display,bg:getComputedStyle(document.body).backgroundColor,card:getComputedStyle(card).backgroundColor,overflow:d.scrollWidth>innerWidth,field:f.height>=44&&f.right<=innerWidth,button:b.height>=44&&b.right<=innerWidth,hasError:getComputedStyle(document.querySelector('#eventError')).display!=='none',disabled:button.disabled,link:document.querySelector('.hero-link').href,refs:document.querySelectorAll('.participant-name').length}})()`);
   assert.equal(state.theme,mode);assert.equal(state.day==='none',mode==='night');assert.equal(state.night==='none',mode==='day');assert.equal(state.bg,mode==='day'?'rgb(243, 246, 245)':'rgb(20, 40, 50)');assert.equal(state.card,mode==='day'?'rgb(255, 255, 255)':'rgb(29, 53, 62)');
   assert.ok(!state.overflow&&state.field&&state.button&&!state.hasError&&!state.disabled);assert.equal(state.link,'https://booking.weiweipaigu.com/lookup/');assert.equal(state.refs,1);
   if(label!=='narrow')await shot(mode+'-'+label,mobile);
   if(label==='desktop'){
    await ev("document.getElementById('contactName').value='QA ONLY';document.getElementById('phone').value='0000000000';document.getElementById('email').value='qa@example.invalid';document.querySelector('.participant-name').value='QA 1';document.getElementById('consent').checked=true;document.getElementById('bookingForm').requestSubmit();");
    for(let i=0;i<20&&!await ev("document.querySelector('#successCard').classList.contains('show')");i++)await sleep(100);
    assert.ok(await ev("document.querySelector('#successCard').classList.contains('show')&&!document.querySelector('#successCard').classList.contains('waitlist')&&window.qaCalls.filter(c=>c.name==='submit_registration_v3').length===1"));
    // Exercise the view for a household that exceeds the remaining seats.
    await visit(102);await ev("const q=document.querySelector('#quantity');q.value='2';q.dispatchEvent(new Event('change'));");
    assert.ok(await ev("document.querySelectorAll('.participant-name').length===2&&document.querySelector('#submitButton').textContent==='送出備取'&&document.querySelector('#bookingModeNote').textContent.includes('不要匯款')&&document.querySelector('#bookingModeNote').textContent.includes('E-mail 詢問遞補意願')"));
    await ev("document.getElementById('contactName').value='QA ONLY';document.getElementById('phone').value='0000000000';document.getElementById('email').value='qa@example.invalid';document.querySelectorAll('.participant-name').forEach((e,i)=>e.value='QA '+i);document.getElementById('consent').checked=true;document.getElementById('bookingForm').requestSubmit();");
    for(let i=0;i<20&&!await ev("document.querySelector('#successCard').classList.contains('show')");i++)await sleep(100);
    assert.ok(await ev("document.querySelector('#successCard').classList.contains('waitlist')&&document.querySelector('#successMessage').textContent.includes('不要匯款')&&document.querySelector('#successDetail').textContent.includes('E-mail 詢問遞補意願')&&window.qaCalls.filter(c=>c.name==='submit_registration_v3').length===1&&window.qaCalls.find(c=>c.name==='submit_registration_v3').args.p_participants.length===2"));
    assert.equal(await ev("getComputedStyle(document.querySelector('#successDetail')).backgroundColor"),mode==='day'?'rgb(244, 229, 215)':'rgb(81, 59, 35)');
    await visit(103);assert.ok(await ev("document.querySelector('#remainingBadge').textContent.includes('可登記備取')&&document.querySelector('#bookingModeNote').textContent.includes('E-mail 詢問遞補意願')&&document.querySelector('#submitButton').textContent==='送出備取'&&!document.querySelector('#submitButton').disabled"));
    await visit(104);assert.ok(await ev("document.querySelector('#submitButton').disabled&&window.qaCalls.every(c=>c.name!=='submit_registration_v3')"));
   }
   assert.ok(await ev(`(()=>{const nav=[...document.querySelectorAll('.ww-nav a')];return nav.length===5&&nav.some(a=>a.dataset.wwLink==='shopping')&&nav.every(a=>{const r=a.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.height>=44;})&&document.querySelector('.ww-brand img').naturalWidth>0&&document.querySelector('.ww-footer a').href==='https://privacy.weiweipaigu.com/';})()`));
   await ev("(()=>{const t=document.querySelector('[data-ww-theme-control]');t.value='"+(mode==='day'?'night':'day')+"';t.dispatchEvent(new Event('change'));})()");
   assert.equal(await ev("document.documentElement.dataset.wwTheme"),mode==='day'?'night':'day');
   await ev("(()=>{const t=document.querySelector('[data-ww-theme-control]');t.value='auto';t.dispatchEvent(new Event('change'));})()");
   assert.equal(await ev("document.documentElement.dataset.wwTheme"),mode);
   await call('Page.navigate',{url:base+'lookup/'});
   for(let i=0;i<80;i++){if(await ev("!!document.querySelector('#lookupForm')&&document.documentElement.dataset.wwTheme").catch(()=>false))break;await sleep(100);}
   assert.equal(await ev("document.documentElement.dataset.wwTheme"),mode);
   assert.ok(await ev("document.documentElement.scrollWidth<=innerWidth&&document.querySelectorAll('.ww-nav a').length===5"));
   if(label==='desktop'){
    for(const [status,display] of [['confirmed','已確認'],['pending','待付款'],['waitlisted','備取中'],['cancelled','已取消']]){
     await ev(`document.querySelector('#reference').value=${JSON.stringify(status)};document.querySelector('#email').value='qa@example.invalid';document.querySelector('#lookupForm').requestSubmit()`);
     await sleep(80);assert.equal(await ev("document.querySelector('#statusBadge').textContent"),display);
     if(status==='waitlisted')assert.match(await ev("document.querySelector('#statusNote').textContent"),/先不要匯款/);
     assert.ok(await ev("document.querySelector('#resultCard').classList.contains('show')"));
     await ev("document.querySelector('#searchAgainButton').click()");
    }
    await ev("document.querySelector('#reference').value='confirmed';document.querySelector('#email').value='wrong@example.invalid';document.querySelector('#lookupForm').requestSubmit()");
    await sleep(80);assert.match(await ev("document.querySelector('#message').textContent"),/查無符合/);
   }
   if(label==='mobile')await shot('lookup-'+mode+'-'+label,mobile);
   console.log(mode,label,'OK');
  }
 }
 assert.deepEqual(errors,[],'uncaught errors');
 console.log('Booking day/night 320/390/1280, form and isolated waitlist/closed layouts passed; no real calls made.');
}finally{ws?.close();chrome.kill();server.close();await sleep(250);await rm(profile,{recursive:true,force:true}).catch(()=>{});}
