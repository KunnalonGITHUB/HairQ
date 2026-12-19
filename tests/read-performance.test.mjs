import assert from "node:assert/strict";
import {test} from "node:test";
import {fixture,harness} from "./support/firestore-harness.mjs";

// Read-path performance: GET requests read without transactions and ask
// Firestore only for candidate documents. Results must be identical to the
// whole-collection reads write transactions still use. In-memory Firestore only.
const {salonDateKey,salonTimeOnDay,addDaysToKey}=harness().load('src/lib/salon-time.ts');
const dayAt=(offset,minutes)=>salonTimeOnDay(addDaysToKey(salonDateKey(new Date()),offset),minutes);
const ctx=(params)=>({params:Promise.resolve({slug:'test-salon',...params})});

async function busySalon() {
  const h=await fixture(50);
  await h.repo.customerRepository.create(1,Array.from({length:6},(_,i)=>({name:`Customer ${i+3}`,phone:`12345679${String(i).padStart(2,'0')}`})));
  await h.repo.serviceRepository.create(1,{name:'Second service',price:400,durationMin:45});
  await h.repo.staffServiceRepository.create(1,{staffId:1,serviceId:2});
  // History that live reads should not need: finished and cancelled entries.
  for(let i=0;i<6;i++) {
    const [row]=await h.repo.queueRepository.create(1,{customerId:3+(i%4),serviceId:1+(i%2),staffId:1,token:`old-${i}`,position:i+1});
    await h.repo.queueRepository.update(1,h.query.eq(h.fields.queueEntries.id,row.id),{status:i%2?'completed':'cancelled',completedAt:new Date()});
  }
  const [serving]=await h.repo.queueRepository.create(1,{customerId:1,serviceId:2,staffId:1,token:'live-serving',position:1});
  await h.repo.queueRepository.update(1,h.query.eq(h.fields.queueEntries.id,serving.id),{status:'serving',startedAt:new Date()});
  await h.repo.queueRepository.create(1,{customerId:2,serviceId:1,token:'live-waiting',position:2});
  await h.repo.queueRepository.create(1,{customerId:7,serviceId:2,staffId:1,token:'live-waiting-2',position:3});
  // Bookings: yesterday, today (kept and cancelled), tomorrow.
  await h.repo.bookingRepository.create(1,[
    {customerId:3,serviceId:1,staffId:1,token:'b-yesterday',scheduledAt:dayAt(-1,600)},
    {customerId:4,serviceId:1,staffId:1,token:'b-today',scheduledAt:dayAt(0,1380)},
    {customerId:5,serviceId:2,staffId:1,token:'b-today-cancelled',scheduledAt:dayAt(0,1400),status:'cancelled'},
    {customerId:6,serviceId:1,staffId:1,token:'b-tomorrow',scheduledAt:dayAt(1,600)},
  ]);
  for(const customerId of [1,1,2,3])await h.repo.notificationRepository.create(1,{customerId,type:'queue',title:'T',body:`For ${customerId}`});
  for(const customerId of [1,2])await h.repo.pushSubscriptionRepository.create(1,{customerId,endpoint:`https://push.example.invalid/${customerId}`,p256dh:'k',auth:'a',permission:'granted'});
  return h;
}

