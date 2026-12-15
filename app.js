"use strict";
const {ingredients:I,courses:C}=window.BISTRO;
const endpoint="https://jetogsbyptglaihktdel.supabase.co/rest/v1/bistro_noel_2026";
const apiKey="sb_publishable_YQndqxq2W7Bq2C-0crv0rQ_V4Upvbja";
const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const qty=(n,u)=>new Intl.NumberFormat("fr-CA",{maximumFractionDigits:2}).format(n)+" "+u;
const all=Object.keys(I).map(id=>({id,uses:C.filter(c=>id in c.ingredients),total:C.reduce((n,c)=>n+(c.ingredients[id]||0),0)}));
const common=all.filter(a=>a.uses.length>1);
let rows={}, page="teams", course=Number(localStorage.getItem("bistro-course"))||1, shopping="all", onlyMissing=false, phase="all", ready=false,busy=false,lastDraw="",pollBusy=null;
if(!C.some(c=>c.id===course))course=1;
const row=id=>rows[id]?.value;
const purchased=id=>Object.entries(rows).filter(([k,v])=>k.startsWith("purchase-")&&v.value?.ingredient===id&&Number.isFinite(v.value.amount)&&v.value.amount>0);
const bought=id=>purchased(id).reduce((n,[k,v])=>n+v.value.amount,0);
const remaining=a=>Math.max(0,Math.round((a.total-bought(a.id))*100)/100);
const complete=a=>a.uses.length>1?remaining(a)===0:row("item-"+a.id)===true;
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
 if(pollBusy){await pollBusy;if(!force)return true;}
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
 const claims=C.filter(c=>row("team-"+c.id)).length, checks=all.filter(complete).length, tasks=C.reduce((n,c)=>n+c.steps.filter((s,j)=>row("task-"+c.id+"-"+j)===true).length,0), total=C.reduce((n,c)=>n+c.steps.length,0);
 return '<section class="overview"><div><small>ÉQUIPES</small><strong>'+claims+'/4</strong>'+meter(claims,4)+'</div><div><small>ÉPICERIE</small><strong>'+checks+'/'+all.length+'</strong>'+meter(checks,all.length)+'</div><div><small>PRÉPARATIONS</small><strong>'+tasks+'/'+total+'</strong>'+meter(tasks,total)+'</div></section>';
}
function teams(){
 return '<h2>Qui prépare quoi?</h2><p class="muted">Choisis ton plat et inscris vos prénoms.</p><div class="quick-start">'+button("Voir toute l’épicerie","shop-course","all","primary full")+'<small>Avant de magasiner, indique ce que tu as déjà chez toi.</small></div>'+C.map(c=>{
 const t=row("team-"+c.id), items=all.filter(a=>a.uses.some(x=>x.id===c.id)), n=items.filter(complete).length, steps=c.steps.filter((x,j)=>row("task-"+c.id+"-"+j)===true).length;
 return '<article class="course"><div class="eyebrow">ÉQUIPE '+c.id+' · '+esc(c.tag)+' · '+esc(c.time)+'</div><h3>'+esc(c.name)+'</h3><p>'+esc(c.description)+'</p><div class="team-line"><span class="pill '+(t?"taken":"")+'">'+(t?"Responsables : "+esc(t.names):"Équipe libre")+'</span></div>'+(t?'<div class="muted small-progress">Épicerie : '+n+'/'+items.length+' · Préparation : '+steps+'/'+c.steps.length+'</div>':'')+'<div class="actions team-actions">'+(t?'':button("Choisir ce plat","claim",c.id,"primary full"))+button("Épicerie","shop-course",c.id,"secondary")+button("Recette et étapes","view",c.id,"secondary")+(t?button("Libérer le plat","release",c.id,"subtle"):'')+'</div></article>';
 }).join("");
}
function groceryItem(a,c){
 const id=a.id,[name,cat,u]=I[id],shared=a.uses.length>1,done=complete(a),need=c?c.ingredients[id]:a.total;
 if(!shared)return '<label class="item '+(done?"done":"")+'"><input type="checkbox" aria-label="'+esc(name)+' : disponible" data-check="item" data-id="'+id+'" '+(done?"checked":"")+'><span><b>'+esc(name)+'</b><small>'+qty(need,u)+(c?"":" · "+esc(a.uses[0].tag))+'</small></span><span class="item-state">'+(done?"✓ Réglé":"À fournir")+'</span></label>';
 const rem=remaining(a),totalBought=bought(id);
 return '<div class="shared-item '+(done?"done":"")+'"><div class="item-top"><div><b>'+esc(name)+'</b><small>Partagé · '+a.uses.length+' plats'+(c?" · Ce plat utilise "+qty(need,u):"")+'</small></div><span class="pill '+(done?"taken":"")+'">'+(done?"✓ Réglé":qty(rem,u)+" manque")+'</span></div><small>'+qty(totalBought,u)+' disponible / '+qty(a.total,u)+' au total</small>'+meter(Math.min(totalBought,a.total),a.total)+'<div class="actions quick-buy">'+(done?button("Voir / corriger","purchase",id,"secondary"):button("J’ai déjà","have",id,"secondary")+button("J’ai acheté","purchase",id,"primary"))+'</div></div>';
}
function groceries(){
 const c=shopping==="all"||shopping==="shared"?null:C.find(c=>String(c.id)===shopping);
 const list=shopping==="shared"?common:c?all.filter(a=>a.uses.some(x=>x.id===c.id)):all, left=list.filter(a=>!complete(a)), visible=onlyMissing?left:list;
 const cats=[...new Set(visible.map(a=>I[a.id][1]))];
 return '<h2>Épicerie</h2><div class="quick-start"><b>1. Ce que j’ai déjà</b><small>Coche les aliments disponibles chez toi ou ajoute leur quantité.</small><b>2. Ce que j’achète</b><small>Fais seulement les achats qui manquent. Tout se met à jour pour les autres.</small></div><div class="meal-grid shopping-grid">'+button("Liste totale","shopping","all",shopping==="all"?"active total":"secondary total")+C.map(x=>button(x.tag,"shopping",x.id,shopping===String(x.id)?"active":"secondary")).join("")+'</div><div class="summary-line"><b>'+left.length+' ingrédient'+(left.length!==1?"s":"")+' à fournir</b><small>'+list.filter(complete).length+' sur '+list.length+' réglés</small>'+meter(list.filter(complete).length,list.length)+'</div>'+tabs([["all","Toute la liste"],["missing","Seulement ce qui manque"]],onlyMissing?"missing":"all","missing")+(visible.length?cats.map(cat=>'<section class="category"><h3>'+esc(cat)+'</h3>'+visible.filter(a=>I[a.id][1]===cat).map(a=>groceryItem(a,c)).join("")+'</section>').join(""):'<article class="course"><h3>Tout est prêt!</h3><p>Il ne reste rien à acheter. Les autres ont peut-être déjà tout fourni!</p></article>');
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
function setCourse(id){course=Number(id);localStorage.setItem("bistro-course",String(course));render();}
function purchaseDialog(id,source="bought"){
 const a=all.find(x=>x.id===id);if(!a||a.uses.length<2)return;
 const [name,cat,u]=I[id];
 $("#purchase-title").textContent=name;
 $("#purchase-form").dataset.source=source;
 $("#purchase-heading").textContent=source==="home"?"J’ai déjà à la maison":"J’ai acheté";
 $("#purchase-detail").textContent=qty(remaining(a),u)+" à acheter pour toute la famille (sur "+qty(a.total,u)+").";
 $("#purchase-uses").innerHTML=a.uses.map(c=>'<div class="ingredient-line"><span>'+esc(c.tag)+'</span><b>'+qty(c.ingredients[id],u)+'</b></div>').join("");
 $("#purchase-unit").textContent=u;
 $("#purchase-amount").value=remaining(a)>0?remaining(a):"";
 $("#purchase-name").value=localStorage.getItem("bistro-buyer")||"";
 $("#purchase-form").dataset.id=id;
 $("#purchase-amount").disabled=remaining(a)===0;$("#purchase-submit").hidden=remaining(a)===0;$("#purchase-amount-label").hidden=remaining(a)===0;$("#purchase-buyer").hidden=remaining(a)===0;
 $("#purchase-history").innerHTML=purchased(id).map(([k,v])=>'<div class="ingredient-line"><span>'+esc(v.value.by||"Famille")+' · '+(v.value.source==="home"?"Déjà à la maison":"Acheté")+' · '+qty(v.value.amount,u)+'</span>'+button("Annuler","undo-purchase",k,"subtle")+'</div>').join("")||'<p class="muted">Aucun achat enregistré.</p>';
 $("#purchase-dialog").showModal();
}
document.addEventListener("click",async e=>{
 const b=e.target.closest("button");if(!b)return;
 if(b.dataset.page){navigate(b.dataset.page);return;}
 const action=b.dataset.action,id=b.dataset.id;if(!action)return;
 if(action==="course"){setCourse(id);return;}
 if(action==="shopping"){shopping=id;render();return;}
 if(action==="missing"){onlyMissing=id==="missing";render();return;}
 if(action==="shop-course"){shopping=String(id);onlyMissing=false;navigate("shopping");return;}
 if(action==="phase"){phase=id;render();return;}
 if(action==="view"){setCourse(id);phase="all";navigate("recipes");return;}
 if(action==="claim"){$("#team-form").dataset.id=id;$("#team-title").textContent=C.find(c=>c.id===Number(id)).name;$("#team-names").value="";$("#team-dialog").showModal();return;}
 if(action==="release"){if(confirm("Libérer cette équipe pour les autres ?"))await write("DELETE","team-"+id);return;}
 if(action==="purchase"||action==="have"){purchaseDialog(id,action==="have"?"home":"bought");return;}
 if(action==="undo-purchase"){if(confirm("Annuler cet achat ? La quantité redeviendra nécessaire.")){const item=$("#purchase-form").dataset.id;$("#purchase-dialog").close();if(await write("DELETE",id))purchaseDialog(item);}return;}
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
 $("#team-dialog").close();if(await write("POST","team-"+id,{names})){setCourse(id);shopping=String(id);onlyMissing=false;navigate("shopping");toast("Équipe inscrite ! Voici votre épicerie.");}
});
$("#purchase-form").addEventListener("submit",async e=>{
 e.preventDefault();const id=e.currentTarget.dataset.id,amount=Number($("#purchase-amount").value),by=$("#purchase-name").value.trim(),source=e.currentTarget.dataset.source||"bought";
 if(!Number.isFinite(amount)||amount<=0||amount>100000){toast("Entre une quantité valide.");return;}
 if(!common.some(a=>a.id===id))return;
 localStorage.setItem("bistro-buyer",by);
 $("#purchase-dialog").close();if(await write("POST","purchase-"+crypto.randomUUID(),{ingredient:id,amount,by,source})){toast("Quantité ajoutée pour toute la famille.");}
});
localStorage.removeItem("bistro-invite");
if(location.hash.startsWith("#invite="))history.replaceState(null,"",location.pathname+location.search);
sync(true);
setInterval(()=>{if(!document.hidden&&!busy)sync();},5000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&!busy)sync(true);});
