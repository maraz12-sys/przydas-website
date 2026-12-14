import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import { JSDOM } from 'jsdom';
import {applyFormBranding} from '../public/form-logo.mjs';
import {renderPrivacyNotice} from '../public/form-privacy.mjs';
import {renderInvoiceFields,wireInvoiceFields,readInvoiceAnswers} from '../public/invoice-fields.mjs';

const page = fs.readFileSync(new URL('../src/pages/formularz.astro',import.meta.url),'utf8');
const script = page.match(/<script type="module" define:vars=\{\{ apiUrl \}\}>([\s\S]*?)<\/script>/)[1]
  .replace(/^\s*import .*;$/gm,'');
const wait = async () => {for(let n=0;n<3;n++)await new Promise(setImmediate)};
const start = {ok:true,completed:false,fields:[
  {type:'text',key:'uwagi',label:'Uwagi',required:true},
  {type:'checkbox',key:'zgoda',label:'Kontakt'},
  {type:'select',key:'kolor',label:'Kolor',options:['Zielony','Niebieski']}
]};
const legacy = {ok:true,submitted:true,message:'Formularz wysłano pomyślnie. Oczekuj na potwierdzenie rezerwacji.'};
const prior = {ok:true,submitted:true,message:'Formularz został już wysłany. Oczekuj na nasze potwierdzenie rezerwacji.'};
async function open(t,responses,connectCustomerDraft=async()=>null,stored={}){
  const calls=[];
  const dom=new JSDOM(page.slice(page.indexOf('<!doctype html>')),{
    runScripts:'outside-only',pretendToBeVisual:true,url:'https://example.invalid/formularz/?t='+'s'.repeat(48)
  });
  const w=dom.window,d=w.document;
  t.after(()=>w.close());
  w.TextEncoder=TextEncoder;
  Object.defineProperty(w.crypto,'subtle',{value:globalThis.crypto.subtle});
  for(const [key,value] of Object.entries(stored))w.sessionStorage.setItem(key,value);
  Object.assign(w,{connectCustomerDraft,applyFormBranding,renderPrivacyNotice,renderInvoiceFields,wireInvoiceFields,readInvoiceAnswers,
    fetch:async(_url,options)=>{
      const body=JSON.parse(options.body);
      calls.push(body);
      const next=responses.shift();
      if(!next)throw new Error('unexpected extra request');
      const data=await (typeof next==='function'?next(body):next);
      if(data instanceof Error)throw data;
      return {ok:data.ok===true,status:data.status||200,json:async()=>structuredClone(data)};
    }
  });
  w.eval("const apiUrl='https://example.invalid/form';"+script.replaceAll("import('/customer-draft-transport.mjs')","Promise.resolve({connectCustomerDraft})"));
  await wait();
  const q=selector=>d.querySelector(selector);
  const form=q('#reservation-form');
  const input=form?.elements.namedItem('uwagi');
  if(input)input.value='Wariant A';
  const send=()=>form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  const submit=async()=>{send();await wait()};
  return {d,w,q,form,input,send,submit,calls,actions:()=>calls.map(c=>c.action)};
}
test('B01 • lock all answers before the first await and reject overlapping submits', async t=>{
  const request=Promise.withResolvers();
  const p=await open(t,[start,request.promise]);
  p.send();
  for(const name of ['uwagi','zgoda','kolor'])assert.equal(p.form.elements.namedItem(name).disabled,true,name);
  p.send();
  assert.equal(p.q('#success-overlay').hidden,true);
  assert.deepEqual(p.actions(),['get','submit']);
  request.resolve(legacy);
  await wait();
  assert.equal(p.calls[1].answers.uwagi,'Wariant A');
  assert.equal(p.input.value,'Wariant A');
  assert.equal(p.q('#success-overlay').hidden,false);
  assert.equal(p.input.disabled,true);
  p.q('#success-action').dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(p.q('#success-overlay').hidden,true);
  assert.equal(p.d.activeElement,p.q('#card h2'));
});
test('B01 • explicit validation rejection restores only previously enabled answers', async t=>{
  const p=await open(t,[start,{ok:false,status:422,message:'Sprawdź dane.'},{ok:true,submitted:true,duplicate:false}]);
  const locked=p.form.elements.namedItem('kolor');
  locked.disabled=true;
  await p.submit();
  assert.equal(p.input.disabled,false);
  assert.equal(locked.disabled,true);
  assert.equal(p.input.value,'Wariant A');
  assert.equal(p.d.activeElement,p.q('#form-error .error'));
  p.input.value='Wariant B';
  await p.submit();
  assert.deepEqual(p.actions(),['get','submit','submit']);
  assert.equal(p.calls[2].answers.uwagi,'Wariant B');
  assert.equal(p.q('#success-overlay').hidden,false);
});
for(const [kind,result] of [
  ['legacy',prior],['explicit',{...legacy,duplicate:true}],['accepted',{ok:true,submitted:true,accepted:true}],
  ['ambiguous',{ok:true,submitted:true}],['completed',{ok:true,completed:true}]
])test('B02 • prior or ambiguous receipt never acknowledges edited answers ('+kind+')',async t=>{
  const p=await open(t,[start,result]);
  p.input.value='Zmiana w drugiej karcie';
  await p.submit();await p.submit();
  assert.equal(p.q('#success-overlay').hidden,true);
  assert.match(p.q('#form-error').textContent,/Nie możemy potwierdzić/);
  assert.equal(p.d.activeElement,p.q('.receipt-note'));
  assert.equal(p.input.value,'Zmiana w drugiej karcie');
  assert.equal(p.input.disabled,true);
  assert.deepEqual(p.actions(),['get','submit']);
});
for(const [kind,result] of [['pending',{submitted:true,completed:false}],['completed',{completed:true}]]){
  test('B02 • opening a '+kind+' link offers no new form',async t=>{
    const p=await open(t,[{...start,...result}]);
    assert.equal(p.form,null);
    assert.match(p.q('#card h2').textContent,/już przekazany/);
    if(!result.completed)assert.match(p.q('#card p').textContent,/czeka na sprawdzenie/);
    assert.deepEqual(p.actions(),['get']);
  });
}
for(const [kind,result] of [['timeout',new Error('timeout')],['missing flag',{ok:true}],['declined',{ok:true,submitted:false}],['server error',{ok:false,status:500}]]){
  test('C01 • '+kind+' allows only reads and keeps unconfirmed answers',async t=>{
    const p=await open(t,[start,result,start,{ok:true,submitted:true}]);
    await p.submit();
    assert.equal(p.input.disabled,true);
    assert.equal(p.q('.submit').disabled,false);
    assert.match(p.q('.submit').textContent,/Sprawdź stan/);
    assert.deepEqual(p.actions(),['get','submit','get']);
    await p.submit();await p.submit();
    assert.deepEqual(p.actions(),['get','submit','get','get']);
    assert.equal(p.q('#success-overlay').hidden,true);
    assert.match(p.q('#form-error').textContent,/ostatnie zmiany/);
    assert.equal(p.input.value,'Wariant A');
  });
}

