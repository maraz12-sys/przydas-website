import {TREE_KEY,readTree,evaluateTree} from './question-tree.mjs';

export function mountQuestionTree(form,fields) {
  const root=form.querySelector('[data-question-tree]');
  if(!root)return;
  const nodes=readTree(fields);
  const el=(tag,cls,label)=>{
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(label!=null)node.textContent=label;
    return node;
  };
  const views=new Map();
  // Build once in branch order so that a newly revealed question immediately
  // follows its parent. Changing a choice preserves focus and unrelated answers.
  function append(parent,when){
    for(const q of nodes){
      if(q.parent!==parent||q.when!==when)continue;
      const group=el('fieldset','branch-field'),legend=el('legend','',q.label+(q.required?' *':''));
      legend.id='legend-'+q.id;
      group.append(legend);
      const inputs=[];
      const name='tree_'+q.id;
      let clear;
      if(q.kind==='choice'){
        const row=el('div','branch-options');
        for(const o of q.choices){
          const label=el('label'),input=el('input');
          input.type='radio';input.name=name;input.value=o.id;input.required=q.required;
          label.append(input,el('span','',o.label));inputs.push(input);row.append(label);
        }
        if(!q.required){
          clear=el('button','','Wyczyść wybór');clear.type='button';
          clear.addEventListener('click',()=>{
            for(const input of inputs)input.checked=false;
            inputs[0].dispatchEvent(new Event('input',{bubbles:true}));inputs[0].focus();
          });
          row.append(clear);
        }
        group.append(row);
      }else{
        const number=q.kind==='number';
        const input=el(number?'input':'textarea');
        if(number){
          input.type='text';input.inputMode='numeric';input.pattern='[0-9]{1,7}';input.maxLength=7;
          input.placeholder='Wpisz liczbę od 0 do 9 999 999';
        }else{input.rows=2;input.maxLength=1000;}
        input.name=name;input.setAttribute('aria-labelledby',legend.id);input.required=q.required;
        const wrap=el('div','field');wrap.append(input);inputs.push(input);group.append(wrap);
      }
      views.set(q.id,{group,inputs,clear});
      root.append(group);
      for(const option of q.choices)append(q.id,option.id);
    }
  }
  append(null,null);
  function refresh(){
    const raw=Object.create(null);
    for(const [id,{inputs}] of views){
      const input=inputs.find(i=>i.type!=='radio'||i.checked);
      if(input?.value)raw[id]=input.value;
    }
    const state=evaluateTree(nodes,raw);
    const visible=new Set(state.visible.map(q=>q.id));
    for(const [id,{group,inputs,clear}] of views){
      const hidden=!visible.has(id);
      group.hidden=group.disabled=hidden;
      if(clear)clear.hidden=!raw[id];
      if(hidden){
        delete raw[id];
        for(const input of inputs){
          if(input.type==='radio')input.checked=false;
          else input.value='';
          input.setCustomValidity('');
        }
      }else if(inputs[0].type!=='radio'){
        inputs[0].setCustomValidity(state.bad.includes(id)?'Sprawdź wpisaną wartość.':state.missing.includes(id)?'Wpisz odpowiedź.':'');
      }
    }
    return raw;
  }
  root.addEventListener('input',refresh);
  root.addEventListener('change',refresh);
  refresh();
  form.questionTree={
    read:()=>({[TREE_KEY]:refresh()}),
    draft(){
      const data=refresh();
      return Object.keys(data).length?{[TREE_KEY]:JSON.stringify(data)}:{};
    },
    formatDraft(value){
      if(!value)return '—';
      let data;
      try{data=JSON.parse(value)}catch{return 'Nie można odczytać odpowiedzi.'}
      if(!data||typeof data!=='object')return '—';
      return evaluateTree(nodes,data).visible.filter(q=>typeof data[q.id]==='string'&&data[q.id]).map(q=>
        q.label+' — '+(q.choices.find(o=>o.id===data[q.id])?.label??data[q.id])).join(' • ')||'—';
    },
    restore(data){
      let values;
      try{values=JSON.parse(data?.[TREE_KEY]||'{}')}catch{values={}}
      for(const [id,{inputs}] of views){
        const value=typeof values?.[id]==='string'?values[id]:'';
        for(const input of inputs){
          if(input.type==='radio')input.checked=input.value===value;
          else input.value=value;
        }
      }
      refresh();
    }
  };
}
