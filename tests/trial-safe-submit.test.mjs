import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import worker from '../src/prelaunch-worker.js'

const source=readFileSync(new URL('../src/pages/test.astro',import.meta.url),'utf8')
const script=source.match(/<script define:vars=\{\{[^\n]+ is:inline>\s*([\s\S]*?)<\/script>/)[1]
const tick=()=>new Promise(resolve=>setImmediate(resolve))
function setup(t, unavailable=false) {
  const dom=new JSDOM(source.match(/<form id="trial-form"[\s\S]*?<\/form>/)[0]+'<div data-success hidden></div>',
    {url:'https://example.invalid/test/',runScripts:'outside-only'})
  t.after(()=>dom.window.close())
  const w=dom.window,form=w.document.forms[0],calls=[]
  w.HTMLElement.prototype.scrollIntoView=()=>{}
  if(unavailable)Object.defineProperty(w,'sessionStorage',{get(){throw new w.DOMException('blocked','SecurityError')}})
  Object.assign(w,{supabaseUrl:'https://example.invalid',supabasePublishableKey:'mock',termsVersion:'a',
    privacyVersion:'b',marketingConsentVersion:'c',dpaVersion:'d',fetch:async (url,options)=>{
      calls.push({url,method:options.method,body:JSON.parse(options.body)})
      return {ok:true,json:async()=>({})}
    }})
  const fields=Array.from(form.querySelectorAll('input,button'))
  function fill(){
    for(const id of ['first_name','last_name','company_name','password','password_repeat'])
      form.elements.namedItem(id).value='TestowaWartosc!9'
    form.elements.email.value='konto@example.invalid'
    form.elements.legal.checked=true
  }
  return {w,form,fields,fill,calls,run:()=>w.eval(script),send:()=>form.dispatchEvent(new w.Event('submit',{cancelable:true}))}
}
test('bez JS oraz przy niekompletnym DOM nie ma danych do natywnej wysyłki',t=>{
  const {w,form,fields,fill,run}=setup(t)
  assert.match(source,/<meta http-equiv="Content-Security-Policy" content="form-action 'none'"/)
  assert.equal(form.method,'post')
  assert.equal(fields.length,9)
  assert.ok(fields.every(x=>x.disabled && !x.name))
  w.document.querySelector('[data-success]').remove()
  run();fill()
  assert.ok(fields.every(x=>x.disabled))
  assert.deepEqual([...new w.FormData(form)],[])
})
test('brak pamięci sesji nie blokuje działania, wyłącznie inicjowane żądanie POST',async t=>{
  const {w,form,fields,run,fill,calls,send}=setup(t,true)
  run();fill()
  assert.ok(fields.every(x=>!x.disabled))
  assert.deepEqual([...new w.FormData(form)],[])
  assert.equal(send(),false)
  assert.equal(send(),false)
  await tick()
  assert.equal(calls.length,1)
  assert.equal(calls[0].method,'POST')
  assert.equal(calls[0].url,'https://example.invalid/auth/v1/signup')
  assert.equal(calls[0].body.data.intended_plan,null)
  assert.equal(calls[0].body.data.intended_cycle,'monthly')
  assert.equal(calls[0].body.data.legal_acknowledged,true)
  assert.equal(w.location.search,'')
  assert.equal(form.hidden,true)
  assert.equal(send(),false)
  assert.equal(calls.length,1)
})
test('błąd oddaje kontrolę, plan pozostaje poprawny, walidacja przypięta do pola',async t=>{
  const {w,form,run,fill,calls,send}=setup(t)
  w.sessionStorage.setItem('przydas_trial_plan','zespol')
  w.sessionStorage.setItem('przydas_trial_billing','annual')
  run();fill()
  const input=form.elements.email
  input.value=''
  assert.equal(send(),false)
  assert.equal(input.getAttribute('aria-invalid'),'true')
  fill();input.dispatchEvent(new w.Event('input',{bubbles:true}))
  assert.equal(input.getAttribute('aria-invalid'),'false')
  const original=w.fetch
  w.fetch=async()=>({ok:false,status:429,json:async()=>({})})
  send();await tick()
  assert.equal(form.hidden,false)
  assert.equal(form.querySelector('button').disabled,false)
  w.fetch=original
  send();await tick()
  assert.equal(calls.length,1)
  assert.equal(calls[0].body.data.intended_plan,'zespol')
  assert.equal(calls[0].body.data.intended_cycle,'annual')
})
test('serwer odrzuca natywne przesłanie do strony rejestracji, GET pozostaje dostępny',async()=>{
  for(const path of ['/test','/test/','/test/index.html']){
    for(const method of ['GET','HEAD','POST']){
      let count=0
      const result=await worker.fetch(new Request('https://example.invalid'+path,{method}),{ASSETS:{fetch:async()=>{count++;return new Response(null)}}})
      assert.equal(result.status,method==='POST'?405:200)
      assert.equal(count,method==='POST'?0:1)
      if(method==='POST')assert.equal(result.headers.get('Cache-Control'),'no-store')
    }
  }
})