test('B02 • only an explicit 409 submission receipt for the form changes its status',async()=>{
  for(const [kind,status,data,expected] of [
    ['form',409,{ok:false,code:'draft_submitted'},true],
    ['form',409,{ok:false,code:'draft_conflict'},false],
    ['form',409,{ok:true,code:'draft_submitted'},false],
    ['form',410,{ok:false,code:'draft_submitted'},false],
    ['form',200,{ok:false,code:'draft_submitted'},false],
    ['survey',409,{ok:false,code:'draft_submitted'},false]
  ]){
    const {connectCustomerDraft}=await import('../public/customer-draft-transport.mjs');
    let notified=0;
    const token='s'.repeat(48);
    const send=await connectCustomerDraft({kind,token,onSubmitted:()=>{notified++;}},async(_,options)=>{
      assert.deepEqual(JSON.parse(options.body),{action:'draft_availability',kind,token});
      return {ok:status===200,status,json:async()=>data};
    });
    assert.equal(send,null);
    assert.equal(notified,Number(expected));
  }
});

for(const [kind,outcome] of [
  ['rejected package',{ok:false,status:409,message:'Wybrany pakiet jest niedostępny.'}],
  ['rate limit',{ok:false,status:429}],
  ['no response',new Error('lost')],
  ['new receipt',legacy]
]){
  test('B02 • prior receipt during submit, then '+kind,async t=>{
    const gate=Promise.withResolvers(),result=Promise.withResolvers();
    const p=await open(t,[start,result.promise],async({onSubmitted})=>{
      await gate.promise;
      onSubmitted();
      return null;
    });
    p.input.value='Ostatnia wersja w karcie';
    p.input.dispatchEvent(new p.w.Event('input',{bubbles:true}));
    p.send();
    gate.resolve();await wait();
    assert.equal(p.input.disabled,true);
    result.resolve(outcome);await wait();
    if(kind==='new receipt'){
      assert.equal(p.q('#success-overlay').hidden,false);
    }else{
      assert.equal(p.q('#success-overlay').hidden,true);
      assert.equal(p.q('form'),null);
      assert.equal(p.q('button.submit'),null);
      assert.equal(p.q('.receipt-values [name=uwagi]').value,'Ostatnia wersja w karcie');
      assert.equal(p.d.activeElement,p.q('.receipt-note'));
    }
    await p.submit();
    assert.deepEqual(p.actions(),['get','submit']);
  });
}
test('C01 • a separate receipt still works when submit and form GET both fail',async t=>{
  let lookups=0;
  const p=await open(t,[start,new Error('timeout'),new Error('offline')],async({onSubmitted})=>{
    if(++lookups===2)onSubmitted();
    return null;
  });
  await p.submit();
  assert.equal(lookups,2);
  assert.equal(p.q('form'),null);
  assert.equal(p.q('.receipt-values [name=uwagi]').value,'Wariant A');
  assert.match(p.q('.receipt-note').textContent,/ostatnie zmiany/);
  assert.deepEqual(p.actions(),['get','submit','get']);
});

