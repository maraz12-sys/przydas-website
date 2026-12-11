
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {mountCustomerDraft} from '../public/customer-drafts.mjs';
import {connectCustomerDraft} from '../public/customer-draft-transport.mjs';
import {applyFormBranding} from '../public/form-logo.mjs';
import {renderPrivacyNotice} from '../public/form-privacy.mjs';
import {renderInvoiceFields,wireInvoiceFields,readInvoiceAnswers} from '../public/invoice-fields.mjs';
import {mountSurvey,surveyCopy} from '../src/lib/customer-surveys/renderer.mjs';

const formToken = 'synthetic-only-form-token-more-than-30-characters';
const surveyToken = '11111111-1111-4111-8111-111111111111.' + 'Z'.repeat(43);
const formFields = [
  {key:'rodzaj_wydarzenia',label:'Rodzaj',type:'select',options:['Urodziny','Piknik']},
  {key:'pakiet',label:'Pakiet',type:'select',package_choices:[
    {value:'same',label:'Pakiet',pakiet_id:31,event_types:['Urodziny'],restricted:true},
    {value:'same',label:'Pakiet',pakiet_id:32,event_types:['Urodziny'],restricted:true}]},
  {key:'uwagi',label:'Uwagi testowe',type:'textarea',required:true},
  {key:'faktura_wymagana',label:'Faktura',type:'checkbox'},
];
const definition = {title:'Ankieta próbna',intro:'',thanks:'Dziękujemy za udział.',questions:[
  {id:'extra',label:'Podaj szczegóły',type:'boolean'},
  {id:'dependent',label:'Dodatkowe uwagi',type:'long',condition:{questionId:'extra',op:'eq',value:true}},
  {id:'score',label:'Ocena',type:'rating',min:1,max:5},
  {id:'choices',label:'Wybór',type:'multiple',options:['A','B']},
  {id:'remarks',label:'Uwagi testowe',type:'long',required:true},
]};
const setups = {
  form: {path:'formularz',token:formToken,notes:'uwagi',data:{ok:true,fields:formFields}},
  survey: {path:'ankieta',token:surveyToken,notes:'remarks',data:{ok:true,definition}},
};
const reply = (data, status = 200) => ({ok:status===200,status,json:async()=>structuredClone(data)});
const tick = async () => { for(let index=0;index<4;index++) await new Promise(setImmediate); };

function mockServer(kind) {
  const calls = [];
  let row = null;
  let mode = '';
  let next = 0;
  const revisions = [41,7,92,16];
  async function send(call) {
    calls.push(structuredClone(call));
    assert.equal(call.kind, kind);
    assert.equal(call.token, setups[kind].token);
    assert.match(call.resumeKey, /^[a-f0-9]{32}$/);
    if (mode === 'expired') return reply({ok:false,code:'expired'},410);
    if (mode === 'submitted') return reply({ok:false,code:'draft_submitted'},409);
    if (row && row.key !== call.resumeKey) return reply({ok:false,code:'draft_unavailable'},403);
    if (call.action === 'draft_read') {
      assert.deepEqual(Object.keys(call).sort(), ['action','kind','resumeKey','token']);
      return reply({ok:true,draft:row?.draft ?? null});
    }
    assert.equal(call.action,'draft_save');
    assert.deepEqual(Object.keys(call).sort(), ['action','consent','draft','kind','resumeKey','revision','token']);
    assert.equal(call.consent,true);
    if (row && call.revision !== row.draft.revision) {
      if (row.previousRevision === call.revision && JSON.stringify(row.draft.data) === JSON.stringify(call.draft)) return reply({ok:true,draft:row.draft});
      return reply({ok:false,code:'draft_conflict',draft:row.draft},409);
    }
    assert.equal(call.revision,row?.draft.revision ?? 0);
    row = {key:call.resumeKey,previousRevision:call.revision,draft:{revision:revisions[next++],data:structuredClone(call.draft),updatedAt:'2026-12-11T00:00:00.000Z'}};
    if (mode === 'lost') { mode=''; throw new Error('synthetic response lost'); }
    return reply({ok:true,draft:row.draft});
  }
  return {calls,send,setMode:value=>{mode=value;},get row(){return row;}};
}

