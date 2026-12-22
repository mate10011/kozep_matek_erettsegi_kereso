// Csak a kiválasztott feladatok látható PDF-részletei kerülnek az új fájlba.
import * as pdfjs from "./pdfjs/pdf.min.mjs";

const assets = new URL("./pdfjs/", import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", assets).href;
const A4 = [595.28, 841.89];
const SCALE = 2.5;
const taskName = t => t.exam.ev + " " + t.exam.idoszak + ", " + t.num + ". feladat";
const sourceLabel = (t,allTasks) => {
  const exam=t.exam;
  const variant=exam.id.endsWith("_2") ? " (2.)" :
    allTasks.some(other=>other.exam.id===exam.id+"_2") ? " (1.)" : "";
  return exam.ev+". "+exam.idoszak.toLocaleLowerCase("hu-HU")+"i érettségi – "+exam.tipus+variant+" – "+t.num+". feladat";
};

// A szokásos margótól eltérő sablonokhoz az eredeti szöveg helye is támpont.
function bodyBounds(view,content) {
  let top=0, bottom=view.height;
  for(const item of content.items){
    if(!item.str || !item.transform)continue;
    const [,baseline]=view.convertToViewportPoint(item.transform[4],item.transform[5]);
    const size=Math.abs(item.height)||Math.hypot(item.transform[2],item.transform[3]);
    const text=item.str.toLocaleLowerCase("hu-HU").trim();
    if(baseline<75 && /matematika|középszint|név\s*:|osztály\s*:/.test(text))
      top=Math.max(top,baseline+size*.3+5);
    if(baseline>view.height-115 &&
       /írásbeli\s+vizsga|\bvizsga\s+\d|^\d+\s*\/\s*\d+$|^\d+\.\s*oldal$|^20\d{2}\.\s*[a-záéíóöőúüű]+\s+\d+/.test(text))
      bottom=Math.min(bottom,baseline-size-5);
  }
  return {top,bottom};
}

// A vizsgasablon vízszintes fej- és láblécvonala ténylegesen is megkereshető
// a lap képén. Csak a széles, közel folytonos, lapszéli vonalakat vesszük figyelembe.
function findRule(canvas,ctx,from,to,expected,preferLast) {
  const y0=Math.max(0,Math.floor(from*SCALE));
  const y1=Math.min(canvas.height,Math.ceil(to*SCALE));
  if(y1<=y0)return null;
  const w=canvas.width, data=ctx.getImageData(0,y0,w,y1-y0).data, rows=[];
  for(let y=0;y<y1-y0;y++){
    let run=0, gap=0, longest=0;
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      if(data[i]+data[i+1]+data[i+2]<660){
        run+=gap+1;gap=0;longest=Math.max(longest,run);
      }else if(run && ++gap>3){run=0;gap=0;}
    }
    if(longest>w*.62)rows.push(y+y0);
  }
  if(!rows.length)return null;
  const groups=[];
  for(const row of rows){
    const previous=groups.at(-1);
    if(previous && row<=previous[1]+2)previous[1]=row;
    else groups.push([row,row]);
  }
  groups.sort((a,b)=>Math.abs((a[0]+a[1])/2-expected*SCALE)-Math.abs((b[0]+b[1])/2-expected*SCALE));
  return groups[0][preferLast?1:0]/SCALE;
}

async function pdfBytes(url) {
  const response = await fetch(url, {cache:"no-store", credentials:"omit", signal:AbortSignal.timeout(45000)});
  if (!response.ok) throw new Error("HTTP " + response.status);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 50*1024*1024 || new TextDecoder().decode(bytes.subarray(0,5)) !== "%PDF-")
    throw new Error("A forrás nem PDF vagy túl nagy.");
  return bytes;
}

async function openSource(exam) {
  let bytes;
  // A helyi indító ugyanazon a címen, memóriában továbbítja a hivatalos PDF-et.
  const local=location.protocol==="http:" && ["localhost","127.0.0.1","[::1]"].includes(location.hostname);
  try {
    if(local){
      const relay=new URL("pdf-forras",location.href);
      relay.searchParams.set("url",exam.feladatUrl);
      bytes=await pdfBytes(relay);
    }else bytes=await pdfBytes(exam.feladatUrl);
  } catch {
    // A GitHub Pages-en is használható, saját OH PDF-továbbító (ha be van állítva).
    try {
      const relay=new URL(window.BEALLITASOK?.pdfForrasUrl);
      if(relay.protocol!=="https:")throw new Error("Érvénytelen továbbító URL.");
      relay.searchParams.set("url",exam.feladatUrl);
      bytes=await pdfBytes(relay);
    } catch {
      throw new Error("Nem érhető el a(z) "+exam.ev+" "+exam.idoszak+" eredeti PDF-je. Ellenőrizd az internetkapcsolatot és az OH PDF-linkjét."+(local?" Ha az OH nem elérhető, próbáld újra később.":" Ha a link megnyílik, de a letöltés nem sikerül, a tárhelyen a PDF-továbbítót is be kell állítani."));
    }
  }
  return pdfjs.getDocument({
    data:bytes, cMapUrl:new URL("cmaps/",assets).href, cMapPacked:true,
    standardFontDataUrl:new URL("standard_fonts/",assets).href,
    wasmUrl:new URL("wasm/",assets).href, iccUrl:new URL("iccs/",assets).href,
    isEvalSupported:false
  }).promise;
}

