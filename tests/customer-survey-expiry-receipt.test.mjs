
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {JSDOM} from 'jsdom';
import {mountSurvey,surveyCopy} from '../src/lib/customer-surveys/renderer.mjs';

const page=fs.readFileSync(new URL('../src/pages/ankieta.astro',import.meta.url),'utf8');
const script=stripTypeScriptTypes(page.match(/<script>([\s\S]*?)<\/script>/)[1],{mode:'strip'})
  .replace(/^import .*;$/gm,'')
  .replace("import(/* @vite-ignore */ '/form-logo.mjs')","Promise.resolve(null)");
const token='11111111-1111-4111-8111-111111111111.'+'A'.repeat(43);
const schema={title:'Próba ankiety',intro:'',thanks:'Dziękujemy za udział.',questions:[{id:'remarks',type:'long',label:'Uwagi testowe',required:true}]};
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

async function open({fragment=token,state=null,reply}){
  const url='https://xn--przyda-8ib.pl/ankieta/'+(fragment?'#'+fragment:'');
  const dom=new JSDOM(page,{runScripts:'outside-only',url});
  const calls=[];
  dom.window.history.replaceState(state,'',url);
  Object.assign(dom.window,{mountSurvey,surveyCopy,AbortSignal,fetch:async(_url,request)=>{
    const call=JSON.parse(request.body);calls.push(call);
    const res=reply?.(call,calls)??{data:call.action==='get'?{ok:true,submitted:false,definition:schema}:{ok:true,submitted:true}};
    return {ok:!res.status,status:res.status??200,json:async()=>res.data};
  }});
  dom.window.eval(script);
  await tick();
  return {dom,calls};
}

function fillAndSubmit(win){
  const field=win.document.querySelector('textarea');
  field.value='Testowa odpowiedź';
  field.dispatchEvent(new win.Event('input'));
  win.document.querySelector('button[type=submit]').click();
  return field;
}

test('expired survey preserves answers, focuses the instruction and prevents another send',async()=>{
  const {dom,calls}=await open({reply:({action})=>action==='submit'?{status:409,data:{ok:false,message:'Link jest nieważny lub wygasł.'}}:null});
  try{
    const field=fillAndSubmit(dom.window);
    await tick();
    const status=dom.window.document.querySelector('form [role=status]');
    const button=dom.window.document.querySelector('button[type=submit]');
    assert.match(status.textContent,/Poproś organizatora o nowy link/);
    assert.equal(dom.window.document.activeElement,status);
    assert.equal(field.value,'Testowa odpowiedź');
    assert.equal(button.disabled,true);
    button.click();
    assert.deepEqual(calls.map(call=>call.action),['get','submit']);
    assert.equal(dom.window.history.state,null);
  }finally{dom.window.close();}
});

test('successful survey refresh shows a receipt without a token, payload or another network call',async()=>{
  const first=await open({});
  let state;
  try{
    fillAndSubmit(first.dom.window);
    await tick();
    assert.match(first.dom.window.document.querySelector('form').textContent,/Dziękujemy za odpowiedź/);
    assert.equal(first.dom.window.location.hash,'');
    assert.deepEqual(first.calls.map(call=>call.action),['get','submit']);
    state=first.dom.window.history.state;
    assert.equal(JSON.stringify(state),'{"customerSurveySubmitted":true}');
  }finally{first.dom.window.close();}
  const refresh=await open({fragment:'',state});
  try{
    assert.match(refresh.dom.window.document.querySelector('#survey-host').textContent,/Odpowiedź została już zapisana/);
    assert.equal(refresh.dom.window.document.querySelector('form'),null);
    assert.deepEqual(refresh.calls,[]);
  }finally{refresh.dom.window.close();}
  const newLink=await open({state});
  try{assert.deepEqual(newLink.calls.map(call=>call.action),['get']);assert.ok(newLink.dom.window.document.querySelector('form'));}
  finally{newLink.dom.window.close();}
});