async function open(kind, server, options = {}) {
  const setup = setups[kind];
  const source = fs.readFileSync(new URL('../src/pages/'+setup.path+'.astro',import.meta.url),'utf8');
  const html = source.slice(source.toLowerCase().indexOf('<!doctype html>'));
  const dom = new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true,url:'https://synthetic.invalid/'+setup.path+'/'+(kind==='form'?'?t=':'#')+setup.token});
  const win = dom.window;
  const calls = [];
  let copied = '';
  Object.defineProperty(win.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}}});
  const connectCustomerDraft = async identity => {
    assert.equal(identity.kind,kind);
    assert.equal(identity.token,setup.token);
    if (options.allow === false) return null;
    if (options.wait) await options.wait;
    return server.send;
  };
  Object.assign(win,{
    mountSurvey,surveyCopy,mountCustomerDraft,connectCustomerDraft,applyFormBranding,renderPrivacyNotice,
    renderInvoiceFields,wireInvoiceFields,readInvoiceAnswers,AbortSignal,
    fetch:async(_url, init)=>{
      const call=JSON.parse(init.body);
      calls.push(call);
      assert.ok(['get','submit'].includes(call.action),'the site API never receives a draft or code');
      const result = await options.siteReply?.(call);
      return result ?? reply(call.action==='get'?setup.data:{ok:true,submitted:true});
    },
  });
  const extracted = kind==='form'
    ? source.match(/<script type="module" define:vars=\{\{ apiUrl \}\}>([\s\S]*?)<\/script>/)[1]
    : stripTypeScriptTypes(source.match(/<script>([\s\S]*?)<\/script>/)[1],{mode:'strip'});
  const script = extracted.replace(/^\s*import .*;$/gm,'')
    .replace("import(/* @vite-ignore */ '/form-logo.mjs')","Promise.resolve(null)")
    .replace(/import\((?:\/\* @vite-ignore \*\/ )?'\/customer-draft-transport\.mjs'\)/g,"Promise.resolve({connectCustomerDraft})")
    .replace(/import\((?:\/\* @vite-ignore \*\/ )?'\/customer-drafts\.mjs'\)/g,"Promise.resolve({mountCustomerDraft})");
  win.eval('const apiUrl="https://synthetic.invalid/booking-api";\n'+script);
  await tick();
  const select = selector => win.document.querySelector(selector);
  const control = name => select('form').elements.namedItem(name);
  const button = name => [...win.document.querySelectorAll('button')].find(item=>item.textContent===name);
  const change = (name,value,index=null) => {
    const input = index===null?control(name):control(name)[index];
    if (input.type==='checkbox'||input.type==='radio') input.checked=value;
    else if (input.tagName==='SELECT' && typeof value==='number') input.selectedIndex=value;
    else input.value=value;
    input.dispatchEvent(new win.Event(['SELECT'].includes(input.tagName)||['checkbox','radio'].includes(input.type)?'change':'input',{bubbles:true}));
  };
  const draftCode = () => select('.draft-code input').value;
  const resume = async key => {
    button('Wznów wypełnianie').click();
    select('.draft-resume input').value = key;
    button('Otwórz szkic').click();
    await tick();
  };
  return {win,select,control,button,change,draftCode,resume,calls,copied:()=>copied,
    notes:()=>control(setup.notes).value,
    writeNotes:value=>change(setup.notes,value),
    async save(){select('.draft-consent input').click();button('Zapisz szkic').click();await tick();},
    close:()=>win.close()};
}

