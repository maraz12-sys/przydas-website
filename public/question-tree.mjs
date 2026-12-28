// One-way references keep every branch rooted and prevent cycles.
// This module is shared by the editor, public renderer and both Edge services.
export const TREE_KEY = 'przydas_tree_v1';

// A condition and a multi-select answer each refer to distinct IDs in one question.
function validTreeIds(ids,choices){
  if(!Array.isArray(ids)||!ids.length||ids.length>choices.length)return false;
  const unique=new Set(ids);
  return unique.size===ids.length&&choices.filter(o=>unique.has(o.id)).length===ids.length;
}

function treeLabels(choices){
  return choices.map(({label})=>/[,"]/.test(label)?'"'+label.replaceAll('"','""')+'"':label).join(', ');
}

export function validateTree(data){
  const reject=msg=>{throw new Error('Nieprawidłowe drzewo pytań. '+msg)},idOk=x=>typeof x==='string'&&/^[qo][A-Za-z0-9_-]{1,42}$/.test(x);
  const title=(x,n)=>typeof x==='string'&&x.trim().length>0&&x.length<=n&&!/[\x00-\x1F]/.test(x);
  if(!Array.isArray(data)||data.length>200)reject('Możesz dodać do 200 pytań.');
  const known=new Map();
  for(const t of data){
    if(!t||!idOk(t.id)||known.has(t.id)||!title(t.label,150)||!['text','number','choice','multi'].includes(t.kind)||typeof t.required!=='boolean'||!Array.isArray(t.choices))reject('Sprawdź treść, typ i identyfikator pytania.');
    const parent=known.get(t.parent);
    const when=Array.isArray(t.when)?t.when:[t.when];
    if(t.parent===null?t.when!==null:!parent||!validTreeIds(when,parent.choices))reject('Wybierz co najmniej jedną odpowiedź z wcześniejszego pytania. Nie powtarzaj opcji ani nie twórz pętli.');
    const selectable=t.kind==='choice'||t.kind==='multi';
    if(selectable?(t.choices.length<2||t.choices.length>30):t.choices.length)reject('Dodaj od 2 do 30 odpowiedzi do pytania z wyborem.');
    const labels=new Set(),ids=new Set(),choices=[];
    for(const o of t.choices){
      if(!o||!idOk(o.id)||ids.has(o.id)||!title(o.label,70))reject('Uzupełnij każdą odpowiedź. Użyj do 70 znaków.');
      const l=o.label.trim().toLocaleLowerCase('pl');
      if(labels.has(l))reject('Odpowiedzi w tym pytaniu muszą się różnić.');
      labels.add(l);ids.add(o.id);choices.push({id:o.id,label:o.label.trim()});
    }
    if(t.kind==='multi'&&treeLabels(choices).length>1000)reject('Skróć opcje w pytaniu wielokrotnego wyboru. Łączna długość odpowiedzi z separatorami i cudzysłowami nie może przekraczać 1000 znaków.');
    const q={id:t.id,label:t.label.trim(),required:t.required,parent:t.parent,when:Array.isArray(t.when)?[...t.when]:t.when,kind:t.kind,choices};
    known.set(t.id,q);
  }
  const validated=[...known.values()];
  // A single selection activates one branch. Selecting every checkbox activates
  // every child, with an OR-linked child counted once. All roots can be visible.
  const encoder=new TextEncoder(),size=v=>encoder.encode(JSON.stringify(v)).length;
  const sizes=new Map();
  for(let i=validated.length-1;i>=0;i--){
    const q=validated[i];
    let cost=size([q.id,q.label])+80;
    if(q.kind==='multi'){
      cost+=(sizes.get(q.id)||0)+Math.max(size(treeLabels(q.choices)),size(q.choices.map(o=>o.id)));
    }else if(q.kind==='choice'){
      cost+=Math.max(...q.choices.map(o=>(sizes.get(q.id+'|'+o.id)||0)+size(o.label)));
    }
    const keys=known.get(q.parent)?.kind==='choice'
      ? (Array.isArray(q.when)?q.when:[q.when]).map(id=>q.parent+'|'+id)
      : [q.parent];
    for(const key of keys)sizes.set(key,(sizes.get(key)||0)+cost);
  }
  if((sizes.get(null)||0)>42000)reject('Skróć pytania lub rozdziel je na osobne gałęzie.');
  return validated;
}

// Group by parent, not by option. A child may match several checked options.
export function orderedTree(nodes){
  const children=new Map(),ordered=[];
  for(const q of nodes){
    if(!children.has(q.parent))children.set(q.parent,[]);
    children.get(q.parent).push(q);
  }
  function visit(parent){
    for(const q of children.get(parent)||[]){
      ordered.push(q);
      visit(q.id);
    }
  }
  visit(null);
  return ordered;
}

export function evaluateTree(nodes,raw){
  const out=Object.create(null),visible=[],missing=[],bad=[];
  for(const q of orderedTree(nodes)){
    if(q.parent!==null){
      const selected=out[q.parent],when=Array.isArray(q.when)?q.when:[q.when];
      if(!when.some(id=>Array.isArray(selected)?selected.includes(id):selected===id))continue;
    }
    visible.push(q);
    const x=raw?.[q.id];
    const empty=q.kind==='multi'?Array.isArray(x)&&!x.length:x===null||typeof x==='string'&&!x.trim();
    if(x===undefined||empty){if(q.required)missing.push(q.id);continue}
    if(q.kind==='multi'){
      if(!validTreeIds(x,q.choices)){bad.push(q.id);continue}
      out[q.id]=q.choices.filter(o=>x.includes(o.id)).map(o=>o.id);
      continue;
    }
    const ok=typeof x==='string'&&(q.kind==='choice'?q.choices.some(o=>o.id===x):q.kind==='number'?/^\d{1,7}$/.test(x):x.length<=1000&&!x.includes('\u0000'));
    if(!ok){bad.push(q.id);continue}
    out[q.id]=x;
  }
  return {answers:out,visible,missing,bad}
}

// Called with validated answers. Only the stored question supplies option labels.
export function formatTreeValue(q,value){
  if(q.kind==='multi')return treeLabels(q.choices.filter(o=>value.includes(o.id)));
  if(q.kind==='choice')return q.choices.find(o=>o.id===value).label;
  return value.trim();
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
    return {id:q.id,label:q.label,value:formatTreeValue(q,v)};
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
