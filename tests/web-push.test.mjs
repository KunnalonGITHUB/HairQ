import assert from "node:assert/strict";
import crypto from "node:crypto";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {runInNewContext} from "node:vm";
import ts from "typescript";
import {fixture,TEST_VAPID} from "./support/firestore-harness.mjs";

// Web Push end to end, without real devices: server key handling and delivery
// (in-memory Firestore, web-push transport recorded), the real service worker
// file, and the real browser subscription code in a simulated Android browser.
const ctx={params:Promise.resolve({slug:'test-salon'})};
const subscribe=(h,extra={})=>h.repo.pushSubscriptionRepository.create(1,{customerId:1,endpoint:'https://push.example.invalid/device',p256dh:'test-key',auth:'test-auth',permission:'granted',...extra});
const pushKey=async h=>(await h.load('src/app/api/public/push-key/route.ts').GET()).json();

/* ------------------------------------------------------------ server */

test('VAPID keys pasted with quotes or standard base64, and a bare-email subject, still work',async()=> {
  const standard=Buffer.from(TEST_VAPID.publicKey,'base64url').toString('base64');
  assert.ok(standard.endsWith('='));
  const h=await fixture(20,{env:{VAPID_PUBLIC_KEY:` "${standard}" `,VAPID_PRIVATE_KEY:`'${TEST_VAPID.privateKey}'`,VAPID_SUBJECT:'owner@salon.example'}});
  const key=await pushKey(h);
  assert.equal(key.enabled,true);
  // Browsers compare keys byte for byte, so the public key is served URL-safe and unpadded.
  assert.equal(key.publicKey,TEST_VAPID.publicKey);
  assert.equal(h.db.vapid[0],'mailto:owner@salon.example');
});
test('a public key that does not belong to the private key disables push instead of failing silently',async()=> {
  const other=crypto.createECDH('prime256v1');other.generateKeys();
  const h=await fixture(20,{env:{VAPID_PUBLIC_KEY:other.getPublicKey().toString('base64url')}});
  assert.deepEqual({...await pushKey(h)},{enabled:false,publicKey:null});
  await subscribe(h);
  await h.load('src/lib/salon-data.ts').pushNotification({salonId:1,customerId:1,type:'queue',title:'T',body:'B'});
  // The in-app feed still works; nothing is sent with unusable keys.
  assert.equal((await h.repo.notificationRepository.list(1)).length,1);assert.equal(h.db.pushes.length,0);
});
test('joining the queue sends a real "You\'re next" push with salon branding and a link to the ticket',async()=> {
  const h=await fixture();await subscribe(h);
  const add=h.load('src/app/api/owner/queue/route.ts');
  const response=await add.POST(new Request('https://hairq.example.invalid/api/owner/queue',{method:'POST',body:JSON.stringify({name:'Test customer A',phone:'1234567890',serviceId:1})}));
  assert.equal(response.status,201);const {entry}=await response.json();
  assert.equal(h.db.pushes.length,1);assert.equal(h.db.pushes[0].endpoint,'https://push.example.invalid/device');
  const {payload,options}=h.db.payloads[0];
  assert.equal(payload.title,"You're Next 🔔");
  assert.equal(payload.url,`/s/test-salon/q/${entry.token}`);
  assert.equal(payload.icon,'/s/test-salon/icon.svg');assert.equal(payload.type,'queue');assert.equal(payload.requireInteraction,true);
  // High urgency so Android wakes the device for queue alerts.
  assert.equal(options.urgency,'high');assert.equal(options.TTL,1800);
  // The in-app feed has the same message.
  assert.equal((await h.repo.notificationRepository.list(1))[0].title,"You're Next 🔔");
});
test('booking confirmations go out as pushes; opt-outs and blocked permission are respected',async()=> {
  const h=await fixture();await subscribe(h);
  const notify=h.load('src/lib/salon-data.ts').pushNotification;
  await notify({salonId:1,customerId:1,type:'booking',title:'Appointment Confirmed 📅',body:'See you'});
  assert.equal(h.db.payloads[0].payload.type,'booking');
  await notify({salonId:1,customerId:1,type:'marketing',title:'Offer',body:'10% off'});
  assert.equal(h.db.pushes.length,1,'marketing is off by default');
  await h.repo.pushSubscriptionRepository.update(1,h.query.eq(h.fields.pushSubscriptions.customerId,1),{permission:'denied'});
  await notify({salonId:1,customerId:1,type:'booking',title:'Moved',body:'New time'});
  assert.equal(h.db.pushes.length,1,'blocked permission sends nothing');
});
test('a subscription made with an old VAPID key (403) is cleared so the phone re-subscribes',async()=> {
  const h=await fixture(20,{pushFailure:403,pushFailureBody:'the VAPID credentials in the authorization header do not correspond to the credentials used to create the subscriptions.'});
  await subscribe(h);
  await h.load('src/lib/salon-data.ts').pushNotification({salonId:1,customerId:1,type:'queue',title:'T',body:'B'});
  const sub=(await h.repo.pushSubscriptionRepository.list(1))[0];
  assert.ok(sub.invalidAt);assert.equal(sub.endpoint,null);
  // The customer's browser then sees pushReady:false and subscribes again.
  const feed=await (await h.load('src/app/api/public/[slug]/notify/route.ts').GET(new Request('https://x.invalid/?customerId=1'),ctx)).json();
  assert.equal(feed.pushReady,false);
});
test('other push service errors keep the subscription',async()=> {
  const h=await fixture(20,{pushFailure:403,pushFailureBody:'quota exceeded'});
  await subscribe(h);
  await h.load('src/lib/salon-data.ts').pushNotification({salonId:1,customerId:1,type:'queue',title:'T',body:'B'});
  assert.equal((await h.repo.pushSubscriptionRepository.list(1))[0].endpoint,'https://push.example.invalid/device');
});