test('the HTTP adapter uses the authorized capability check and keeps draft credentials in POST JSON', async () => {
  for (const [kind, {token}] of Object.entries(setups)) {
    const calls = [];
    const key = 'b'.repeat(32);
    const send = await connectCustomerDraft({kind,token}, async (url, init) => {
      const endpoint = new URL(url);
      assert.equal(endpoint.pathname,'/functions/v1/client-drafts-public');
      assert.equal(endpoint.search,'');
      assert.equal(endpoint.hash,'');
      assert.equal(init.method,'POST');
      assert.equal(init.credentials,'omit');
      assert.equal(init.cache,'no-store');
      assert.equal(init.referrerPolicy,'no-referrer');
      assert.deepEqual(init.headers,{'Content-Type':'application/json'});
      calls.push(JSON.parse(init.body));
      return reply({ok:true,draftSupported:true});
    });
    assert.equal(typeof send,'function');
    assert.deepEqual(calls,[{action:'draft_availability',kind,token}]);
    await send({action:'draft_read',resumeKey:key});
    assert.deepEqual(calls[1],{action:'draft_read',resumeKey:key,kind,token});
  }
});

test('the HTTP adapter quietly denies missing, malformed, expired or unavailable access', async () => {
  const identity = {kind:'form',token:formToken};
  for (const response of [
    reply({ok:true}),reply({ok:true,draftSupported:'true'}),
    reply({ok:true,draftSupported:true},403),reply({ok:false,code:'expired'},410),
  ]) assert.equal(await connectCustomerDraft(identity, async () => response),null);
  assert.equal(await connectCustomerDraft(identity, async () => {throw new Error('test outage');}),null);
});