test('filtered reads return exactly what whole-collection reads return',async()=> {
  const h=await busySalon();const {queueEntries,bookings,notifications,pushSubscriptions,customers,services}=h.fields;const q=h.query;
  const salonData=h.load('src/lib/salon-data.ts');const now=new Date();
  const queries=[
    ()=>salonData.loadLiveQueue(1,now),
    ()=>h.repo.queueRepository.find(1,{where:q.and(q.eq(queueEntries.salonId,1),q.eq(queueEntries.token,'live-waiting')),limit:1}),
    ()=>h.repo.bookingRepository.find(1,{select:{id:bookings.id,service:services.name,customer:customers.name},joins:[{table:'services',on:q.eq(services.id,bookings.serviceId),left:false},{table:'customers',on:q.eq(customers.id,bookings.customerId),left:false}],where:q.and(q.eq(bookings.salonId,1),q.gte(bookings.scheduledAt,dayAt(0,0)),q.lte(bookings.scheduledAt,dayAt(1,1439))),orderBy:[bookings.scheduledAt]}),
    ()=>h.repo.notificationRepository.find(1,{where:q.and(q.eq(notifications.salonId,1),q.eq(notifications.customerId,1)),orderBy:[q.desc(notifications.deliveredAt)],limit:30}),
    ()=>h.repo.pushSubscriptionRepository.find(1,{where:q.inArray(pushSubscriptions.customerId,[1,2,99])}),
    ()=>h.repo.pushSubscriptionRepository.find(1,{where:q.eq(pushSubscriptions.customerId,2),limit:1}),
    ()=>h.repo.customerRepository.find(1,{where:q.eq(customers.id,4),limit:1}),
    ()=>h.repo.queueRepository.find(1,{where:q.inArray(queueEntries.status,['completed'])}),
    // Upper bound only, on a field that is null for waiting entries.
    ()=>h.repo.queueRepository.find(1,{where:q.lte(queueEntries.startedAt,new Date(Date.now()+60_000))}),
  ];
  for(const [index,run]of queries.entries()) {
    const full=await h.store.runTransaction(run,1);
    const filtered=await run();
    const scoped=await h.store.runReadScope(run,1);
    // Cloned so arrays built inside the test sandbox compare by value.
    assert.deepEqual(structuredClone(filtered),structuredClone(full),`query ${index} outside a scope`);
    assert.deepEqual(structuredClone(scoped),structuredClone(full),`query ${index} in a read scope`);
    assert.ok(Array.isArray(full)?full.length:full.entries.length,`query ${index} returns rows`);
  }
});

test('the live queue reads only active entries and today\'s bookings',async()=> {
  const h=await busySalon();const salonData=h.load('src/lib/salon-data.ts');const now=new Date();
  h.db.reads.rows=0;await h.store.runTransaction(()=>salonData.loadLiveQueue(1,now),1);const full=h.db.reads.rows;
  h.db.reads.rows=0;await h.store.runReadScope(()=>salonData.loadLiveQueue(1,now),1);const filtered=h.db.reads.rows;
  assert.ok(filtered<full/2,`read ${filtered} rows instead of ${full}`);
});

test('owner and customer GET requests do not open Firestore transactions',async()=> {
  const h=await busySalon();
  h.db.runTransaction=async()=>{throw new Error('GET requests must not open transactions');};
  for(const path of ['queue','summary','bookings','customers','services','staff','salon']) {
    const response=await h.load(`src/app/api/owner/${path}/route.ts`).GET(new Request(`https://hairq.example.invalid/api/owner/${path}`));
    assert.equal(response.status,200,path);
  }
  const queue=await h.load('src/app/api/owner/queue/route.ts').GET(new Request('https://hairq.example.invalid/api/owner/queue'));
  const body=await queue.json();assert.ok(JSON.stringify(body).includes('live-waiting'));
  assert.equal((await h.load('src/app/api/public/[slug]/route.ts').GET(new Request('https://hairq.example.invalid/api/public/test-salon'),ctx())).status,200);
  const ticket=await h.load('src/app/api/public/[slug]/queue/[token]/route.ts').GET(new Request('https://hairq.example.invalid/x'),ctx({token:'live-waiting'}));
  assert.equal(ticket.status,200);
  const notify=await h.load('src/app/api/public/[slug]/notify/route.ts').GET(new Request('https://hairq.example.invalid/api/public/test-salon/notify?customerId=1'),ctx());
  const alerts=await notify.json();assert.equal(notify.status,200);assert.equal(alerts.notifications.length,2);assert.equal(alerts.pushReady,true);
  assert.equal((await h.load('src/app/api/public/[slug]/book/[token]/route.ts').GET(new Request('https://hairq.example.invalid/x'),ctx({token:'b-today'}))).status,200);
});

test('read scopes keep tenant isolation, and writes inside them still commit transactionally',async()=> {
  const h=await busySalon();const {services}=h.fields;
  await assert.rejects(h.store.runReadScope(()=>h.repo.serviceRepository.find(2,{where:h.query.eq(services.salonId,2)}),1),error=>error.status===403);
  const [created]=await h.store.runReadScope(()=>h.repo.customerRepository.create(1,{name:'Late arrival',phone:'1234500000'}),1);
  assert.ok((await h.repo.customerRepository.list(1)).some(row=>row.id===created.id));
  await assert.rejects(h.store.runReadScope(()=>h.repo.serviceRepository.find(99,{where:h.query.eq(services.id,1)}),99),error=>error.status===404);
});
