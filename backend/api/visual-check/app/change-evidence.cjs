function compare(before, after) {
  if(!before||!after)return [];
  const changes=[];
  const old=new Map(before.headings.map(item=>[item.key,item])),next=new Map(after.headings.map(item=>[item.key,item]));
  for(const key of new Set([...old.keys(),...next.keys()])){
    const a=old.get(key),b=next.get(key);
    if((a?.text||'')!==(b?.text||''))changes.push({kind:'heading',key,tag:(b||a).tag,before:a?.text||'',after:b?.text||''});
  }
  if(before.title!==after.title)changes.push({kind:'title',key:'title',before:before.title,after:after.title});
  return changes;
}
async function collect(page, html, rules) {
  return page.evaluate(({html,rules})=>{
    const old=new DOMParser().parseFromString(html,'text/html');
    const extract=(doc,baseline)=>{
      const text=value=>String(value||'').replace(/\s+/g,' ').trim();
      const key=element=>{const parts=[];while(element&&element.tagName!=='HTML'){let index=1;for(let sibling=element.previousElementSibling;sibling;sibling=sibling.previousElementSibling)if(sibling.tagName===element.tagName)index++;parts.unshift(element.tagName.toLowerCase()+':nth-of-type('+index+')');element=element.parentElement}return parts.join(' > ')};
      const headings=[...doc.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(element=>{
        const visible=baseline?element.hasAttribute('data-vc-box'):(()=>{const rect=element.getBoundingClientRect();return rect.width>0&&rect.height>0&&getComputedStyle(element).visibility!=='hidden'})();
        return visible&&!rules.some(rule=>{try{return !!element.closest(rule.selector)}catch{return false}});
      }).map(element=>({key:key(element),tag:element.tagName,text:text(element.textContent)}));
      return {title:text(doc.title),headings};
    };
    return {before:extract(old,true),after:extract(document,false)};
  },{html,rules});
}
module.exports={compare,collect};