for (const kind of Object.keys(setups)) {
  test(kind+': an unavailable draft adapter leaves existing submit and data entry available', async () => {
    const server=mockServer(kind), page=await open(kind,server,{allow:false});
    try {
      page.writeNotes('Test bez szkicu');
      assert.equal(page.select('.customer-draft'),null);
      page.select('button[type="submit"]').click();
      await tick();
      assert.deepEqual(page.calls.map(call=>call.action),['get','submit']);
      assert.deepEqual(server.calls,[]);
    } finally { page.close(); }
  });

  test(kind+': a click saves explicitly, a lost reply preserves the code, and a new device has to enter it', async () => {
    const server=mockServer(kind), page=await open(kind,server);
    try {
      assert.match(page.select('.draft-notice').textContent,/Zachowaj kod/);
      assert.match(page.select('.draft-consent').textContent,/serwerze Przydasia na okres do 7 dni/);
      assert.equal(page.button('Zapisz szkic').disabled,true);
      page.writeNotes('Testowy wpis <img src=x>');
      page.button('Zapisz szkic').click();
      assert.deepEqual(server.calls,[]);
      server.setMode('lost');
      await page.save();
      const code=page.draftCode();
      assert.match(code,/^[a-f0-9]{32}$/);
      assert.match(page.select('.draft-status').textContent,/Nie mamy potwierdzenia/);
      assert.equal(page.select('.draft-consent input').checked,false);
      assert.equal(page.button('Zapisz szkic').disabled,true);
      assert.equal(page.notes(),'Testowy wpis <img src=x>');
      page.button('Skopiuj kod').click();
      await tick();
      assert.equal(page.copied(),code);
      await page.save();
      assert.equal(server.row.draft.revision,41);
      assert.deepEqual(server.calls[0],server.calls[1]);
      assert.match(page.select('.draft-status').textContent,/Szkic zapisano/);
      assert.equal(page.win.localStorage.length,0);
      assert.equal(page.win.sessionStorage.length,0);
      assert.equal(String(page.win.history.state).includes(code),false);
      assert.equal(page.win.location.href.includes(code),false);

      const next = await open(kind,server);
      try {
        assert.equal(next.notes(),'');
        assert.equal(server.calls.length,2);
        await next.resume('a'.repeat(32));
        assert.match(next.select('.draft-status').textContent,/Sprawdź link i kod/);
        assert.equal(next.notes(),'');
        await next.resume(code);
        assert.equal(next.notes(),page.notes());
        assert.equal(next.draftCode(),code);
        assert.equal(next.select('.draft-differences img'),null);
        assert.deepEqual(next.calls.map(call=>call.action),['get']);
      } finally { next.close(); }
    } finally { page.close(); }
  });

  test(kind+': mismatched revision offers both values and only an explicit choice saves a new revision', async () => {
    const server=mockServer(kind), first=await open(kind,server), second=await open(kind,server);
    try {
      first.writeNotes('Wersja początkowa');
      await first.save();
      await second.resume(first.draftCode());
      second.writeNotes('Ostatni serwerowy <strong>tekst</strong>');
      await second.save();
      first.writeNotes('Moja treść');
      await first.save();
      assert.equal(server.row.draft.revision,7);
      assert.equal(first.notes(),'Moja treść');
      assert.match(first.select('.draft-difference').textContent,/Moja treść/);
      assert.match(first.select('.draft-difference').textContent,/<strong>tekst<\/strong>/);
      assert.ok([...first.select('.draft-difference').querySelectorAll('strong')].every(item=>item.textContent==='Uwagi testowe'));
      assert.equal(first.win.document.activeElement.tagName,'H3');
      assert.equal(first.button('Zapisz moją wersję').disabled,true);
      first.select('.draft-consent input').click();
      first.button('Zapisz moją wersję').click();
      await tick();
      assert.equal(server.row.draft.revision,92);
      assert.equal(first.notes(),'Moja treść');
      second.writeNotes('Pozostaje w mojej karcie');
      await second.save();
      assert.equal(server.row.draft.revision,92);
      second.button('Wczytaj zapisany szkic').click();
      assert.equal(second.notes(),'Moja treść');
      assert.equal(server.row.draft.revision,92);
      assert.ok(server.calls.every(call=>call.action!=='submit'));
    } finally { first.close(); second.close(); }
  });

  test(kind+': expiry keeps the open text, and a completed submission replaces the draft controls', async () => {
    for (const mode of ['expired','submitted']) {
      const server=mockServer(kind), page=await open(kind,server);
      try {
        server.setMode(mode);
        page.writeNotes('Pozostaje przy wygaśnięciu');
        await page.save();
        if (mode==='expired') {
          assert.equal(page.notes(),'Pozostaje przy wygaśnięciu');
          assert.match(page.select('.draft-status').textContent,/Link wygasł/);
          assert.equal(page.select('button[type="submit"]').disabled,true);
        } else {
          assert.equal(page.select('.customer-draft'),null);
          assert.equal(page.select('form'),null);
          assert.match(page.win.document.body.textContent,/został już przekazany|Dziękujemy za udział/);
        }
        assert.deepEqual(page.calls.map(call=>call.action),['get']);
      } finally { page.close(); }
    }
  });

  test(kind+': normal submit keeps the issued draft code copyable until a receipt is confirmed', async () => {
    for (const mode of ['expired','uncertain']) {
      const server=mockServer(kind);
      let confirmed=false;
      const page=await open(kind,server,{siteReply:call=>{
        if(call.action==='submit'){
          if(mode==='expired')return reply({ok:false,code:'expired'},410);
          throw new Error('test response lost');
        }
        if(confirmed)return reply({ok:true,completed:true,submitted:true});
      }});
      try{
        page.writeNotes('Zapisany wpis próbny');
        await page.save();
        const code=page.draftCode();
        assert.match(code,/^[a-f0-9]{32}$/);
        assert.equal(page.copied(),'');
        page.writeNotes('Dodatkowe dane w tej karcie');
        const submit=page.select('button[type="submit"]');
        submit.click();
        await tick();
        assert.equal(page.notes(),'Dodatkowe dane w tej karcie');
        assert.equal(page.draftCode(),code);
        assert.equal(page.select('.draft-code').hidden,false);
        assert.equal(page.button('Zapisz szkic').disabled,true);
        assert.equal(page.button('Wznów wypełnianie').disabled,true);
        assert.equal(page.button('Skopiuj kod').disabled,false);
        assert.equal(page.select('.draft-code input').disabled,false);
        page.button('Skopiuj kod').click();
        await tick();
        assert.equal(page.copied(),code);
        assert.deepEqual(server.calls.map(call=>call.action),['draft_save']);

        if(mode==='expired'){
          assert.equal(submit.disabled,true);
          submit.click();
          assert.deepEqual(page.calls.map(call=>call.action),['get','submit']);
        } else {
          assert.equal(submit.disabled,false);
          assert.match(submit.textContent,/Sprawdź stan/);
          assert.deepEqual(page.calls.map(call=>call.action),['get','submit','get']);
          confirmed=true;
          submit.click();
          await tick();
          assert.equal(page.select('.customer-draft'),null);
          assert.deepEqual(page.calls.map(call=>call.action),['get','submit','get','get']);
        }
      } finally { page.close(); }
    }
  });

  test(kind+': the UTF-8 limit is checked before any draft request', async () => {
    const server=mockServer(kind), page=await open(kind,server);
    try {
      page.writeNotes('ł'.repeat(13_000));
      await page.save();
      assert.match(page.select('.draft-status').textContent,/za duży/);
      assert.equal(page.notes().length,13_000);
      assert.deepEqual(server.calls,[]);
    } finally { page.close(); }
  });
}