/* ---------------------------------------------------- service worker */

function serviceWorker({clients=[]}={}) {
  const handlers={},shown=[],opened=[],work=[];
  const self={
    addEventListener:(type,fn)=>{handlers[type]=fn;},
    skipWaiting(){},location:{origin:'https://salon.example'},
    registration:{showNotification:async(title,options)=>shown.push({title,options}),pushManager:{}},
    clients:{claim:async()=>{},matchAll:async()=>clients,openWindow:async url=>opened.push(url)},
    atob:s=>Buffer.from(s,'base64').toString('binary'),
  };
  runInNewContext(readFileSync('public/sw.js','utf8'),{self,caches:{open:async()=>({}),keys:async()=>[]},fetch:async()=>{throw new Error('offline');},URL,Response,Uint8Array,Promise});
  const fire=async(type,event)=>{handlers[type]({...event,waitUntil:p=>work.push(p)});await Promise.all(work);};
  return {handlers,shown,opened,fire};
}
const pushEvent=payload=>({data:{json:()=>payload,text:()=>JSON.stringify(payload)}});

test('the service worker shows the push as a system notification, even with the app closed',async()=> {
  const sw=serviceWorker();
  for(const type of ['push','notificationclick','pushsubscriptionchange'])assert.equal(typeof sw.handlers[type],'function');
  await sw.fire('push',pushEvent({title:"You're Next 🔔",body:'Please head to the salon now.',url:'/s/test-salon/q/abc',tag:'hairq-queue-1',type:'queue',requireInteraction:true}));
  assert.equal(sw.shown.length,1);
  const {title,options}=sw.shown[0];
  assert.equal(title,"You're Next 🔔");assert.equal(options.body,'Please head to the salon now.');
  // Salon branding comes from the ticket URL when the payload has no icon.
  assert.equal(options.icon,'/s/test-salon/icon.svg');assert.equal(options.badge,'/s/test-salon/icon.svg');
  assert.equal(options.tag,'hairq-queue-1');assert.equal(options.requireInteraction,true);
  assert.equal(options.data.url,'/s/test-salon/q/abc');
});
test('tapping the notification opens the ticket, or focuses the open app and navigates it',async()=> {
  const closed=serviceWorker();
  await closed.fire('notificationclick',{notification:{close(){},data:{url:'/s/test-salon/q/abc'}}});
  assert.deepEqual(closed.opened,['https://salon.example/s/test-salon/q/abc']);
  const visits=[];const client={url:'https://salon.example/s/test-salon',focus:async()=>{},navigate:async url=>visits.push(url)};
  const open=serviceWorker({clients:[client]});
  await open.fire('notificationclick',{notification:{close(){},data:{url:'/s/test-salon/q/abc'}}});
  assert.deepEqual(visits,['https://salon.example/s/test-salon/q/abc']);assert.equal(open.opened.length,0);
});

/* ------------------------------------------- browser (simulated Android) */