async function taskSlices(pdf, task, next) {
  if (!Number.isFinite(task.taskY) || task.taskPage<1 || task.taskPage>pdf.numPages)
    throw new Error("Hiányzik vagy hibás a kezdőpozíció: "+taskName(task)+".");
  if (task.num!==18 && (!next || !Number.isFinite(next.taskY) || next.taskPage<task.taskPage || next.taskPage>pdf.numPages))
    throw new Error("Hiányzik vagy hibás a feladat végpontjához szükséges pozíció: "+taskName(task)+".");
  // Az I. rész feladatai egy oldalon vannak; a 12. után a II. rész
  // címlapjai következnek. A II. rész feladatai több oldalon is folytatódhatnak.
  let last = task.taskPage;
  if (task.num>=13 && task.num<18)
    last = next.taskPage===task.taskPage ? task.taskPage : next.taskPage-1;
  if (task.num===18)
    last = Math.min(pdf.numPages,task.taskPage+1);
  const slices=[];
  for(let n=task.taskPage;n<=last;n++){
    const page=await pdf.getPage(n);
    const v=page.getViewport({scale:1});
    if(page.rotate!==0 || Math.abs(v.height-842)>3)
      throw new Error("Nem támogatott PDF-oldalméret: "+taskName(task)+".");
    const content=await page.getTextContent();
    // Az utolsó feladat után a vizsga összesítő pontozótáblája állhat.
    if(task.num===18 && n>task.taskPage){
      const txt=content.items.map(i=>i.str||"").join(" ").toLocaleLowerCase("hu-HU").replace(/\s+/g," ");
      if(/(?:maximális|elérhető)\s+pontszám/.test(txt) && /(?:elért|elért pont)\s+pontszám|javító tanár|összesen/.test(txt))break;
      if(/javító tanár/.test(txt) && /jegyző/.test(txt))break;
    }
    const first=n===task.taskPage;
    const body=bodyBounds(v,content);
    const top=first ? v.height-task.taskY : 0;
    const bottom=next && n===next.taskPage ? v.height-next.taskY : v.height;
    if(top<0 || bottom>v.height || bottom-top<5)
      throw new Error("Hibás feladatpozíció: "+taskName(task)+".");
    slices.push({page,top,bottom,width:v.width,height:v.height,first,body});
  }
  return slices;
}

// A kivágott rész kerül a vászonra; a többi feladat képe/szövege nem kerül a PDF-be.
async function renderSlice({page,top,bottom,width,height,first,body},label="") {
  const full=document.createElement("canvas");
  full.width=Math.ceil(width*SCALE);
  full.height=Math.ceil(height*SCALE);
  const ctx=full.getContext("2d",{alpha:false,willReadFrequently:true});
  ctx.fillStyle="#fff";ctx.fillRect(0,0,full.width,full.height);
  await page.render({
    canvasContext:ctx, canvas:full,
    viewport:page.getViewport({scale:SCALE}),
    background:"#ffffff"
  }).promise;
  // A minta vizsgalapokon a fejléc vonala kb. 66 pont, a láblécé kb. 774 pont.
  // A tényleges vonalig vágás megőrzi az akár közvetlenül mellette lévő ponttáblázatot is.
  const headerRule=findRule(full,ctx,22,78,66,true);
  const footerRule=findRule(full,ctx,height-105,height-24,height-68,false);
  const headerEnd=headerRule===null ? Math.max(body.top,first?top:70) : headerRule+2;
  const footerStart=footerRule===null ? Math.min(body.bottom,height-72) : footerRule-2;
  const cropTop=Math.ceil(Math.max(top,headerEnd)*SCALE);
  const cropBottom=Math.floor(Math.min(bottom,footerStart)*SCALE);
  if(cropBottom-cropTop<5)throw new Error("A feladat kivágása a fejléc és lábléc eltávolítása után üres.");
  // A forrásmegjelölés egy külön, tiszta sávba kerül, kizárólag a feladat elején.
  const labelHeight=label?Math.ceil(30*SCALE):0;
  const output=document.createElement("canvas");
  output.width=full.width;
  output.height=cropBottom-cropTop+labelHeight;
  const out=output.getContext("2d",{alpha:false});
  out.fillStyle="#fff";out.fillRect(0,0,output.width,output.height);
  if(label){
    out.fillStyle="#222";
    out.font="bold "+(11.5*SCALE)+"px Arial, sans-serif";
    out.textBaseline="middle";
    out.fillText(label,55*SCALE,14*SCALE,output.width-110*SCALE);
  }
  out.drawImage(full,0,cropTop,full.width,cropBottom-cropTop,0,labelHeight,full.width,cropBottom-cropTop);
  full.width=full.height=0;
  const blob=await new Promise(resolve=>output.toBlob(resolve,"image/jpeg",.96));
  if(!blob)throw new Error("Nem sikerült a feladat képének elkészítése.");
  const image={bytes:new Uint8Array(await blob.arrayBuffer()),w:output.width,h:output.height};
  output.width=output.height=0;
  page.cleanup();
  return image;
}

