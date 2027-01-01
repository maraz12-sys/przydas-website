import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountTrialWinbackAction } from '../src/lib/trial-winback-action.mjs';

const token = '00000000-0000-4000-8000-000000000001.' + 'b'.repeat(64);
const endpoint = 'https://example.invalid/offer';
const response = status => Response.json({ok:true,status});
function mount(handle, hash = '#t=' + token) {
  const dom = new JSDOM('<main data-offer-lookup="january-2027" data-action="activate" data-endpoint="'+endpoint+'"><h1 hidden>Odbierz dodatkowe 30 dni</h1><p class="description" hidden>30 dni</p><p data-winback-status tabindex="-1"></p><button hidden disabled data-winback-submit>30 dni</button><a hidden data-winback-app>Przejdź do Przydasia</a></main>',{url:'https://example.invalid/powrot/'+hash});
  const doc = dom.window.document;
  const root = doc.querySelector('main');
  const button = root.querySelector('button');
  const title = root.querySelector('h1');
  const status = root.querySelector('[data-winback-status]');
  const requests = [];
  const request = async (url,opt) => {
    requests.push({url,opt});
    return handle(opt, requests.length);
  };
  mountTrialWinbackAction(root, dom.window.location, request);
  const wait = async () => {
    // The WebCrypto digest and the Response readers may finish on different queues.
    for(let i=0;i<200 && status.dataset.kind==='pending';i++) await new Promise(r=>setTimeout(r,5));
    assert.notEqual(status.dataset.kind,'pending');
  };
  return {dom,root,button,title,status,requests,wait};
}

for (const state of ['standard','january','january_active','january_expired']) {
  test('read-only link preview, then only explicit confirmation: '+state, async()=>{
    const x=mount(opt=>opt.method==='GET'? response(state) :
      Response.json({ok:true,status:'activated',ends_at:state==='standard'?'2027-02-12T10:00:00Z':'2027-01-31T23:00:00Z'}));
    x.button.click();
    await x.wait();
    assert.equal(x.requests.length,1);
    const {url,opt}=x.requests[0];
    assert.equal(url,endpoint);
    assert.equal(opt.method,'GET');
    assert.equal(opt.cache,'no-store');
    assert.equal(opt.credentials,'omit');
    assert.equal(opt.referrerPolicy,'no-referrer');
    assert.equal(opt.redirect,'error');
    assert.ok(!JSON.stringify(opt).includes(token));
    assert.match(opt.headers['X-Przydas-Offer'],/^[0-9a-f-]{36}\.[a-f0-9]{64}$/);
    if (state==='standard' || state==='january') {
      assert.equal(x.button.disabled,false);
      assert.equal(x.button.hidden,false);
      assert.match(x.title.textContent,state==='standard'?/30 dni/:/Włącz pakiet BIZNES za 0 zł/);
      x.button.click();x.button.click();
      await x.wait();
      assert.equal(x.requests.length,2);
      assert.equal(x.requests[1].opt.method,'POST');
      assert.deepEqual(JSON.parse(x.requests[1].opt.body),{action:state==='standard'?'activate':'activate_january',token});
      assert.match(x.status.textContent,state==='standard'?/12 lutego/:/31 stycznia 2027/);
      assert.doesNotMatch(x.status.textContent,/1 lutego/);
    } else {
      assert.match(x.status.textContent,state==='january_active'?/31 stycznia/:/15 stycznia/);
      assert.equal(x.root.querySelector('a').hidden,false);
      assert.equal(x.button.hidden,true);
      x.button.click();
      assert.equal(x.requests.length,1);
    }
    x.dom.window.close();
  });
}

test('bad proof, lost network, expired at click, stale tabs do not cause blind activation',async()=>{
  for (const hash of ['', '#t=a', '#t='+token+'&t='+token]) {
    const no=mount(()=>assert.fail(),hash); no.button.click();
    assert.equal(no.requests.length,0); no.dom.window.close();
  }
  const x=mount((_,i)=>[null,Response.json({}, {status:503}),response('standard'),Response.json({}, {status:400}),response('january'),Response.json({}, {status:400}),response('january_expired')][i]);
  await x.wait();assert.equal(x.status.dataset.kind,'error');
  x.button.click();await x.wait();
  assert.equal(x.requests[1].opt.method,'GET');
  x.button.click();await x.wait();
  assert.match(x.title.textContent,/BIZNES/);
  assert.equal(x.requests.length,4);
  x.button.click();await x.wait();
  assert.match(x.status.textContent,/15 stycznia/);
  assert.equal(x.requests.length,6);
  assert.equal(x.button.hidden,true);
  x.dom.window.close();
});
test('restoring the longer original terms must restore heading, copy and CTA together', async()=>{
  const x = mount((_, i) => [null, response('january'), Response.json({}, {status:400}), response('standard'),Response.json({ok:true,status:'activated',ends_at:'2027-02-13T10:00:00Z'})][i]);
  await x.wait();
  assert.match(x.title.textContent,/BIZNES/);
  x.button.click(); await x.wait();
  assert.equal(x.requests.length,3);
  assert.equal(x.title.textContent,'Odbierz dodatkowe 30 dni');
  assert.equal(x.root.querySelector('.description').textContent,'30 dni');
  assert.equal(x.button.textContent, '30 dni');
  assert.equal(x.button.disabled,false);
  x.button.click(); await x.wait();
  assert.equal(x.requests.length,4);
  assert.equal(JSON.parse(x.requests[3].opt.body).action,'activate');
  assert.match(x.status.textContent,/13 lutego/);
  x.dom.window.close();
});
