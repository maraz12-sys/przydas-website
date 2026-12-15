import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const source=fs.readFileSync(new URL('../src/pages/potwierdzenie-rezerwacji.astro',import.meta.url),'utf8');
const script=source.match(/<script define:vars=\{\{ apiUrl \}\}>([\s\S]*?)<\/script>/)[1];
async function fixture(data){const dom=new JSDOM('<main id="app"></main>',{url:'https://xn--przyda-8ib.pl/potwierdzenie-rezerwacji?t='+'a'.repeat(43),runScripts:'outside-only'}),calls=[];dom.window.fetch=async(url,options)=>{assert.equal(url,'https://edge.example.invalid/confirmation');calls.push(JSON.parse(options.body));return {ok:data.ok!==false,json:async()=>calls.length===1?data:{ok:true}}};dom.window.eval('const apiUrl="https://edge.example.invalid/confirmation";'+script);await new Promise(resolve=>setImmediate(resolve));return {dom,calls};}
test('actual customer page shows server net/VAT, total gross and remaining labels with explicit consent before confirmation',async()=>{
 const f=await fixture({ok:true,status:'oczekuje',display:{cena_netto_vat:'1400 zł netto + 23% VAT',kwota:'1722 zł',zadatek_otrzymany:'300 zł',pozostalo_do_zaplaty:'1422 zł'},display_labels:{cena_netto_vat:'Cena netto i VAT',kwota:'Razem brutto',zadatek_otrzymany:'Otrzymany zadatek',pozostalo_do_zaplaty:'Pozostało do zapłaty'},confirmation_statement:'Zgoda na podane ustalenia'});
 try{const doc=f.dom.window.document;assert.deepEqual([...doc.querySelectorAll('.row small')].map(e=>e.textContent),['Cena netto i VAT','Razem brutto','Otrzymany zadatek','Pozostało do zapłaty']);assert.match(doc.body.textContent,/1400 zł netto \+ 23% VAT/);assert.match(doc.body.textContent,/1422 zł/);assert.equal(f.calls.length,1);assert.equal(doc.querySelector('#submit').disabled,true);const accepted=doc.querySelector('#accepted');accepted.checked=true;accepted.dispatchEvent(new f.dom.window.Event('change'));doc.querySelector('#form').dispatchEvent(new f.dom.window.Event('submit',{cancelable:true}));await new Promise(resolve=>setImmediate(resolve));assert.equal(f.calls.length,2);assert.equal(f.calls[1].action,'confirm');assert.equal(f.calls[1].statement_accepted,true);assert.match(doc.body.textContent,/Rezerwacja potwierdzona/);}finally{f.dom.window.close()}
});
test('changed price displays an explicit new-confirmation state and creates no offer or acceptance form',async()=>{const f=await fixture({ok:false,code:'price_changed'});try{assert.match(f.dom.window.document.body.textContent,/Cena została zmieniona/);assert.match(f.dom.window.document.body.textContent,/Poproś nas o nowe potwierdzenie\./);assert.equal(f.dom.window.document.querySelector('form'),null);assert.equal(f.calls.length,1)}finally{f.dom.window.close()}});
test('server labels and values remain escaped',async()=>{const f=await fixture({ok:true,status:'oczekuje',display:{kwota:'<img src=x onerror=alert(1)>'},display_labels:{kwota:'Razem <b>brutto</b>'}});try{assert.equal(f.dom.window.document.querySelector('img'),null);assert.equal(f.dom.window.document.querySelector('.row b'),null);assert.equal(f.dom.window.document.querySelector('.row small').textContent,'Razem <b>brutto</b>')}finally{f.dom.window.close()}});

for(const page of ['formularz','potwierdzenie-rezerwacji']){
  test(page+' uses a consistent first-person voice for the company',async()=>{
    const {readFile}=await import('node:fs/promises');
    const pageSource=await readFile(new URL('../src/pages/'+page+'.astro',import.meta.url),'utf8');
    assert.doesNotMatch(pageSource,/organizator/i);
    assert.match(pageSource,/skontaktuj się z nami/i);
    assert.match(pageSource,/poproś nas o nowy link/i);
  });
}
