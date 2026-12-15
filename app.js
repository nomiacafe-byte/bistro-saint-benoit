"use strict";
const {ingredients:I,courses:C}=window.BISTRO;
const endpoint="https://jetogsbyptglaihktdel.supabase.co/rest/v1/bistro_noel_2026";
const apiKey="sb_publishable_YQndqxq2W7Bq2C-0crv0rQ_V4Upvbja";
const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const qty=(n,u)=>new Intl.NumberFormat("fr-CA",{maximumFractionDigits:2}).format(n)+" "+(u==="unité"?(n===1?"unité":"unités"):u==="pièce"?(n===1?"pièce":"pièces"):u==="bouquet"?(n===1?"bouquet":"bouquets"):u==="paquet"?(n===1?"paquet":"paquets"):u==="feuille"?(n===1?"feuille":"feuilles"):u);
const all=Object.keys(I).map(id=>({id,uses:C.filter(c=>id in c.ingredients),total:C.reduce((n,c)=>n+(c.ingredients[id]||0),0)}));
const common=all.filter(a=>a.uses.length>1);
let rows={}, page="teams", course=Number(localStorage.getItem("bistro-course"))||1, shopping=localStorage.getItem("bistro-shopping")||"all", onlyMissing=false, phase="all", ready=false,busy=false,lastDraw="",pollBusy=null;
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
  pool+=unused;
 }
 for(const c of a.uses){const n=Math.min(pool,left[c.id]);left[c.id]=round(left[c.id]-n);pool=round(pool-n);}
 return left;
}
const remaining=(a,c=null)=>{const left=coverage(a);return c?left[c.id]||0:round(Object.values(left).reduce((x,y)=>x+y,0));};
const complete=(a,c=null)=>a.uses.length>1?remaining(a,c)===0:row("item-"+a.id)===true;
function teamLabel(c){return row("team-"+c.id)?.names||c.tag;}
function makeAllocation(a,amount,own){
 const left=coverage(a),alloc={};let rest=amount;
 const order=[...a.uses].sort((x,y)=>Number(y.id===own?.id)-Number(x.id===own?.id));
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
const dishPhotos={"1":{"url":"https://estonianfood.eu/sites/default/files/styles/list_thumbnail/public/cover_images/kadriorg-9648.jpg?h=49af021c&itok=E9yVuq7k","source":"https://estonianfood.eu/en/i-love-estonian-beetroot","credit":"Eesti Toit","alt":"Carpaccio de betteraves, fromage de chèvre et noix"},"2":{"url":"https://axwwgrkdco.cloudimg.io/v7/__gmpics3__/20da05b69f2f42a881f37e8caee03913.jpeg","source":"https://guide.michelin.com/en/bourgogne-franche-comte/chassy_1527287/restaurant/jk-restaurant","credit":"JK Restaurant · Guide Michelin","alt":"Un gros pétoncle doré sur une mousseline et une huile verte"},"3":{"url":"data:image/webp;base64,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","source":"","credit":"Visuel de dressage du Bistro","alt":"Pavé de bœuf braisé, polenta crémeuse, carottes nantaises glacées, jus de braisage, gremolata et poireaux frits"},"4":{"url":"https://www.friedrichaugust.it/fileadmin/_processed_/0/6/csm__MOD4047_06d6c78f0c.jpg","source":"https://www.friedrichaugust.it/en/cuisine/high-altitude-taste","credit":"Friedrich August","alt":"Panna cotta, fruits rouges, crumble et chocolat noir"}};
function dishPhoto(c,compact=false){
 const p=dishPhotos[c.id];if(!p)return "";
 return '<figure class="dish-photo '+(compact?'dish-photo-small':'')+'"><img src="'+esc(p.url)+'" alt="'+esc(p.alt)+'" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="640" height="360"><figcaption>Inspiration de dressage · <a href="'+esc(p.source)+'" target="_blank" rel="noopener noreferrer">'+esc(p.credit)+'</a></figcaption></figure>';
}
function teams(){
 return '<h2>Qui prépare quoi?</h2><p class="muted">Choisis ton plat et inscris vos prénoms.</p><div class="quick-start">'+button("Voir toute l’épicerie","shop-course","all","primary full")+'<small>Avant de magasiner, indique ce que tu as déjà chez toi.</small></div>'+C.map(c=>{
 const t=row("team-"+c.id), items=all.filter(a=>a.uses.some(x=>x.id===c.id)), n=items.filter(a=>complete(a,c)).length, steps=c.steps.filter((x,j)=>row("task-"+c.id+"-"+j)===true).length;
 return '<article class="course"><div class="eyebrow">ÉQUIPE '+c.id+' · '+esc(c.tag)+' · '+esc(c.time)+'</div><h3>'+esc(c.name)+'</h3><p>'+esc(c.description)+'</p>'+dishPhoto(c)+'<div class="team-line"><span class="pill '+(t?"taken":"")+'">'+(t?"Responsables : "+esc(t.names):"Équipe libre")+'</span></div>'+(t?'<div class="muted small-progress">Épicerie : '+n+'/'+items.length+' · Préparation : '+steps+'/'+c.steps.length+'</div>':'')+'<div class="actions team-actions">'+(t?'':button("Choisir ce plat","claim",c.id,"primary full"))+button("Épicerie","shop-course",c.id,"secondary")+button("Recette et étapes","view",c.id,"secondary")+(t?button("Libérer le plat","release",c.id,"subtle"):'')+'</div></article>';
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
 return '<h2>Épicerie</h2><p class="muted">Coche ce que tu as. Pour un ingrédient commun, indique simplement la quantité.</p><div class="meal-grid shopping-grid">'+button("Liste totale","shopping","all",shopping==="all"?"active total":"secondary total")+C.map(x=>button(x.tag,"shopping",x.id,shopping===String(x.id)?"active":"secondary")).join("")+'</div>'+(c?'<div class="selected-meal"><b>'+esc(c.name)+'</b><small>'+esc(teamLabel(c))+'</small>'+dishPhoto(c,true)+'</div>':'')+'<div class="summary-line"><b>'+left.length+' ingrédient'+(left.length!==1?"s":"")+' à fournir</b><small>'+list.filter(a=>complete(a,c)).length+' sur '+list.length+' réglés</small>'+meter(list.filter(a=>complete(a,c)).length,list.length)+'</div>'+tabs([["all","Toute la liste"],["missing","Ce qui manque"]],onlyMissing?"missing":"all","missing")+(visible.length?cats.map(cat=>'<section class="category"><h3>'+esc(cat)+'</h3>'+visible.filter(a=>I[a.id][1]===cat).map(a=>groceryItem(a,c)).join("")+'</section>').join(""):'<article class="course"><h3>Tout est prêt!</h3><p>Il ne reste rien à acheter pour cette liste.</p></article>');
}
const phaseName={"24":"24 décembre · À l’avance","25":"25 décembre · Mise en place","service":"25 décembre · Service"};
function preparation(recipe=false){
 const c=current(),list=c.steps.map((s,j)=>({s,j})).filter(x=>phase==="all"||x.s[0]===phase);
 const progress=c.steps.filter((s,j)=>row("task-"+c.id+"-"+j)===true).length;
 const intro=recipe?'<h2>Recettes pour 9</h2><p class="muted">Quantités et instructions, dans l’ordre de production.</p>':'<h2>Mise en place</h2><p class="muted">Horaire proposé pour un premier service à 18 h. Le 24 : préparations à l’avance. Le 25 : poste prêt avant de servir.</p>';
 const ingredientsHtml=recipe?'<details class="course"><summary>Ingrédients de la recette</summary>'+Object.entries(c.ingredients).map(([id,n])=>'<div class="ingredient-line"><span>'+esc(I[id][0])+'</span><b>'+qty(n,I[id][2])+'</b></div>').join("")+'</details>':"";
 return intro+courseTabs()+'<article class="course compact"><div class="eyebrow">'+esc(c.tag)+' · '+esc(c.time)+'</div><h3>'+esc(c.name)+'</h3><p>'+esc(c.description)+'</p>'+dishPhoto(c)+'<small>'+progress+' / '+c.steps.length+' étapes terminées</small>'+meter(progress,c.steps.length)+'</article>'+ingredientsHtml+tabs([["all","Tout"],["24","24 · La veille"],["25","25 · Avant repas"],["service","À table"]],phase,"phase")+Object.keys(phaseName).filter(p=>phase==="all"||phase===p).map(p=>'<section class="category"><h3>'+esc(phaseName[p])+'</h3>'+list.filter(x=>x.s[0]===p).map(({s,j})=>{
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
 const n=Number($("#purchase-amount").value),unit=I[a.id][2],valid=Number.isFinite(n)&&n>0&&n<=100000&&round(n)===n;
 const left=remaining(a),after=round(left-n);
 $("#purchase-impact").textContent=!valid?"Indique la quantité que tu as.":after===0?"✓ Réglé pour tout le monde!":"Il restera "+qty(after,unit)+" à fournir.";
 $("#purchase-submit").textContent=valid?"Confirmer "+qty(n,unit):"Confirmer";
 $("#purchase-submit").disabled=!valid||left===0;
}
function purchaseDialog(id){
 const a=common.find(x=>x.id===id);if(!a)return;
 const [name,cat,u]=I[id],own=a.uses.find(c=>String(c.id)===shopping),mine=own?remaining(a,own):0,whole=remaining(a);
 const f=$("#purchase-form");f.dataset.id=id;f.dataset.own=own?String(own.id):"";
 $("#purchase-title").textContent=name;
 $("#purchase-detail").textContent=whole===0?"Tout le monde en a assez!":own&&mine>0?"Ton plat : "+qty(mine,u)+" · Toute la famille : "+qty(whole,u):"Il manque "+qty(whole,u)+" pour toute la famille.";
 $("#purchase-unit").textContent=u;
 $("#purchase-own").hidden=!(mine>0&&mine<whole);
 $("#purchase-own").textContent="Mon plat · "+qty(mine,u);
 $("#purchase-everyone").hidden=!(mine>0&&mine<whole);
 $("#purchase-everyone").textContent="Tous · "+qty(whole,u);
 $("#purchase-presets").hidden=!(mine>0&&mine<whole);
 $("#purchase-amount").value=mine||whole||"";
 $("#purchase-amount").disabled=whole===0;
 $("#purchase-selection").hidden=whole===0;
 $("#purchase-submit").hidden=whole===0;
 updateAmount();
 $("#purchase-history").innerHTML=purchased(id).map(([k,v])=>'<div class="ingredient-line"><span>'+qty(v.value.amount,u)+'</span>'+button("Annuler","undo-purchase",k,"subtle")+'</div>').join("");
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
 if(action==="quantity-preset"){const f=$("#purchase-form"),a=common.find(x=>x.id===f.dataset.id),own=C.find(c=>String(c.id)===f.dataset.own);if(!a)return;$("#purchase-amount").value=id==="own"&&own?remaining(a,own):remaining(a);updateAmount();return;}
 
 if(action==="undo-purchase"){if(confirm("Annuler cette quantité ? Les listes seront recalculées.")){const item=$("#purchase-form").dataset.id;$("#purchase-dialog").close();if(await write("DELETE",id))purchaseDialog(item);}return;}
 if(action==="close"){b.closest("dialog").close();render();return;}
 if(action==="refresh"){await sync(true);return;}
});
document.addEventListener("change",async e=>{
 const el=e.target;if(el.id==="shopping-filter"){shopping=el.value;render();return;}if(el.id==="course-filter"){setCourse(el.value);return;}if(!el.matches("input[data-check]"))return;
 const value=el.checked,id=el.dataset.check+"-"+el.dataset.id;el.disabled=true;
 await write("POST",id,value,true);render();
});
$("#team-form").addEventListener("submit",async e=>{
 e.preventDefault();const id=e.currentTarget.dataset.id,names=$("#team-names").value.trim();if(!names)return;
 $("#team-dialog").close();if(await write("POST","team-"+id,{names})){setCourse(id);setShopping(id);onlyMissing=false;navigate("shopping");toast("Équipe inscrite ! Voici votre épicerie.");}
});
$("#purchase-amount").addEventListener("input",updateAmount);
$("#purchase-form").addEventListener("submit",async e=>{
 e.preventDefault();const f=e.currentTarget,id=f.dataset.id,amount=Number($("#purchase-amount").value),own=C.find(c=>String(c.id)===f.dataset.own),a=common.find(x=>x.id===id),submit=$("#purchase-submit");
 if(!a||!Number.isFinite(amount)||amount<=0||amount>100000||round(amount)!==amount){toast("Indique une quantité valide.");return;}
 if(submit.disabled)return;submit.disabled=true;
 try{
 if(!await sync(true)){toast("Vérifie ta connexion avant de confirmer.");return;}
 if(remaining(a)===0){$("#purchase-dialog").close();toast("Cet ingrédient est déjà réglé.");return;}
 const allocations=makeAllocation(a,amount,own);
 if(await write("POST","purchase-"+crypto.randomUUID(),{ingredient:id,amount,allocations})){
 $("#purchase-dialog").close();toast("Quantité cochée. Toutes les listes sont à jour.");
 }
 }finally{updateAmount();}
});
localStorage.removeItem("bistro-invite");
if(location.hash.startsWith("#invite="))history.replaceState(null,"",location.pathname+location.search);
sync(true);
setInterval(()=>{if(!document.hidden&&!busy)sync();},5000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&!busy)sync(true);});
