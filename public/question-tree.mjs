// One-way references keep every branch rooted and prevent cycles.
// This module is shared by the editor, public renderer and both Edge services.
export const TREE_KEY = 'przydas_tree_v1';
export function validateTree(data){
  const reject=msg=>{throw new Error('Nieprawidłowe drzewo pytań. '+msg)},idOk=x=>typeof x==='string'&&/^[qo][A-Za-z0-9_-]{1,42}$/.test(x);
  const title=(x,n)=>typeof x==='string'&&x.trim().length>0&&x.length<=n&&!/[\x00-\x1F]/.test(x);
  if(!Array.isArray(data)||data.length>200)reject('Możesz dodać do 200 pytań.');
  const known=new Map();
  const validated=data.map(t=>{
    if(!t||!idOk(t.id)||known.has(t.id)||!title(t.label,150)||!['text','number','choice'].includes(t.kind)||typeof t.required!=='boolean'||!Array.isArray(t.choices))reject('Sprawdź treść, typ i identyfikator pytania.');
    if(t.parent===null?t.when!==null:!known.get(t.parent)?.choices.some(o=>o.id===t.when))reject('Pytanie musi wskazywać odpowiedź z wcześniejszego pytania. Nie można utworzyć pętli.');
    if(t.kind==='choice'?(t.choices.length<2||t.choices.length>30):t.choices.length)reject('Dodaj od 2 do 30 odpowiedzi do pytania jednokrotnego wyboru.');
    const labels=new Set(),ids=new Set();
    const choices=t.choices.map(o=>{
      if(!o||!idOk(o.id)||ids.has(o.id)||!title(o.label,70))reject('Uzupełnij każdą odpowiedź. Użyj do 70 znaków.');
      const l=o.label.trim().toLocaleLowerCase('pl');
      if(labels.has(l))reject('Odpowiedzi w tym pytaniu muszą się różnić.');
      labels.add(l);ids.add(o.id);return {id:o.id,label:o.label.trim()}
    });
    const q={id:t.id,label:t.label.trim(),required:t.required,parent:t.parent,when:t.when,kind:t.kind,choices};
    known.set(t.id,q);return q;
  });
  // Maximum metadata for one reachable branch. Independent roots may all be shown.
  const bytes=new TextEncoder(),sizes=new Map();
  for(let i=validated.length-1;i>=0;i--){
    const q=validated[i];
    let child=0;
    for(const o of q.choices){
      child=Math.max(child,(sizes.get(q.id+'|'+o.id)||0)+bytes.encode(JSON.stringify(o.label)).length);
    }
    const group=q.parent+'|'+q.when;
    sizes.set(group,(sizes.get(group)||0)+child+bytes.encode(JSON.stringify([q.id,q.label])).length+80);
  }
  if((sizes.get('null|null')||0)>42000)reject('Skróć pytania lub rozdziel je na osobne gałęzie.');
  return validated;
}
export function evaluateTree(nodes,raw){
  const out=Object.create(null),visible=[],missing=[],bad=[];
  function walk(p,w){
    for(const q of nodes){
      if(q.parent!==p||q.when!==w)continue;
      visible.push(q);
      const x=raw[q.id];
      if(x===undefined||x===null||typeof x==='string'&&!x.trim()){if(q.required)missing.push(q.id);continue}
      const ok=typeof x==='string'&&(q.kind==='choice'?q.choices.some(o=>o.id===x):q.kind==='number'?/^\d{1,7}$/.test(x):x.length<=1000&&!x.includes('\u0000'));
      if(!ok){bad.push(q.id);continue}
      out[q.id]=x;
      if(q.kind==='choice')walk(q.id,x);
    }
  }
  walk(null,null);return {answers:out,visible,missing,bad}
}

export function readTree(fields) {
  const found=(Array.isArray(fields)?fields:[]).filter(f=>f?.key===TREE_KEY);
  if(!found.length)return [];
  const [m]=found;
  if(found.length!==1||m.version!==1||m.type!=='question_tree')throw Error('Nieprawidłowa wersja pytań.');
  return validateTree(m.questions);
}

export function treeFields(nodes){
  const questions=validateTree(nodes);
  return questions.length?[{key:TREE_KEY,type:'question_tree',version:1,questions}]:[];
}

// Never trust visibility, labels or option captions supplied by a caller.
export function answerTree(fields,input){
  const nodes=readTree(fields);
  if(!nodes.length)return {};
  const raw=input?.[TREE_KEY]??{};
  if(typeof raw!=='object'||Array.isArray(raw))throw Error('Nieprawidłowe odpowiedzi na pytania.');
  const {visible,answers,missing,bad}=evaluateTree(nodes,raw);
  if(missing.length)throw Error('Uzupełnij wymagane odpowiedzi na pytania.');
  if(bad.length)throw Error('Nieprawidłowa odpowiedź. Sprawdź wybrane opcje i wpisane liczby.');
  return {[TREE_KEY]:visible.filter(q=>Object.hasOwn(answers,q.id)).map(q=>{
    const v=answers[q.id];
    return {id:q.id,label:q.label,value:q.choices.find(o=>o.id===v)?.label??v.trim()};
  })};
}

export function reviewedAnswers(draft,original){
  const result={...draft};
  delete result[TREE_KEY];
  if(Array.isArray(original?.[TREE_KEY]))result[TREE_KEY]=original[TREE_KEY];
  return result;
}

// JSONB adds per-item overhead. Leave room for database review and corrections.
export function checkAnswerSize(raw,verified){
  const bytes=new TextEncoder();
  if(bytes.encode(JSON.stringify(raw)).length>61000||bytes.encode(JSON.stringify(verified)).length>76000){
    throw Error('Odpowiedzi są za długie. Skróć dłuższe wpisy i spróbuj ponownie.');
  }
}
