"use strict";
const {ingredients:I,courses:C}=window.BISTRO;
const endpoint="https://jetogsbyptglaihktdel.supabase.co/rest/v1/bistro_noel_2026";
const apiKey="sb_publishable_YQndqxq2W7Bq2C-0crv0rQ_V4Upvbja";
const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const qty=(n,u)=>new Intl.NumberFormat("fr-CA",{maximumFractionDigits:2}).format(n)+" "+(u==="unité"?(n===1?"unité":"unités"):u==="pièce"?(n===1?"pièce":"pièces"):u==="bouquet"?(n===1?"bouquet":"bouquets"):u==="paquet"?(n===1?"paquet":"paquets"):u==="feuille"?(n===1?"feuille":"feuilles"):u);
const all=Object.keys(I).map(id=>({id,uses:C.filter(c=>id in c.ingredients),total:C.reduce((n,c)=>n+(c.ingredients[id]||0),0)}));
const common=all.filter(a=>a.uses.length>1);
let rows={}, page="teams", course=Number(localStorage.getItem("bistro-course"))||1, shopping=localStorage.getItem("bistro-shopping")||"all", onlyMissing=false, phase="all", ready=false,busy=false,lastDraw="",pollBusy=null, selectedTeams=new Set();
if(!C.some(c=>c.id===course))course=1;
if(!["all",...C.map(c=>String(c.id))].includes(shopping))shopping="all";
const row=id=>rows[id]?.value;
const purchased=id=>Object.entries(rows).filter(([k,v])=>k.startsWith("purchase-")&&v.value?.ingredient===id&&Number.isFinite(v.value.amount)&&v.value.amount>0);
const bought=id=>purchased(id).reduce((n,[k,v])=>n+v.value.amount,0);
const round=n=>Math.max(0,Math.round(n*100)/100);
// Explicit allocations belong to the chosen dish. Unassigned family stock is distributed in service order.
function coverage(a){
 const left=Object.fromEntries(a.uses.map(c=>[c.id,c.ingredients[a.id]]));let pool=0;
 for(const [,r] of purchased(a.id)){
  let unused=r.value.amount;
  const alloc=r.value.allocations;
  if(alloc&&typeof alloc==="object")for(const c of a.uses){
   const n=Number(alloc[c.id]);if(!Number.isFinite(n)||n<=0)continue;
   const assigned=Math.min(n,unused),take=Math.min(assigned,left[c.id]);
   left[c.id]=round(left[c.id]-take);unused=round(unused-take);
  }
  if(!alloc||typeof alloc!=="object")pool+=unused;
 }
 for(const c of a.uses){const n=Math.min(pool,left[c.id]);left[c.id]=round(left[c.id]-n);pool=round(pool-n);}
 return left;
}
const remaining=(a,c=null)=>{const left=coverage(a);return c?left[c.id]||0:round(Object.values(left).reduce((x,y)=>x+y,0));};
const complete=(a,c=null)=>a.uses.length>1?remaining(a,c)===0:row("item-"+a.id)===true;
function teamLabel(c){return row("team-"+c.id)?.names||c.tag;}
function selectedNeed(a,ids){
 return round(a.uses.filter(c=>ids.has(c.id)).reduce((n,c)=>n+remaining(a,c),0));
}
function makeAllocation(a,amount,own,ids){
 const left=coverage(a),alloc={};let rest=amount;
 const priority=a.uses.filter(c=>ids.has(c.id)).sort((x,y)=>Number(y.id===own?.id)-Number(x.id===own?.id));
 const order=[...priority,...a.uses.filter(c=>!ids.has(c.id))];
 for(const c of order){const n=Math.min(rest,left[c.id]||0);if(n>0)alloc[c.id]=round(n);rest=round(rest-n);}
 return alloc;
}
const current=()=>C.find(c=>c.id===course);
function toast(t){$("#notice").textContent=t;$("#notice").hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$("#notice").hidden=true,6000);}
function status(s,ok){$("#status").textContent=s;$("#status").classList.toggle("online",ok);}
async function request(query="",options={}){
 const headers={apikey:apiKey,Accept:"application/json",...(options.headers||{})};
 if(options.body)headers["Content-Type"]="application/json";
 const res=await fetch(endpoint+query,{...options,headers,cache:"no-store"});
 if(!res.ok){const e=new Error("Erreur "+res.status);e.status=res.status;throw e;}
 return res.status===204?null:await res.json().catch(()=>null);
}
async function sync(force=false){
 if(pollBusy){const ok=await pollBusy;if(!force)return ok;}
 const run=(async()=>{
 try{
  const data=await request("?select=id,value,updated_at&order=id.asc&limit=1000");
  if(!Array.isArray(data)||!data.some(r=>r.id==="config"))throw new Error("Liste indisponible");
  rows=Object.fromEntries(data.map(r=>[r.id,r]));ready=true;
  status("Synchronisé",true);$("#login").hidden=true;$("#application").hidden=false;
  const snapshot=JSON.stringify(data);
  if(force||(!busy&&!$("#purchase-dialog").open&&!$("#team-dialog").open&&snapshot!==lastDraw)){render();lastDraw=snapshot;}
  return true;
 }catch(e){status("Connexion interrompue",false);if(force)toast("Impossible de joindre la liste partagée. Vérifie ta connexion puis réessaie.");return false;}
 })();
 pollBusy=run;
 try{return await run;}finally{if(pollBusy===run)pollBusy=null;}
}
async function write(method,id,value,upsert=false){
 while(busy)await new Promise(resolve=>setTimeout(resolve,80));busy=true;
 try{
  const opts={method,headers:{Prefer:upsert?"resolution=merge-duplicates,return=minimal":"return=minimal"}};
  if(method!=="DELETE")opts.body=JSON.stringify({id,value});
  await request(method==="DELETE"?"?id=eq."+encodeURIComponent(id):upsert?"?on_conflict=id":"",opts);
  return true;
 }catch(e){toast(e.status===409?"Ce service vient d’être réservé. Actualise et choisis un autre service.":"Modification non enregistrée. Vérifie la connexion et réessaie.");return false;}
 finally{try{await sync(true);}finally{busy=false;}}
}
function meter(done,total){return '<div class="meter" aria-label="'+done+' sur '+total+'"><span style="width:'+Math.round(100*done/(total||1))+'%"></span></div>';}
function button(text,action,id="",cls=""){return '<button type="button" class="'+cls+'" data-action="'+action+'" data-id="'+esc(id)+'">'+esc(text)+'</button>';}
function tabs(items,val,action){return '<div class="tabs">'+items.map(([id,label])=>'<button type="button" data-action="'+action+'" data-id="'+esc(id)+'" class="'+(String(id)===String(val)?"active":"")+'">'+esc(label)+'</button>').join("")+'</div>';}
function courseTabs(){return '<div class="meal-grid">'+C.map(c=>button(c.tag,"course",c.id,c.id===course?"active":"secondary")).join("")+'</div>';}
function overview(){
 const claims=C.filter(c=>row("team-"+c.id)).length, checks=all.filter(a=>complete(a)).length, tasks=C.reduce((n,c)=>n+c.steps.filter((s,j)=>row("task-"+c.id+"-"+j)===true).length,0), total=C.reduce((n,c)=>n+c.steps.length,0);
 return '<section class="overview"><div><small>ÉQUIPES</small><strong>'+claims+'/4</strong>'+meter(claims,4)+'</div><div><small>ÉPICERIE</small><strong>'+checks+'/'+all.length+'</strong>'+meter(checks,all.length)+'</div><div><small>PRÉPARATIONS</small><strong>'+tasks+'/'+total+'</strong>'+meter(tasks,total)+'</div></section>';
}
function teams(){
 return '<h2>Qui prépare quoi?</h2><p class="muted">Choisis ton plat et inscris vos prénoms.</p><div class="quick-start">'+button("Voir toute l’épicerie","shop-course","all","primary full")+'<small>Avant de magasiner, indique ce que tu as déjà chez toi.</small></div>'+C.map(c=>{
 const t=row("team-"+c.id), items=all.filter(a=>a.uses.some(x=>x.id===c.id)), n=items.filter(a=>complete(a,c)).length, steps=c.steps.filter((x,j)=>row("task-"+c.id+"-"+j)===true).length;
 return '<article class="course"><div class="eyebrow">ÉQUIPE '+c.id+' · '+esc(c.tag)+' · '+esc(c.time)+'</div><h3>'+esc(c.name)+'</h3><p>'+esc(c.description)+'</p><div class="team-line"><span class="pill '+(t?"taken":"")+'">'+(t?"Responsables : "+esc(t.names):"Équipe libre")+'</span></div>'+(t?'<div class="muted small-progress">Épicerie : '+n+'/'+items.length+' · Préparation : '+steps+'/'+c.steps.length+'</div>':'')+'<div class="actions team-actions">'+(t?'':button("Choisir ce plat","claim",c.id,"primary full"))+button("Épicerie","shop-course",c.id,"secondary")+button("Recette et étapes","view",c.id,"secondary")+(t?button("Libérer le plat","release",c.id,"subtle"):'')+'</div></article>';
 }).join("");
}
function groceryItem(a,c){
 const id=a.id,[name,cat,u]=I[id],shared=a.uses.length>1,done=complete(a,c),need=c?c.ingredients[id]:a.total;
 if(!shared)return '<label class="item '+(done?"done":"")+'"><input type="checkbox" aria-label="'+esc(name)+' : disponible" data-check="item" data-id="'+id+'" '+(done?"checked":"")+'><span><b>'+esc(name)+'</b><small>'+qty(need,u)+(c?"":" · "+esc(a.uses[0].tag))+'</small></span><span class="item-state">'+(done?"✓ Réglé":"")+'</span></label>';
 const rem=remaining(a,c),family=remaining(a),extra=round(family-rem);
 return '<button type="button" class="shared-check item '+(done?"done":"")+'" data-action="purchase" data-id="'+id+'" aria-label="'+esc(name)+(done?" : réglé, voir les quantités":" : indiquer la quantité")+'"><span class="check-square '+(done?"checked":"")+'">'+(done?"✓":"")+'</span><span class="check-text"><b>'+esc(name)+'</b><small>'+(done?qty(need,u)+' · Réglé':qty(rem,u)+' à fournir · Commun')+'</small>'+'</span><span class="item-state">'+(done?"✓ Réglé":"›")+'</span></button>';
}
function groceries(){
 const c=shopping==="all"||shopping==="shared"?null:C.find(c=>String(c.id)===shopping);
 const list=shopping==="shared"?common:c?all.filter(a=>a.uses.some(x=>x.id===c.id)):all, left=list.filter(a=>!complete(a,c)), visible=onlyMissing?left:list;
 const cats=[...new Set(visible.map(a=>I[a.id][1]))];
 return '<h2>Épicerie</h2><p class="muted">Coche ce que tu as. Tout se met à jour pour les autres.</p><div class="meal-grid shopping-grid">'+button("Liste totale","shopping","all",shopping==="all"?"active total":"secondary total")+C.map(x=>button(x.tag,"shopping",x.id,shopping===String(x.id)?"active":"secondary")).join("")+'</div>'+(c?'<div class="selected-meal"><b>'+esc(c.name)+'</b><small>'+esc(teamLabel(c))+'</small></div>':'')+'<div class="summary-line"><b>'+left.length+' ingrédient'+(left.length!==1?"s":"")+' à fournir</b><small>'+list.filter(a=>complete(a,c)).length+' sur '+list.length+' réglés</small>'+meter(list.filter(a=>complete(a,c)).length,list.length)+'</div>'+tabs([["all","Toute la liste"],["missing","Ce qui manque"]],onlyMissing?"missing":"all","missing")+(visible.length?cats.map(cat=>'<section class="category"><h3>'+esc(cat)+'</h3>'+visible.filter(a=>I[a.id][1]===cat).map(a=>groceryItem(a,c)).join("")+'</section>').join(""):'<article class="course"><h3>Tout est prêt!</h3><p>Il ne reste rien à acheter pour cette liste.</p></article>');
}
const phaseName={"24":"24 décembre · À l’avance","25":"25 décembre · Mise en place","service":"25 décembre · Service"};
function preparation(recipe=false){
 const c=current(),list=c.steps.map((s,j)=>({s,j})).filter(x=>phase==="all"||x.s[0]===phase);
 const progress=c.steps.filter((s,j)=>row("task-"+c.id+"-"+j)===true).length;
 const intro=recipe?'<h2>Recettes pour 9</h2><p class="muted">Quantités et instructions, dans l’ordre de production.</p>':'<h2>Mise en place</h2><p class="muted">Horaire proposé pour un premier service à 18 h. Le 24 : préparations à l’avance. Le 25 : poste prêt avant de servir.</p>';
 const ingredientsHtml=recipe?'<details class="course"><summary>Ingrédients de la recette</summary>'+Object.entries(c.ingredients).map(([id,n])=>'<div class="ingredient-line"><span>'+esc(I[id][0])+'</span><b>'+qty(n,I[id][2])+'</b></div>').join("")+'</details>':"";
 return intro+courseTabs()+'<article class="course compact"><div class="eyebrow">'+esc(c.tag)+' · '+esc(c.time)+'</div><h3>'+esc(c.name)+'</h3><p>'+esc(c.description)+'</p><small>'+progress+' / '+c.steps.length+' étapes terminées</small>'+meter(progress,c.steps.length)+'</article>'+ingredientsHtml+tabs([["all","Tout"],["24","24 · La veille"],["25","25 · Avant repas"],["service","À table"]],phase,"phase")+Object.keys(phaseName).filter(p=>phase==="all"||phase===p).map(p=>'<section class="category"><h3>'+esc(phaseName[p])+'</h3>'+list.filter(x=>x.s[0]===p).map(({s,j})=>{
 const done=row("task-"+c.id+"-"+j)===true;
 return '<div class="step '+(done?"done":"")+'"><label><input type="checkbox" data-check="task" data-id="'+c.id+'-'+j+'" '+(done?"checked":"")+'><span><small>'+esc(s[1])+'</small><b>'+esc(s[2])+'</b></span></label><p>'+esc(s[3])+'</p></div>';
 }).join("")+'</section>').join("");
}
function render(){
 if(!ready)return;
 $("#overview").innerHTML=page==="teams"?overview():"";$("#main").innerHTML=page==="teams"?teams():page==="shopping"?groceries():preparation(page==="recipes");
 document.querySelectorAll("nav button").forEach(b=>b.classList.toggle("selected",b.dataset.page===page));
}
function navigate(p){page=p;render();window.scrollTo({top:0,behavior:"instant"});}
function setShopping(id){shopping=String(id);localStorage.setItem("bistro-shopping",shopping);render();}
function setCourse(id){course=Number(id);localStorage.setItem("bistro-course",String(course));render();}
function updateAmount(){
 const f=$("#purchase-form"),a=common.find(x=>x.id===f.dataset.id),own=C.find(c=>String(c.id)===f.dataset.own);if(!a)return;
 const n=Number($("#purchase-amount").value),unit=I[a.id][2],valid=Number.isFinite(n)&&n>0&&n<=100000;
 const alloc=valid?makeAllocation(a,n,own,selectedTeams):{};
 const covered=a.uses.filter(c=>remaining(a,c)>0&&(alloc[c.id]||0)>=remaining(a,c));
 const partial=a.uses.filter(c=>(alloc[c.id]||0)>0&&(alloc[c.id]||0)<remaining(a,c));
 const extra=Math.max(0,n-remaining(a));
 $("#purchase-impact").textContent=!valid?"Indique la quantité que tu as.":remaining(a)===0?"Tout est déjà réglé.":(covered.length?"Réglé : "+covered.map(c=>teamLabel(c)).join(", ")+". ":"")+(partial.length?"Reste réduit pour "+partial.map(c=>teamLabel(c)).join(", ")+". ":"")+(extra>0?qty(extra,unit)+" en surplus.":"");
 $("#purchase-submit").textContent=valid?"Confirmer "+qty(n,unit):"Confirmer";
 $("#purchase-submit").disabled=!valid||remaining(a)===0;
}
function updateSelection(resetAmount=true){
 const f=$("#purchase-form"),a=common.find(x=>x.id===f.dataset.id),own=C.find(c=>String(c.id)===f.dataset.own);if(!a)return;
 const options=a.uses.filter(c=>remaining(a,c)>0),max=selectedNeed(a,selectedTeams),unit=I[a.id][2],whole=remaining(a);
 $("#purchase-team-choices").innerHTML=options.map(c=>'<label class="allocation-choice"><input type="checkbox" data-allocate="'+c.id+'" '+(selectedTeams.has(c.id)?"checked":"")+'><span><b>'+esc(teamLabel(c))+(own?.id===c.id?" (ton plat)":"")+'</b><small>'+esc(c.tag)+'</small></span><strong>'+qty(remaining(a,c),unit)+'</strong></label>').join("");
 $("#purchase-all").checked=options.length>0&&options.every(c=>selectedTeams.has(c.id));
 $("#purchase-all").indeterminate=selectedTeams.size>0&&!$("#purchase-all").checked;
 $("#purchase-total").textContent=qty(whole,unit);
 $("#purchase-team-details").hidden=options.length<2;
 $("#purchase-own").hidden=!own||remaining(a,own)===0||options.length<2;
 $("#purchase-own").textContent="Mon plat · "+qty(own?remaining(a,own):0,unit);
 $("#purchase-everyone").hidden=options.length<2;
 $("#purchase-everyone").textContent="Tout le monde · "+qty(whole,unit);
 $("#purchase-amount").max="100000";
 if(resetAmount)$("#purchase-amount").value=max||"";
 $("#purchase-amount").disabled=whole===0;
 updateAmount();
}
function purchaseDialog(id){
 const a=common.find(x=>x.id===id);if(!a)return;
 const [name,cat,u]=I[id],own=a.uses.find(c=>String(c.id)===shopping),mine=own?remaining(a,own):0,whole=remaining(a),options=a.uses.filter(c=>remaining(a,c)>0),others=options.filter(c=>c.id!==own?.id);
 const f=$("#purchase-form");f.dataset.id=id;f.dataset.own=own?String(own.id):"";
 $("#purchase-title").textContent=name;
 $("#purchase-detail").textContent=whole===0?"Tout le monde en a assez!":own&&mine>0?(qty(mine,u)+" pour ton plat."+(others.length?" "+(others.length===1?"Un autre plat en a besoin.":others.length+" autres plats en ont besoin."):"")):own?"Ton plat est réglé. Il en manque pour les autres.":"Il manque "+qty(whole,u)+" au total.";
 selectedTeams=new Set(own&&mine>0?[own.id]:options.map(c=>c.id));
 $("#purchase-unit").textContent=u;
 $("#purchase-name").value=localStorage.getItem("bistro-buyer")||(own?row("team-"+own.id)?.names||"":"");
 $("#purchase-selection").hidden=whole===0;
 $("#purchase-submit").hidden=whole===0;
 $("#purchase-team-details").open=false;
 updateSelection();
 $("#purchase-history").innerHTML=purchased(id).map(([k,v])=>'<div class="ingredient-line"><span>'+esc(v.value.by||"Famille")+' · '+qty(v.value.amount,u)+'</span>'+button("Annuler","undo-purchase",k,"subtle")+'</div>').join("")||'<p class="muted">Aucune quantité enregistrée.</p>';
 $("#purchase-history-wrap").hidden=purchased(id).length===0;
 $("#purchase-history-wrap").open=whole===0;
 $("#purchase-dialog").showModal();
}
document.addEventListener("click",async e=>{
 const b=e.target.closest("button");if(!b)return;
 if(b.dataset.page){navigate(b.dataset.page);return;}
 const action=b.dataset.action,id=b.dataset.id;if(!action)return;
 if(action==="course"){setCourse(id);return;}
 if(action==="shopping"){setShopping(id);return;}
 if(action==="missing"){onlyMissing=id==="missing";render();return;}
 if(action==="shop-course"){setShopping(id);onlyMissing=false;navigate("shopping");return;}
 if(action==="phase"){phase=id;render();return;}
 if(action==="view"){setCourse(id);phase="all";navigate("recipes");return;}
 if(action==="claim"){$("#team-form").dataset.id=id;$("#team-title").textContent=C.find(c=>c.id===Number(id)).name;$("#team-names").value="";$("#team-dialog").showModal();return;}
 if(action==="release"){if(confirm("Libérer cette équipe pour les autres ?"))await write("DELETE","team-"+id);return;}
 if(action==="purchase"){purchaseDialog(id);return;}
 if(action==="quantity-preset"){const f=$("#purchase-form"),a=common.find(x=>x.id===f.dataset.id),own=C.find(c=>String(c.id)===f.dataset.own);if(!a)return;selectedTeams=new Set(id==="own"&&own?[own.id]:a.uses.filter(c=>remaining(a,c)>0).map(c=>c.id));updateSelection();return;}
 
 if(action==="undo-purchase"){if(confirm("Annuler cette quantité ? Les listes seront recalculées.")){const item=$("#purchase-form").dataset.id;$("#purchase-dialog").close();if(await write("DELETE",id))purchaseDialog(item);}return;}
 if(action==="close"){b.closest("dialog").close();render();return;}
 if(action==="refresh"){await sync(true);return;}
});
document.addEventListener("change",async e=>{
 const el=e.target;if(el.id==="purchase-all"||el.dataset.allocate){const a=common.find(x=>x.id===$("#purchase-form").dataset.id);if(!a)return;if(el.id==="purchase-all"){selectedTeams=new Set(el.checked?a.uses.filter(c=>remaining(a,c)>0).map(c=>c.id):[]);}else{const id=Number(el.dataset.allocate);if(el.checked)selectedTeams.add(id);else selectedTeams.delete(id);}updateSelection();return;}if(el.id==="shopping-filter"){shopping=el.value;render();return;}if(el.id==="course-filter"){setCourse(el.value);return;}if(!el.matches("input[data-check]"))return;
 const value=el.checked,id=el.dataset.check+"-"+el.dataset.id;el.disabled=true;
 await write("POST",id,value,true);render();
});
$("#team-form").addEventListener("submit",async e=>{
 e.preventDefault();const id=e.currentTarget.dataset.id,names=$("#team-names").value.trim();if(!names)return;
 $("#team-dialog").close();if(await write("POST","team-"+id,{names})){setCourse(id);setShopping(id);onlyMissing=false;navigate("shopping");toast("Équipe inscrite ! Voici votre épicerie.");}
});
$("#purchase-amount").addEventListener("input",updateAmount);
$("#purchase-form").addEventListener("submit",async e=>{
 e.preventDefault();const f=e.currentTarget,id=f.dataset.id,amount=Number($("#purchase-amount").value),by=$("#purchase-name").value.trim(),own=C.find(c=>String(c.id)===f.dataset.own),a=common.find(x=>x.id===id),ids=new Set(selectedTeams),submit=$("#purchase-submit");
 if(!a||!Number.isFinite(amount)||amount<=0||amount>100000){toast("Indique une quantité valide.");return;}
 if(submit.disabled)return;submit.disabled=true;
 try{
 if(!await sync(true)){toast("Vérifie ta connexion avant de confirmer.");return;}
 if(remaining(a)===0){$("#purchase-dialog").close();toast("Cet ingrédient est déjà réglé.");return;}
 const allocations=makeAllocation(a,amount,own,ids);
 if(await write("POST","purchase-"+crypto.randomUUID(),{ingredient:id,amount,by,allocations})){
 $("#purchase-dialog").close();toast("Quantité cochée. Toutes les listes sont à jour.");
 }
 }finally{updateAmount();}
});
localStorage.removeItem("bistro-invite");
if(location.hash.startsWith("#invite="))history.replaceState(null,"",location.pathname+location.search);
sync(true);
setInterval(()=>{if(!document.hidden&&!busy)sync();},5000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&!busy)sync(true);});
