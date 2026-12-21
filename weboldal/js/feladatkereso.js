"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (text, cls, handler) => {
    const node = el("button", cls, text);
    node.type = "button";
    if (handler) node.addEventListener("click", handler);
    return node;
  };
  const link = (text, href) => {
    const a = el("a", "button", text);
    a.href = href; a.target = "_blank"; a.rel = "noopener";
    return a;
  };
  const norm = text => String(text ?? "").toLocaleLowerCase("hu-HU").normalize("NFD").replace(/\p{M}/gu, "");
  const readStorage = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  };
  const saveStorage = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* privát mód */ }
  };
  function load() {
    if (![window.TEMAKOROK, window.ERETTSEGIK, window.FELADATOK].every(Array.isArray) || !window.KERESOINDEX) {
      throw new Error("Az adatfájlok nem töltődtek be. Ellenőrizd az adatok mappa tartalmát.");
    }
    const topicMap = new Map(window.TEMAKOROK.map(([code, main, sub]) => [code,{code,main,sub}]));
    const examMap = new Map(window.ERETTSEGIK.map((exam,i) => [exam.id,{...exam,order:i}]));
    const taskMap = new Map();
    const tasks = window.FELADATOK.map(([examId,num,id,difficulty,codes]) => {
      const exam = examMap.get(examId);
      if (!exam || !Array.isArray(codes) || codes.some(code=>!topicMap.has(code))) {
        throw new Error("Ismeretlen érettségi vagy témakör: " + id);
      }
      const task = {exam,num,id,difficulty,codes,search:norm(window.KERESOINDEX[id])};
      if (taskMap.has(id)) throw new Error("Ismétlődő feladatazonosító: " + id);
      taskMap.set(id,task);
      return task;
    });
    return {topicMap,examMap,taskMap,tasks};
  }
  let data;
  try { data = load(); }
  catch (error) {
    $("load-error").textContent = error.message;
    $("load-error").hidden = false; $("n").textContent = "Nem sikerült betölteni az adatokat.";
    return;
  }
  const {topicMap,examMap,taskMap,tasks} = data;
  const years = [...new Set([...examMap.values()].map(e=>e.ev))].sort((a,b)=>a-b);
  const minYear = years[0], maxYear = years.at(-1);
  const topicLabel = code => {
    const t = topicMap.get(code);
    return t ? t.sub || t.main : code;
  };
  const topicFull = code => {
    const t = topicMap.get(code);
    return t?.sub ? t.main + " › " + t.sub : topicLabel(code);
  };
  const examVariant = e => {
    if (e.id.endsWith("_2")) return e.tipus + " (2.)";
    if (examMap.has(e.id + "_2")) return e.tipus + " (1.)";
    return e.tipus;
  };
  const examName = e => e.ev + " " + e.idoszak.toLocaleLowerCase("hu-HU") + " · " + examVariant(e);
  const partName = n => n<=12 ? "I. rész" : n<=15 ? "II/A rész" : "II/B rész";
  const taskTitle = t => t.exam.ev + " " + t.exam.idoszak.toLocaleLowerCase("hu-HU") + " – " + t.num + ". feladat";
  const url = (folder, name, ext) => folder + "/" + encodeURIComponent(name) + "." + ext;
  const pdfUrl = t => url("feladatok_pdf", t.id, "pdf");
  const fullUrl = t => url("feladatlapok", t.exam.id, "pdf") + "#nameddest=f" + t.num;
  const solutionUrl = t => url("utmutatok", t.exam.utmutato, "pdf") + "#nameddest=f" + t.num;
  const pageUrl = (t,mode) => {
    const page = (mode==="solution" ? t.exam.megoldasOldalak : t.exam.feladatOldalak)?.[t.num-1];
    return page ? url(mode==="solution" ? "utmutatok" : "feladatlapok",mode==="solution" ? t.exam.utmutato : t.exam.id,"pdf")+"#page="+page : "";
  };

  // A régi 3 szint helyett az új főtéma_altéma kódok.
  // A főtéma az összes hozzá tartozó altémát is lefedi.
  function covers(selected, code) {
    return selected === code || (selected.endsWith("_0") && selected.split("_")[0] === code.split("_")[0]);
  }
  const matchesTopic = (task,selected) => task.codes.some(code=>covers(selected,code));
  const counts = new Map([...topicMap.keys()].map(code=>[code,tasks.filter(t=>matchesTopic(t,code)).length]));
  const savedKey = "erettsegiListaV2";
  let saved = readStorage(savedKey,null);
  if (!Array.isArray(saved)) {
    const old = readStorage("erettsegiLista",[]);
    saved = Array.isArray(old) ? old.map(id=>window.REGI_AZONOSITOK?.[id] || id).filter(id=>taskMap.has(id)) : [];
    saveStorage(savedKey,saved);
  }
  const favorites = new Set(saved.filter(id=>taskMap.has(id)));
  let oldView;
  try { oldView = localStorage.getItem("erettsegiNezet"); } catch {}
  const state = {
    topics:new Set(), difficulties:new Set(), onlyFavorites:false,
    view:readStorage("erettsegiNezetV2",oldView)==="kep" ? "kep" : "lista",
    limit:30, results:[]
  };
  const topicInputs = new Map(), diffButtons = new Map(), groups = [];
  const pageSize = () => state.view==="kep" ? 10 : 30;
  years.forEach(year=>{
    $("y1").add(new Option(year,year)); $("y2").add(new Option(year,year));
  });
  $("y1").value = minYear; $("y2").value = maxYear;
  $("ex").add(new Option("Bármelyik feladatsor",""));
  [...examMap.values()].sort((a,b)=>b.ev-a.ev || a.order-b.order).forEach(e=>$("ex").add(new Option(examName(e),e.id)));

  function topicBox(topic) {
    const label = el("label","topic-label");
    const input = el("input");
    input.type="checkbox"; input.value=topic.code;
    const name=el("span","",topic.sub||topic.main), count=el("small","",counts.get(topic.code));
    label.append(input,name,count);
    topicInputs.set(topic.code,input);
    input.addEventListener("change",()=>{
      if(input.checked)state.topics.add(topic.code);else state.topics.delete(topic.code);
      draw();
    });
    return label;
  }
  function expand(group,open) {
    group.children.hidden=!open;
    if(group.toggle) {
      group.toggle.setAttribute("aria-expanded",String(open));
      group.toggle.textContent=open?"▾":"▸";
    }
  }
  for(const root of topicMap.values()) {
    if(!root.code.endsWith("_0")) continue;
    const subs=[...topicMap.values()].filter(t=>t.code!==root.code&&covers(root.code,t.code));
    const box=el("div","topic-group"), row=el("div","topic-row"), children=el("div","subtopics");
    row.append(topicBox(root)); box.append(row,children);
    const group={root,box,children,toggle:null};
    if(subs.length) {
      group.toggle=button("▸","expand",()=>expand(group,children.hidden));
      group.toggle.setAttribute("aria-label",root.main+" altémakörei");
      group.toggle.setAttribute("aria-controls","sub-"+root.code);
      children.id="sub-"+root.code;
      row.append(group.toggle);
    }
    subs.forEach(t=>children.append(topicBox(t)));
    groups.push(group); expand(group,false); $("tree").append(box);
  }
  const noTopic=el("p","topic-empty","Nincs ilyen témakör."); noTopic.hidden=true; $("tree").append(noTopic);
  function searchTopics() {
    const query=norm($("tq").value.trim()); let available=false;
    for(const g of groups) {
      const mainMatch=norm(g.root.main).includes(query);
      let subMatch=false;
      for(const row of g.children.children) {
        const input=row.querySelector("input");
        const match=mainMatch||norm(topicMap.get(input.value).sub).includes(query);
        row.hidden=!!query&&!match&&!input.checked;
        subMatch ||= match;
      }
      const selected=!!g.box.querySelector("input:checked");
      g.box.hidden=!!query&&!mainMatch&&!subMatch&&!selected;
      available ||= !g.box.hidden;
      if(query) expand(g,subMatch||!!g.children.querySelector("input:checked"));
      else expand(g,!!g.children.querySelector("input:checked"));
    }
    noTopic.hidden=available;
  }
  $("tq").addEventListener("input",searchTopics);
  for(let d=1;d<=10;d++){
    const b=button(String(d),"",()=>{
      if(state.difficulties.has(d))state.difficulties.delete(d);else state.difficulties.add(d);
      draw();
    });
    b.title="Nehézség: "+d+"/10"; diffButtons.set(d,b); $("diff").append(b);
  }
  function filters() {
    const chips=[];
    const push=(section,text,remove)=>chips.push({section,text,remove});
    if($("q").value.trim())push("","Szöveg: „"+$("q").value.trim()+"”",()=>$("q").value="");
    if(+$("y1").value!==minYear||+$("y2").value!==maxYear)
      push("exam","Évek: "+$("y1").value+"–"+$("y2").value,()=>{$("y1").value=minYear;$("y2").value=maxYear;});
    if($("ex").value)push("exam",examName(examMap.get($("ex").value)),()=>$("ex").value="");
    for(const code of state.topics)push("topic",topicFull(code),()=>{state.topics.delete(code);});
    if($("all").checked)push("topic","Mindegyik kijelölt témakör",()=>$("all").checked=false);
    if($("part").value)push("part",$("part").selectedOptions[0].text,()=>$("part").value="");
    for(const d of state.difficulties)push("difficulty","Nehézség: "+d,()=>state.difficulties.delete(d));
    if(state.onlyFavorites)push("","Csak saját lista",()=>state.onlyFavorites=false);
    return chips;
  }
  function syncControls() {
    for(const [code,input] of topicInputs)input.checked=state.topics.has(code);
    for(const [d,b] of diffButtons)b.setAttribute("aria-pressed",String(state.difficulties.has(d)));
    $("mine").setAttribute("aria-pressed",String(state.onlyFavorites));
    $("mine").textContent=(state.onlyFavorites?"★":"☆")+" Saját lista ("+favorites.size+")";
    $("vl").setAttribute("aria-pressed",String(state.view==="lista"));
    $("vk").setAttribute("aria-pressed",String(state.view==="kep"));
    const chips=filters();
    $("active").hidden=!chips.length;
    $("chips").replaceChildren(...chips.map(chip=>button(chip.text+" ×","chip",()=>{chip.remove();draw();})));
    document.querySelectorAll(".filter-panel").forEach(panel=>panel.classList.toggle("selected",chips.some(c=>c.section===panel.dataset.section)));
    $("fb").textContent="Szűrők"+(chips.length?" ("+chips.length+")":"");
  }
  function filteredTasks() {
    const words=norm($("q").value).split(/\s+/).filter(Boolean);
    const [from,to]=($("part").value||"1-18").split("-").map(Number);
    const chosen=[...state.topics], matchMode=$("all").checked?"every":"some";
    const results=tasks.filter(t=>
      (!state.onlyFavorites||favorites.has(t.id)) &&
      t.exam.ev>=+$("y1").value && t.exam.ev<=+$("y2").value &&
      (!$("ex").value||t.exam.id===$("ex").value) &&
      t.num>=from && t.num<=to &&
      (!state.difficulties.size||state.difficulties.has(t.difficulty)) &&
      (!chosen.length||chosen[matchMode](code=>matchesTopic(t,code))) &&
      words.every(word=>t.search.includes(word))
    );
    const newest=(a,b)=>b.exam.ev-a.exam.ev||a.exam.order-b.exam.order||a.num-b.num;
    const oldest=(a,b)=>a.exam.ev-b.exam.ev||b.exam.order-a.exam.order||a.num-b.num;
    switch($("sort").value){
      case "old": return results.sort(oldest);
      case "easy": return results.sort((a,b)=>a.difficulty-b.difficulty||newest(a,b));
      case "hard": return results.sort((a,b)=>b.difficulty-a.difficulty||newest(a,b));
      default: return results.sort(newest);
    }
  }
  function card(t) {
    const article=el("article","card");
    article.dataset.task=t.id;
    const header=el("div","card-head"), titleGroup=el("div");
    const title=button(taskTitle(t),"task-title",()=>show(t,"task"));
    titleGroup.append(title,el("p","meta",examVariant(t.exam)+" · "+partName(t.num)));
    const level=el("div","level");
    level.setAttribute("aria-label","Nehézség: "+t.difficulty+" / 10");
    level.append(el("span","","Nehézség"),el("b","",t.difficulty+"/10"));
    header.append(titleGroup,level);article.append(header);
    if(state.view==="kep"){
      const preview=button("","image-button",()=>show(t,"task"));
      preview.setAttribute("aria-label",taskTitle(t)+" – megnyitás");
      const img=el("img");
      img.alt=taskTitle(t)+" előnézete";img.loading="lazy";img.decoding="async";
      img.addEventListener("error",()=>{img.replaceWith(el("span","image-unavailable","Az előnézet nem érhető el. Kattints a PDF megnyitásához."));});
      img.src=url("feladatok_webp",t.id,"webp");
      preview.append(img);article.append(preview);
    }
    const tags=el("div","tags");
    for(const code of t.codes){
      const tag=el("span","tag",topicLabel(code));tag.title=topicFull(code);tags.append(tag);
    }
    if(t.codes.length)article.append(tags);
    const actions=el("div","card-actions");
    const fullLink=link("Teljes feladatsor ↗",fullUrl(t));
    fullLink.title="Ugrás a(z) "+t.num+". feladathoz a teljes PDF-ben";
    const star=button(favorites.has(t.id)?"★":"☆","favorite",()=>{
      if(favorites.has(t.id))favorites.delete(t.id);else favorites.add(t.id);
      saveStorage(savedKey,[...favorites]);
      if(state.onlyFavorites)draw(true);
      else {
        star.textContent=favorites.has(t.id)?"★":"☆";
        star.setAttribute("aria-pressed",String(favorites.has(t.id)));
        star.setAttribute("aria-label",favorites.has(t.id)?"Eltávolítás a saját listáról":"Hozzáadás a saját listához");
        star.title=star.getAttribute("aria-label");
        syncControls();
      }
    });
    star.setAttribute("aria-pressed",String(favorites.has(t.id)));
    star.setAttribute("aria-label",favorites.has(t.id)?"Eltávolítás a saját listáról":"Hozzáadás a saját listához");
    star.title=star.getAttribute("aria-label");
    const sol=button("Megoldás","",()=>show(t,"solution"));
    sol.title="Megoldás a(z) "+t.exam.megoldasOldalak?.[t.num-1]+". PDF-oldalon";
    actions.append(button("Feladat megnyitása","primary",()=>show(t,"task")),sol,fullLink,star);
    article.append(actions);return article;
  }
  function draw(keep=false) {
    if(!keep)state.limit=pageSize();
    syncControls(); state.results=filteredTasks();
    $("n").textContent=state.results.length.toLocaleString("hu-HU")+" feladat";
    $("rnd").disabled=!state.results.length;
    const visible=state.results.slice(0,state.limit);
    if(visible.length)$("list").replaceChildren(...visible.map(card));
    else {
      const empty=el("div","empty");
      empty.append(el("h3","","Nincs találat"),el("p","",state.onlyFavorites&&!favorites.size?"A csillaggal mentett feladatok itt jelennek meg.":"Módosítsd a keresést vagy törölj néhány szűrőt."),button("Szűrők törlése","",reset));
      $("list").replaceChildren(empty);
    }
    $("more").hidden=state.results.length<=state.limit;
    $("pagination").textContent=visible.length ? visible.length.toLocaleString("hu-HU")+" / "+state.results.length.toLocaleString("hu-HU")+" feladat megjelenítve" : "";
  }
  function reset(){
    $("q").value=$("ex").value=$("part").value=$("tq").value="";
    $("y1").value=minYear;$("y2").value=maxYear;$("all").checked=false;
    state.topics.clear();state.difficulties.clear();state.onlyFavorites=false;
    syncControls();searchTopics();draw();
  }
  function show(t,mode="task"){
    const isSolution=mode==="solution";
    const href=isSolution?solutionUrl(t):pdfUrl(t);
    $("dt").textContent=taskTitle(t);
    const page=t.exam.megoldasOldalak?.[t.num-1];
    $("doc-type").textContent=examVariant(t.exam)+(isSolution?" · Javítási útmutató"+(page?" · "+page+". PDF-oldal":""):" · Feladat");
    $("tab").href=href;$("full-dialog").href=fullUrl(t);
    $("fallback").hidden=!pageUrl(t,mode);
    $("fallback").href=pageUrl(t,mode);
    $("fallback").textContent=isSolution?"Megoldás PDF-oldala ↗":"Teljes feladatsor PDF-oldala ↗";
    $("fallback").title="Tartalék link, ha a böngésző nem támogatja a pontos ugrópontot";
    const iframe=$("fr").cloneNode(false);
    iframe.title=taskTitle(t)+(isSolution?" – megoldás PDF":" – PDF");
    iframe.src=href; $("fr").replaceWith(iframe);
    $("sw").textContent=isSolution?"Feladat":"Megoldás";
    $("sw").onclick=()=>show(t,isSolution?"task":"solution");
    if(!$("dlg").open)$("dlg").showModal();
  }
  $("close").addEventListener("click",()=>$("dlg").close());
  $("dlg").addEventListener("close",()=>{$("fr").src="about:blank";});
  $("q").addEventListener("input",()=>draw());
  $("y1").addEventListener("change",()=>{if(+$("y1").value>+$("y2").value)$("y2").value=$("y1").value;draw();});
  $("y2").addEventListener("change",()=>{if(+$("y2").value<+$("y1").value)$("y1").value=$("y2").value;draw();});
  ["ex","part","sort","all"].forEach(id=>$(id).addEventListener("change",()=>draw()));
  $("mine").addEventListener("click",()=>{state.onlyFavorites=!state.onlyFavorites;draw();});
  $("reset").addEventListener("click",reset);$("reset-side").addEventListener("click",reset);
  $("fb").addEventListener("click",()=>{
    const open=$("side").classList.toggle("open");
    $("fb").setAttribute("aria-expanded",String(open));
    if(open)$("side").scrollIntoView({block:"start",behavior:"smooth"});
  });
  $("more").addEventListener("click",()=>{state.limit+=pageSize();draw(true);});
  function setView(view){state.view=view;saveStorage("erettsegiNezetV2",view);draw();}
  $("vl").addEventListener("click",()=>setView("lista"));
  $("vk").addEventListener("click",()=>setView("kep"));
  $("rnd").addEventListener("click",()=>{if(state.results.length)show(state.results[Math.floor(Math.random()*state.results.length)]);});
  $("report").addEventListener("click",()=>{
    const href=window.BEALLITASOK?.hibaBejelentesUrl?.trim();
    if(href){
      try {
        const target=new URL(href,location.href);
        if(["http:","https:"].includes(target.protocol)){window.open(target.href, "_blank", "noopener,noreferrer");return;}
      } catch{}
    }
    $("report-dialog").showModal();
  });
  $("report-close").addEventListener("click",()=>$("report-dialog").close());
  draw();
})();