test('booking form restores stable package identity and in-progress invoice fields', async () => {
  const server=mockServer('form'), first=await open('form',server), second=await open('form',server);
  try {
    first.change('rodzaj_wydarzenia','Urodziny');
    first.change('pakiet',2);
    first.change('faktura_wymagana',true);
    first.change('invoice_buyerType','person');
    first.change('invoice_buyerFirstName','Testowa osoba');
    await first.save();
    assert.equal(server.row.draft.data.pakiet_id,32);
    assert.equal(server.row.draft.data.invoice_buyerFirstName,'Testowa osoba');
    assert.equal(Object.hasOwn(server.row.draft.data,'invoice_billing'),false);
    await second.resume(first.draftCode());
    assert.equal(second.control('pakiet').selectedIndex,2);
    assert.equal(second.control('invoice_buyerType').value,'person');
    assert.equal(second.control('invoice_buyerFirstName').value,'Testowa osoba');
  } finally { first.close(); second.close(); }
});

test('survey restores conditional and typed answers and excludes a now hidden response', async () => {
  const server=mockServer('survey'), first=await open('survey',server), second=await open('survey',server);
  try {
    first.change('extra',true,0);
    first.change('dependent','Treść warunkowa');
    first.change('score','4');
    first.change('choices',true,1);
    first.change('choices',true,0);
    await first.save();
    assert.deepEqual(server.row.draft.data,{extra:true,dependent:'Treść warunkowa',score:4,choices:['A','B']});
    await second.resume(first.draftCode());
    assert.equal(second.control('dependent').value,'Treść warunkowa');
    assert.equal(second.control('score').value,'4');
    assert.ok([...second.control('choices')].every(control=>control.checked));
    second.change('extra',true,1);
    await second.save();
    assert.equal(server.row.draft.data.extra,false);
    assert.equal(Object.hasOwn(server.row.draft.data,'dependent'),false);
  } finally { first.close(); second.close(); }
});

test('a late booking draft connection compares already entered data instead of replacing it', async () => {
  const server=mockServer('form'), first=await open('form',server);
  let enable;
  const wait=new Promise(resolve=>{enable=resolve;});
  const next=await open('form',server,{wait});
  try {
    first.writeNotes('Na serwerze');
    await first.save();
    next.writeNotes('Przed pojawieniem się przycisków');
    assert.equal(next.select('.customer-draft'),null);
    enable();
    await tick();
    await next.resume(first.draftCode());
    assert.equal(next.notes(),'Przed pojawieniem się przycisków');
    assert.match(next.select('.draft-difference').textContent,/Na serwerze/);
  } finally { first.close(); next.close(); }
});