const versioned={...start,receipt_version:1};
const proofOf=body=>createHash('sha256').update(JSON.stringify(['przydas-form-v1',body.receipt_nonce,body.answers])).digest('hex');
const delivered=receipt=>({ok:true,submitted:true,receipt_version:1,receipt});
const noReceipt={ok:true,submitted:false,receipt_version:1,receipt:null};
async function until(predicate){
  const limit=Date.now()+2500;
  while(!predicate() && Date.now()<limit)await new Promise(r=>setTimeout(r,5));
  assert.ok(predicate(),'waiting for the last asynchronous action');
}
const completed=p=>until(()=>!p.form.hasAttribute('aria-busy'));

test('C01 • only the submitted snapshot proves delivery, even with a late draft receipt',async t=>{
  const gate=Promise.withResolvers(),result=Promise.withResolvers();
  let proof;
  const p=await open(t,[versioned,body=>{proof=proofOf(body);return result.promise;},body=>{
    assert.equal(body.receipt,proof);
    return delivered(proof);
  }],async({onSubmitted})=>{await gate.promise;onSubmitted();return null;});
  p.send();p.send();
  assert.equal(p.input.disabled,true);
  await until(()=>p.calls.length===2);
  assert.match(p.calls[1].receipt_nonce,/^[a-f0-9]{32}$/);
  assert.deepEqual(Object.values(p.w.sessionStorage),[proof]);
  const stored=JSON.stringify(p.w.sessionStorage);
  for(const field of [p.input.value,p.calls[1].token,p.calls[1].receipt_nonce])assert.equal(stored.includes(field),false);
  gate.resolve();await wait();
  result.resolve(new Error('delivery response lost'));
  await completed(p);
  assert.deepEqual(p.actions(),['get','submit','receipt']);
  assert.deepEqual(Object.keys(p.calls[2]).sort(),['action','receipt','token']);
  assert.equal(p.q('#success-overlay').hidden,false);
  assert.equal(p.w.sessionStorage.length,0);
  assert.equal(p.q('.submit').disabled,true);
});

test('C01 • an uncertain write stays read-only across retry and refresh in this tab',async t=>{
  const p=await open(t,[versioned,new Error('offline'),noReceipt,new Error('still offline')]);
  p.send();await completed(p);
  const proof=proofOf(p.calls[1]);
  assert.match(p.q('.submit').textContent,/Sprawdź stan/);
  p.send();p.send();await completed(p);
  assert.deepEqual(p.actions(),['get','submit','receipt','receipt']);
  assert.deepEqual(p.calls[2],p.calls[3]);
  assert.equal(p.input.value,'Wariant A');
  assert.equal(p.input.disabled,true);
  assert.equal(p.q('#success-overlay').hidden,true);
  const stored={...p.w.sessionStorage};
  const r=await open(t,[noReceipt,delivered(proof)],undefined,stored);
  await until(()=>r.q('.state .submit'));
  assert.equal(r.d.activeElement,r.q('.state .submit'));
  assert.equal(r.q('form'),null);
  const retry=r.q('.state .submit');
  retry.click();retry.click();
  await until(()=>r.q('.state .success-icon'));
  assert.deepEqual(r.actions(),['receipt','receipt']);
  assert.deepEqual(r.calls,[p.calls[2],p.calls[2]]);
  assert.equal(r.w.sessionStorage.length,0);
  assert.equal(r.d.activeElement,r.q('#card h2'));
});