// Egyszerű, szabványos, JPEG-oldalakból álló PDF; nincs szükség második külső könyvtárra.
function makePdf(images) {
  const encoder=new TextEncoder(), chunks=[], offsets=[0];
  let length=0;
  const add=part=>{const bytes=typeof part==="string"?encoder.encode(part):part;chunks.push(bytes);length+=bytes.length;};
  const object=(id,body)=>{offsets[id]=length;add(id+" 0 obj\n");for(const part of body)add(part);add("\nendobj\n");};
  add("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");
  object(1,["<< /Type /Catalog /Pages 2 0 R >>"]);
  object(2,["<< /Type /Pages /Count "+images.length+" /Kids ["+images.map((_,i)=>(3+i*3)+" 0 R").join(" ")+"] >>"]);
  images.forEach((image,i)=>{
    const page=3+i*3, img=page+1, stream=page+2;
    const scale=Math.min(A4[0]/image.w,(A4[1]-48)/image.h);
    const w=image.w*scale, h=image.h*scale, x=(A4[0]-w)/2, y=A4[1]-24-h;
    const content="q "+w.toFixed(2)+" 0 0 "+h.toFixed(2)+" "+x.toFixed(2)+" "+y.toFixed(2)+" cm /Im0 Do Q\n";
    object(page,["<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+A4.join(" ")+"] /Resources << /XObject << /Im0 "+img+" 0 R >> >> /Contents "+stream+" 0 R >>"]);
    object(img,["<< /Type /XObject /Subtype /Image /Width "+image.w+" /Height "+image.h+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+image.bytes.length+" >>\nstream\n",image.bytes,"\nendstream"]);
    object(stream,["<< /Length "+encoder.encode(content).length+" >>\nstream\n"+content+"endstream"]);
  });
  const start=length;
  add("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");
  for(let i=1;i<offsets.length;i++)add(String(offsets[i]).padStart(10,"0")+" 00000 n \n");
  add("trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n");
  return new Blob(chunks,{type:"application/pdf"});
}

export async function downloadWorksheet(selected,allTasks,progress) {
  if(!selected.length || selected.length>20)throw new Error("1–20 feladat választható.");
  const documents=new Map(), images=[];
  try {
    for(let i=0;i<selected.length;i++){
      const task=selected[i];
      if(!documents.has(task.exam.id))documents.set(task.exam.id,await openSource(task.exam));
      const pdf=documents.get(task.exam.id);
      const next=allTasks.find(t=>t.exam.id===task.exam.id && t.num===task.num+1);
      const slices=await taskSlices(pdf,task,next);
      for(let j=0;j<slices.length;j++)images.push(await renderSlice(slices[j],j===0?sourceLabel(task,allTasks):""));
      progress(i+1,selected.length);
      // A PDF-et csak addig tartjuk memóriában, amíg lesz belőle újabb feladat.
      if(!selected.slice(i+1).some(t=>t.exam.id===task.exam.id)){
        await pdf.destroy();documents.delete(task.exam.id);
      }
    }
    const url=URL.createObjectURL(makePdf(images));
    const a=document.createElement("a");
    a.href=url;a.download="feladatlap.pdf";
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  } finally {
    for(const pdf of documents.values())await pdf.destroy();
  }
}
