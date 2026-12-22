// File-backed blobs can temporarily become unreadable in WebKit. Retry
// only transient file errors, one file at a time, and keep the copy in memory.
export async function memoryCopy(file) {
  for(let attempt=0;;attempt++){
    try { return new Blob([await file.arrayBuffer()],{type:file.type}); }
    catch(error){
      if(attempt>=5 || !['NotFoundError','NotReadableError'].includes(error.name)) throw error;
      await new Promise(resolve=>setTimeout(resolve,40*(attempt+1)));
    }
  }
}

async function compress(file){
  const image=new Image();
  let url=URL.createObjectURL(file);
  try {
    image.src=url;
    try { await image.decode(); }
    catch {
      URL.revokeObjectURL(url);
      url=URL.createObjectURL(await memoryCopy(file));
      image.src=url;
      await image.decode();
    }
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,960/image.naturalWidth,2200/image.naturalHeight);
    canvas.width=Math.round(image.naturalWidth*scale);
    canvas.height=Math.round(image.naturalHeight*scale);
    const context=canvas.getContext('2d');
    context.imageSmoothingQuality='high';
    context.drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of [.82,.72,.60,.48]){
      const encode=type=>new Promise(resolve=>canvas.toBlob(resolve,type,quality));
      let result=await encode('image/webp');
      if(result?.type!=='image/webp') result=await encode('image/jpeg');
      if(result?.size && result.size<=600000) return result;
    }
    throw Error('Screenshot too large. Try a smaller image.');
  } finally { URL.revokeObjectURL(url); }
}

export async function photoForm(files,member,submission){
  if(!files.length||files.length>10) throw Error('Select 1–10 screenshots.');
  const body=new FormData();
  body.set('member',member);
  body.set('submission',submission);
  for(const file of files) body.append('photo',await compress(file),'warehouse');
  return body;
}

export function gallery(entry){
  const grid=document.createElement('div');
  grid.className='stock-gallery';
  const src=i=>'/api/admin/warehouse?'+new URLSearchParams({member:entry.memberId,revision:entry.revision,photo:i});
  const label=i=>entry.name+' · Screenshot '+(i+1)+' of '+entry.photos;
  function open(index){
    const dialog=document.createElement('dialog');
    dialog.className='stock-lightbox';
    dialog.innerHTML='<header><strong></strong><button class="btn">Close</button></header><div><img></div><footer><button class="btn">Previous</button><button class="btn">Zoom in</button><button class="btn">Next</button></footer>';
    const image=dialog.querySelector('img');
    const [close,prev,zoom,next]=dialog.querySelectorAll('button');
    function display(i){
      index=(i+entry.photos)%entry.photos;
      dialog.querySelector('strong').textContent=image.alt=label(index);
      image.src=src(index);
      image.classList.remove('large');
      zoom.textContent='Zoom in';
      image.parentElement.scrollTo(0,0);
    }
    image.onerror=()=>{image.alt='Unavailable. Close and reload submissions.'};
    close.onclick=()=>dialog.close();
    prev.onclick=()=>display(index-1);
    next.onclick=()=>display(index+1);
    prev.disabled=next.disabled=entry.photos===1;
    zoom.onclick=image.onclick=()=>{zoom.textContent=image.classList.toggle('large')?'Zoom out':'Zoom in'};
    dialog.onkeydown=e=>{
      if(e.key==='ArrowLeft') prev.click();
      if(e.key==='ArrowRight') next.click();
    };
    let start;
    image.ontouchstart=e=>{start=e.touches.length===1?e.touches[0]:null};
    image.ontouchend=e=>{
      if(!start||image.classList.contains('large')) return;
      const dx=e.changedTouches[0].clientX-start.clientX;
      if(Math.abs(dx)>55 && Math.abs(dx)>Math.abs(e.changedTouches[0].clientY-start.clientY)) (dx>0?prev:next).click();
    };
    dialog.onclose=()=>dialog.remove();
    grid.append(dialog);
    display(index);
    dialog.showModal();
  }
  for(let i=0;i<entry.photos;i++){
    const button=document.createElement('button');
    button.type='button';
    const image=new Image();
    image.loading='lazy';
    image.alt=label(i);
    image.src=src(i);
    image.onerror=()=>{button.textContent='Reload submissions'};
    button.append(image,String(i+1));
    button.onclick=()=>open(i);
    grid.append(button);
  }
  return grid;
}