test('C01 • mismatched, generic and missing receipts never confirm the current version',async t=>{
  const p=await open(t,[versioned,legacy,delivered('0'.repeat(64)),prior,delivered(null)]);
  p.send();await completed(p);
  assert.deepEqual(p.actions(),['get','submit','receipt']);
  assert.equal(p.q('#success-overlay').hidden,true);
  p.send();await completed(p);
  assert.equal(p.w.sessionStorage.length,1);
  assert.equal(p.input.disabled,true);
  p.send();await completed(p);
  assert.deepEqual(p.actions(),['get','submit','receipt','receipt','receipt']);
  assert.equal(p.q('#success-overlay').hidden,true);
  assert.equal(p.q('form'),null);
  assert.equal(p.q('.receipt-values [name=uwagi]').value,'Wariant A');
  assert.match(p.q('.receipt-note').textContent,/ostatnie zmiany/);
  assert.equal(p.w.sessionStorage.length,0);
});

test('C01 • the other tab cannot confirm its own version, even with the same answers',async t=>{
  const p=await open(t,[versioned,body=>delivered(proofOf(body))]);
  const r=await open(t,[versioned,delivered(null)]);
  p.send();r.send();await Promise.all([completed(p),completed(r)]);
  assert.deepEqual(p.calls[1].answers,r.calls[1].answers);
  assert.notEqual(proofOf(p.calls[1]),proofOf(r.calls[1]));
  assert.equal(p.q('#success-overlay').hidden,false);
  assert.equal(r.q('#success-overlay').hidden,true);
  assert.equal(r.q('form'),null);
  assert.deepEqual(r.actions(),['get','submit']);
});

test('C01 • before a new attempt only a definitive validation rejection allows editing',async t=>{
  const p=await open(t,[versioned,{ok:false,status:422,message:'Sprawdź dane.'},noReceipt,body=>delivered(proofOf(body))]);
  p.send();await completed(p);
  assert.equal(p.w.sessionStorage.length,0);
  assert.equal(p.input.disabled,false);
  p.input.value='Wariant B';p.send();await completed(p);
  assert.deepEqual(p.actions(),['get','submit','receipt','submit']);
  assert.equal(p.calls[3].answers.uwagi,'Wariant B');
  assert.notEqual(p.calls[1].receipt_nonce,p.calls[3].receipt_nonce);
  assert.equal(p.q('#success-overlay').hidden,false);
});

test('C01 • no write without verified tab storage, previous attempt stays intact',async t=>{
  const p=await open(t,[versioned]);
  const storage=p.w.Storage.prototype;
  const get=storage.getItem;
  let reads=0;
  storage.getItem=function(key){if(++reads===2)throw new Error('unavailable');return get.call(this,key);};
  p.send();await completed(p);
  assert.deepEqual(p.actions(),['get']);
  assert.equal(p.w.sessionStorage.length,0);
  assert.equal(p.input.disabled,false);
  assert.match(p.q('#form-error').textContent,/Nie wysłaliśmy/);
  const key='przydas.form.v1.'+createHash('sha256').update(p.calls[0].token).digest('hex');
  p.w.sessionStorage.setItem(key,'a'.repeat(64));
  p.send();await completed(p);
  assert.deepEqual(p.actions(),['get']);
  assert.equal(p.w.sessionStorage.getItem(key),'a'.repeat(64));
});

test('C01 • expiry during status lookup leaves entered values and never repeats submit',async t=>{
  const p=await open(t,[versioned,new Error('offline'),{ok:false,status:410,code:'expired'}]);
  p.send();await completed(p);p.send();
  assert.match(p.q('#form-error').textContent,/Nie możemy już sprawdzić/);
  assert.deepEqual(p.actions(),['get','submit','receipt']);
  assert.equal(p.input.disabled,true);
  assert.equal(p.input.value,'Wariant A');
  assert.equal(p.q('#success-overlay').hidden,true);
});

for(const status of [400,403,404,409,410,429]){
  test('C01 • a transport replay returning '+status+' cannot undo the first commit',async t=>{
    let proof;
    const p=await open(t,[versioned,body=>{proof=proofOf(body);return {ok:false,status};},()=>delivered(proof)]);
    p.send();await completed(p);
    assert.deepEqual(p.actions(),['get','submit','receipt']);
    assert.equal(p.q('#success-overlay').hidden,false);
    assert.equal(p.input.disabled,true);
    assert.equal(p.w.sessionStorage.length,0);
  });
}
test('C01 • rate limits on submit and status preserve the first proof and never unlock editing',async t=>{
  const limited={ok:false,status:429,code:'rate_limited'};
  const p=await open(t,[versioned,limited,limited,noReceipt]);
  p.send();await completed(p);
  assert.equal(p.w.sessionStorage.length,1);
  p.send();await completed(p);
  assert.deepEqual(p.actions(),['get','submit','receipt','receipt']);
  assert.equal(p.calls[3].receipt,proofOf(p.calls[1]));
  assert.equal(p.input.disabled,true);
  assert.equal(p.w.sessionStorage.length,1);
});
