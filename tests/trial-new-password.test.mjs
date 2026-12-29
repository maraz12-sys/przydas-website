import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const template = readFileSync(new URL('../src/pages/test.astro', import.meta.url), 'utf8');
const validate = template.slice(template.indexOf('const validate = () =>'), template.indexOf("form.addEventListener('input'"));
function check(password, repeat = password) {
  const values = { first_name:'Jan', last_name:'Testowy', company_name:'Demo', email:'test@example.invalid',
    password, password_repeat:repeat };
  const errors = {};
  const result = runInNewContext(validate+'\nvalidate()', {
    clearErrors(){}, HTMLElement:class {}, field(name){return {value:values[name],checked:name==='legal'};},
    setError(name,message){errors[name]=message;}
  });
  return {ok:Boolean(result),errors};
}
test('Both new-password fields reflect the agreed limits before submission',()=>{
  assert.equal((template.match(/type="password" autocomplete="new-password" minlength="12" maxlength="128"/g)||[]).length,2);
  assert.ok(template.includes('12–128 znaków'));
});
test('Reject missing character classes and invalid lengths before signup',()=>{
  for (const candidate of ['Aa2!xxxxxxx','Aa2!'+'x'.repeat(125),'a2!'+'x'.repeat(9),'A2!'+'X'.repeat(9),'Aa!xxxyyymmm','Aa3'+'x'.repeat(9),'']){
    const {ok,errors}=check(candidate);
    assert.equal(ok,false);assert.ok(errors.password);
  }
});
test('Both length limits are supported and confirmation remains mandatory',()=>{
  for (const size of [12,128]){
    const password='Ab4!'+'x'.repeat(size-4);
    assert.equal(check(password).ok,true);
    assert.ok(check(password,'different').errors.password_repeat);
  }
});

test('Skrót na małym ekranie prowadzi do formularza bez wysłania i znika powyżej 900 px',()=>{
  assert.equal(template.split('href="#signup-title"').length-1,1);
  assert.match(template,/<a class="jump-to-trial" href="#signup-title">/);
  assert.match(template,/@media \(min-width:901px\) \{ \.jump-to-trial \{ display:none; \} \}/);
  assert.match(template,/id="signup-title"/);
});