const clientSource=ts.transpileModule(readFileSync('src/lib/push-client.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function androidBrowser({permission='default',answer='granted',serverKey=TEST_VAPID.publicKey,existing=null,feed={}}={}) {
  const calls={requestPermission:0,subscribe:0,unsubscribe:0,saved:[],shown:[]};
  const keyBytes=key=>new Uint8Array(Buffer.from(key,'base64url'));
  const makeSub=(endpoint,key)=>({endpoint,options:{applicationServerKey:key?keyBytes(key).buffer:null},
    toJSON:()=>({endpoint,keys:{p256dh:'browser-p256dh',auth:'browser-auth'}}),
    unsubscribe:async()=>{calls.unsubscribe++;current=null;return true;}});
  let current=existing?makeSub(existing.endpoint,existing.key):null;
  const registration={
    pushManager:{getSubscription:async()=>current,subscribe:async opts=>{calls.subscribe++;current=makeSub(`https://fcm.example/new-${calls.subscribe}`,Buffer.from(opts.applicationServerKey).toString('base64url'));return current;}},
    showNotification:async(title,options)=>calls.shown.push({title,options}),
  };
  const Notification={permission,requestPermission:async()=>{calls.requestPermission++;Notification.permission=answer;return answer;}};
  const window={PushManager:function PushManager(){},Notification,isSecureContext:true,location:{hostname:'salon.example'},
    atob:s=>Buffer.from(s,'base64').toString('binary'),btoa:s=>Buffer.from(s,'binary').toString('base64')};
  const navigator={userAgent:'Mozilla/5.0 (Linux; Android 14) Chrome/130',serviceWorker:{getRegistration:async()=>registration,register:async()=>registration,ready:Promise.resolve(registration)}};
  const json=body=>({ok:true,json:async()=>body});
  const fetch=async(url,init)=>{
    if(url==='/api/public/push-key')return json({enabled:Boolean(serverKey),publicKey:serverKey});
    if(init?.method==='POST'){calls.saved.push(JSON.parse(init.body));return json({});}
    return json(feed);
  };
  const loaded={exports:{}};
  runInNewContext(clientSource,{module:loaded,exports:loaded.exports,window,navigator,Notification,fetch,Uint8Array,ArrayBuffer,Promise,String});
  return {client:loaded.exports,calls};
}
const prefs={queueOptIn:true,bookingOptIn:true,marketingOptIn:false};

test('the permission prompt opens from the Join tap and is not asked twice',async()=> {
  const {client,calls}=androidBrowser();
  client.requestNotificationPermission();
  // Called synchronously, inside the tap's user gesture.
  assert.equal(calls.requestPermission,1);
  const result=await client.ensurePushSubscription('test-salon',1,prefs);
  assert.equal(result.ok,true);assert.equal(calls.requestPermission,1);assert.equal(calls.subscribe,1);
  assert.equal(calls.saved[0].permission,'granted');assert.equal(calls.saved[0].subscription.endpoint,'https://fcm.example/new-1');
  assert.equal(calls.saved[0].subscription.keys.p256dh,'browser-p256dh');
});
test('denying the prompt saves preferences without a subscription',async()=> {
  const {client,calls}=androidBrowser({answer:'denied'});
  client.requestNotificationPermission();
  const result=await client.ensurePushSubscription('test-salon',1,prefs);
  assert.equal(result.status,'denied');assert.equal(calls.subscribe,0);assert.equal(calls.saved[0].permission,'denied');
});
test('reopening the app repairs a subscription made with an old VAPID key',async()=> {
  const old=crypto.createECDH('prime256v1');old.generateKeys();
  const existing={endpoint:'https://fcm.example/old',key:old.getPublicKey().toString('base64url')};
  const {client,calls}=androidBrowser({permission:'granted',existing,feed:{pushReady:true,pushEndpoint:existing.endpoint,subscription:prefs}});
  await client.healPushSubscription('test-salon',1);
  assert.equal(calls.unsubscribe,1);assert.equal(calls.subscribe,1);
  assert.equal(calls.saved[0].subscription.endpoint,'https://fcm.example/new-1');
});
test('a healthy subscription is left alone, and nothing happens while server push is off',async()=> {
  const existing={endpoint:'https://fcm.example/current',key:TEST_VAPID.publicKey};
  const healthy=androidBrowser({permission:'granted',existing,feed:{pushReady:true,pushEndpoint:existing.endpoint,subscription:prefs}});
  await healthy.client.healPushSubscription('test-salon',1);
  assert.deepEqual([healthy.calls.subscribe,healthy.calls.unsubscribe,healthy.calls.saved.length],[0,0,0]);
  const off=androidBrowser({permission:'granted',serverKey:null,feed:{pushReady:false}});
  await off.client.healPushSubscription('test-salon',1);
  assert.deepEqual([off.calls.subscribe,off.calls.saved.length],[0,0]);
});
test('the open ticket page raises a system alert through the service worker only when server push is not set up',async()=> {
  const noPush=androidBrowser({permission:'granted'});
  await noPush.client.showLocalAlert("You're Next 🔔",{body:'Head over now.',tag:'hairq-t'});
  assert.equal(noPush.calls.shown.length,1);assert.equal(noPush.calls.shown[0].title,"You're Next 🔔");
  const withPush=androidBrowser({permission:'granted',existing:{endpoint:'https://fcm.example/x',key:TEST_VAPID.publicKey}});
  await withPush.client.showLocalAlert("You're Next 🔔",{body:'Head over now.'});
  assert.equal(withPush.calls.shown.length,0,'the server push already covers it — no double buzz');
});
