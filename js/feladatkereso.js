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
    a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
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
    if (![window.TEMAKOROK, window.ERETTSEGIK, window.FELADATOK].every(Array.isArray)) {
      throw new Error("Az adatfájlok nem töltődtek be. Ellenőrizd az adatok mappa tartalmát.");
    }
    const topicMap = new Map(window.TEMAKOROK.map(([code, main, sub]) => [code,{code,main,sub}]));
    const examMap = new Map(window.ERETTSEGIK.map((exam,i) => [exam.id,{...exam,order:i}]));
    const taskMap = new Map();
    const tasks = window.FELADATOK.map(([examId,num,id,difficulty,codes,taskPage,taskY,solutionPage,solutionY]) => {
      const exam = examMap.get(examId);
      if (!exam || !Array.isArray(codes) || codes.some(code=>!topicMap.has(code))) {
        throw new Error("Ismeretlen érettségi vagy témakör: " + id);
      }
      const meta = [id, exam.ev, exam.idoszak, exam.tipus, num+". feladat", num<=12?"I. rész":num<=15?"II/A rész":"II/B rész", "nehézség "+difficulty, ...codes.flatMap(c=>{const t=topicMap.get(c);return [c,t.main,t.sub];})].join(" ");
      const task = {exam,num,id,difficulty,codes,taskPage,taskY,solutionPage,solutionY,search:norm(meta)};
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
  // Eredeti OH PDF, nem módosított vagy saját tárhelyen tárolt dokumentum.
  const sourceUrl = (t,mode) => mode==="solution" ? t.exam.megoldasUrl : t.exam.feladatUrl;
  const pageNumber = (t,mode) => mode==="solution" ? t.solutionPage : t.taskPage;
  const pageUrl = (t,mode) => sourceUrl(t,mode)+"#page="+pageNumber(t,mode);
  const pdfUrl = (t, mode = "task") => {
    const base = pageUrl(t, mode);
    const y = mode === "solution" ? t.solutionY : t.taskY;

    if (y == null || !Number.isFinite(y))
        return base + "&zoom=100";

    const ua = window.navigator?.userAgent || "";
    const top = Math.max(0, 842 - y);

    if (/Firefox\//i.test(ua))
        return base + "&zoom=100,0," + Math.round(y);

    if (/Chrome\/|Chromium\/|Edg\//i.test(ua))
        return base + "&zoom=100,0," + Math.round(top * 96 / 72);

    return base + "&zoom=100,0," + Math.round(top);
};
  function openTask(t,mode="task") {
    window.open(pdfUrl(t,mode),"_blank","noopener,noreferrer");
  }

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
  const state = {
    topics:new Set(), difficulties:new Set(), onlyFavorites:false,
    limit:30, results:[]
  };
  let randomTask=null;
  const topicInputs = new Map(), diffButtons = new Map(), groups = [];
  const pageSize = () => 30;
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
    if($("q").value.trim())push("","Keresés: „"+$("q").value.trim()+"”",()=>$("q").value="");
    if(+$("y1").value!==minYear||+$("y2").value!==maxYear)
      push("exam","Évek: "+$("y1").value+"–"+$("y2").value,()=>{$("y1").value=minYear;$("y2").value=maxYear;});
    if($("ex").value)push("exam",examName(examMap.get($("ex").value)),()=>$("ex").value="");
    for(const code of state.topics)push("topic",topicFull(code),()=>{state.topics.delete(code);});
    if($("all").checked)push("topic","Mindegyik kijelölt témakör",()=>$("all").checked=false);
    if($("part").value)push("part",$("part").selectedOptions[0].text,()=>$("part").value="");
    for(const d of state.difficulties)push("difficulty","Nehézség: "+d,()=>state.difficulties.delete(d));
    if(state.onlyFavorites)push("","Csak Kedvencek",()=>state.onlyFavorites=false);
    return chips;
  }
  function syncControls() {
    for(const [code,input] of topicInputs)input.checked=state.topics.has(code);
    for(const [d,b] of diffButtons)b.setAttribute("aria-pressed",String(state.difficulties.has(d)));
    $("mine").setAttribute("aria-pressed",String(state.onlyFavorites));
    $("mine").textContent=(state.onlyFavorites?"★":"☆")+" Kedvencek ("+favorites.size+")";
    $("make-sheet").hidden=!state.onlyFavorites;
    const chips=filters();
    $("active").hidden=!chips.length;
    $("chips").replaceChildren(...chips.map(chip=>button(chip.text+" ×","chip",()=>{chip.remove();draw();})));
    document.querySelectorAll(".filter-panel").forEach(panel=>panel.classList.toggle("selected",chips.some(c=>c.section===panel.dataset.section)));
    $("fb").textContent="Szűrők"+(chips.length?" ("+chips.length+")":"");
  }
  function filteredTasks() {
    const query=norm($("q").value);
    const numberMatch=query.match(/\b(1[0-8]|[1-9])\.?\s+feladat\b/);
    const words=(numberMatch?query.replace(numberMatch[0],""):query).split(/\s+/).filter(Boolean);
    const [from,to]=($("part").value||"1-18").split("-").map(Number);
    const chosen=[...state.topics], matchMode=$("all").checked?"every":"some";
    const results=tasks.filter(t=>
      (!state.onlyFavorites||favorites.has(t.id)) &&
      t.exam.ev>=+$("y1").value && t.exam.ev<=+$("y2").value &&
      (!$("ex").value||t.exam.id===$("ex").value) &&
      t.num>=from && t.num<=to &&
      (!state.difficulties.size||state.difficulties.has(t.difficulty)) &&
      (!chosen.length||chosen[matchMode](code=>matchesTopic(t,code))) &&
      (!numberMatch||t.num===+numberMatch[1]) &&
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
    const title=link(taskTitle(t)+" ↗",pdfUrl(t)); title.className="task-title";
    titleGroup.append(title,el("p","meta",examVariant(t.exam)+" · "+partName(t.num)));
    const level=el("div","level");
    level.setAttribute("aria-label","Nehézség: "+t.difficulty+" / 10");
    level.append(el("span","","Nehézség"),el("b","",t.difficulty+"/10"));
    header.append(titleGroup,level);article.append(header);
    const tags=el("div","tags");
    for(const code of t.codes){
      const tag=el("span","tag",topicLabel(code));tag.title=topicFull(code);tags.append(tag);
    }
    if(t.codes.length)article.append(tags);
    const actions=el("div","card-actions");
    const star=button(favorites.has(t.id)?"★":"☆","favorite",()=>{
      if(favorites.has(t.id))favorites.delete(t.id);else favorites.add(t.id);
      saveStorage(savedKey,[...favorites]);
      if(state.onlyFavorites)draw(true);
      else {
        star.textContent=favorites.has(t.id)?"★":"☆";
        star.setAttribute("aria-pressed",String(favorites.has(t.id)));
        star.setAttribute("aria-label",favorites.has(t.id)?"Eltávolítás a kedvencekből":"Hozzáadás a kedvencekhez");
        star.title=star.getAttribute("aria-label");
        syncControls();
        if(randomTask)renderRandom();
        for(const c of $("list").children){if(c.dataset.task===t.id && c!==article){c.replaceWith(card(t));break;}}
      }
    });
    star.setAttribute("aria-pressed",String(favorites.has(t.id)));
    star.setAttribute("aria-label",favorites.has(t.id)?"Eltávolítás a kedvencekből":"Hozzáadás a kedvencekhez");
    star.title=star.getAttribute("aria-label");
    const sol=link("Megoldás ↗",pdfUrl(t,"solution"));
    sol.title="Javítási útmutató · "+t.solutionPage+". PDF-oldal";
    const taskLink=link("Feladat megnyitása ↗",pdfUrl(t)); taskLink.classList.add("primary");
    taskLink.title="Feladatlap · "+t.taskPage+". PDF-oldal";
    actions.append(taskLink,sol,star);
    article.append(actions);
    const footer=el("div","pdf-pages");
    const fallbackTask=link("Feladatlap: "+t.taskPage+". oldal",pageUrl(t,"task"));
    fallbackTask.className="page-link";
    const fallbackSol=link("Útmutató: "+t.solutionPage+". oldal",pageUrl(t,"solution"));
    fallbackSol.className="page-link";
    const full=link("Teljes feladatsor eleje ↗",sourceUrl(t,"task")); full.className="page-link";
    const fullSol=link("Útmutató eleje ↗",sourceUrl(t,"solution")); fullSol.className="page-link";
    footer.append(fallbackTask,fallbackSol,full,fullSol);article.append(footer);
    return article;
  }
  function renderRandom() {
    $("random-pick").hidden=!randomTask;
    $("random-card").replaceChildren(...(randomTask?[card(randomTask)]:[]));
  }
  function draw(keep=false) {
    if(!keep){state.limit=pageSize();randomTask=null;renderRandom();}
    syncControls(); state.results=filteredTasks();
    if(randomTask){if(!state.results.includes(randomTask))randomTask=null;renderRandom();}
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
  $("q").addEventListener("input",()=>draw());
  $("y1").addEventListener("change",()=>{if(+$("y1").value>+$("y2").value)$("y2").value=$("y1").value;draw();});
  $("y2").addEventListener("change",()=>{if(+$("y2").value<+$("y1").value)$("y1").value=$("y2").value;draw();});
  ["ex","part","sort","all"].forEach(id=>$(id).addEventListener("change",()=>draw()));
  $("mine").addEventListener("click",()=>{state.onlyFavorites=!state.onlyFavorites;draw();});
  $("make-sheet").addEventListener("click",async()=>{
    if(!favorites.size){alert("Jelölj meg legalább egy feladatot a Kedvencek között!");return;}
    if(favorites.size>20){alert("Csökkentsd a Kedvencekben szereplő feladatok számát 20-ra vagy kevesebbre!");return;}
    if(location.protocol==="file:"){alert("A PDF-készítéshez ne az index.html fájlt nyisd meg közvetlenül! Indítsd el a kicsomagolt mappában a HELYI_INDITAS.bat fájlt, vagy nyisd meg a közzétett weboldalt.");return;}
    const selected=[...favorites].map(id=>taskMap.get(id));
    const b=$("make-sheet");
    b.disabled=true;
    b.textContent="Feladatlap készítése…";
    try {
      const {downloadWorksheet}=await import(new URL("js/feladatlap.js",document.baseURI).href);
      await downloadWorksheet(selected,tasks,(n,total)=>{b.textContent="Feladatlap készítése… ("+n+"/"+total+")";});
    } catch (error) {
      alert(error.message || "Nem sikerült elkészíteni a feladatlapot. Próbáld újra később.");
    } finally {
      b.disabled=false;
      b.textContent="Feladatlap készítése";
    }
  });
  $("reset").addEventListener("click",reset);$("reset-side").addEventListener("click",reset);
  function setMobileFilters(open) {
    $("side").classList.toggle("open",open);
    $("fb").setAttribute("aria-expanded",String(open));
    if(open)$("side").scrollIntoView({block:"start",behavior:"smooth"});
  }
  $("fb").addEventListener("click",()=>setMobileFilters($("fb").getAttribute("aria-expanded")!=="true"));
  $("close-side").addEventListener("click",()=>{setMobileFilters(false);$("fb").focus();});
  $("apply-side").addEventListener("click",()=>{setMobileFilters(false);$("talalatok").scrollIntoView({block:"start",behavior:"smooth"});});
  $("more").addEventListener("click",()=>{state.limit+=pageSize();draw(true);});
  $("rnd").addEventListener("click",()=>{
    if(!state.results.length)return;
    randomTask=state.results[Math.floor(Math.random()*state.results.length)];
    renderRandom();openTask(randomTask);
  });
  $("clear-random").addEventListener("click",()=>{randomTask=null;renderRandom();});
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
