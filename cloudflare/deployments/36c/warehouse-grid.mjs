import {memoryCopy} from './warehouse-gallery.mjs';
import { parseWarehouseCount, startWarehouseReader } from './duel-calculator-ocr.mjs';

const gridColor = [194,185,176];
const matchSize = 40;
const speedup = key => key.endsWith('-minutes');
const heroFragment = key => /^(?:orange|purple|blue)-fragments$/.test(key);
const portraitFamily = (key,file) => heroFragment(key) ||
  (key==='exclusive-fragments' && /^UIarms_fragment_\d+\.png$/.test(file));
const heroPortrait = file => /^(?:hero_fragment_|UIarms_fragment_)\d+\.png$/.test(file);
const equipmentMaterials = new Set(['power-cores','forging-stones','enhancement-alloys','pulse-modules']);
const speedupTemplate = icon => icon.keys.some(speedup) || /speedup/i.test(icon.label);
const median = values => values.sort((a,b) => a-b)[Math.floor(values.length/2)];

function canvas(width,height) {
  if (typeof document==='undefined') return new OffscreenCanvas(width,height);
  const result = document.createElement('canvas');
  result.width = width;
  result.height = height;
  return result;
}

// Track the colored rectangles separated by the warehouse panel's neutral gutters.
export function warehouseTiles(image,partial=[]) {
  const { width, height } = image;
  const pixels = image.getContext('2d',{willReadFrequently:true}).getImageData(0,0,width,height).data;
  const runs = [];
  const step = Math.max(1,Math.round(width/400));
  const left = Math.round(width*.025), right = Math.round(width*.975);
  for (let y=0; y<height; y+=step) {
    let first = -1;
    let last = -1;
    for (let x=left; x<=right; x++) {
      const at = (y*width+x)*4;
      const foreground = x<right && (Math.abs(pixels[at]-gridColor[0])>19 ||
        Math.abs(pixels[at+1]-gridColor[1])>19 || Math.abs(pixels[at+2]-gridColor[2])>19);
      if (foreground) {
        if (first<0) first=x;
        last=x;
      }
      if (first<0 || (x-last<=width*.007 && x<right)) continue;
      const span = last-first+1;
      if (span>=width*.17 && span<=width*.225) {
        const track = runs.find(row => y-row.lastY<=step*5 && Math.abs(row.start-first)<width*.019);
        if (track) {
          track.x.push(first);
          track.width.push(span);
          track.lastY=y;
        } else {
          runs.push({ start:first,x:[first],width:[span],y,lastY:y });
        }
      }
      first=-1;
    }
  }
  const seeds=runs.flatMap(track => {
    const size = median(track.width);
    const height = track.lastY-track.y+step;
    return height>=size*.88 && height<=size*1.12 && track.width.length*step>=size*.78
      ? [{ x:median(track.x), y:track.y, size }] : [];
  });
  if (!seeds.length) return [];
  const columns=Array.from({ length:4 },(_,i) => seeds.filter(tile =>
    Math.abs((tile.x+tile.size/2)/width-(.15+.235*i))<.10).map(tile=>tile.x));
  const size=median(seeds.map(tile=>tile.size));
  const measured=columns.map(values=>values.length ? median(values) : null);
  const spacing=measured.slice(1).flatMap((x,i) => x!=null && measured[i]!=null ? [x-measured[i]] : []);
  const pitch=spacing.length ? median(spacing) : width*.235;
  const offset=median(measured.flatMap((value,index) => value==null ? [] : [value-pitch*index]));
  const anchor=Math.min(...seeds.map(tile=>tile.y));
  const phase=median(seeds.map(tile=>tile.y-Math.round((tile.y-anchor)/pitch)*pitch));
  const background=(x,y) => {
    if (y<0 || y>=height || x<0 || x>=width) return false;
    const at=(Math.round(y)*width+Math.round(x))*4;
    return gridColor.every((color,i)=>Math.abs(pixels[at+i]-color)<=19);
  };
  const tiles=[];
  // A high-contrast icon can interrupt the colored runs in the first row.
  for (let y=phase-Math.floor(phase/pitch)*pitch; y+size<height; y+=pitch) {
    for (let i=0;i<4;i++) {
      const x=measured[i] ?? Math.round(offset+pitch*i);
      const center=y+size*.50;
      const gutter=i===3 ? x-(pitch-size)*.5 : x+size+(pitch-size)*.5;
      if (![center-size*.28,center,center+size*.28].every(row=>background(gutter,row))) continue;
      const corners=[.08,.92].flatMap(dx=>[.08,.92].map(dy=>background(x+size*dx,y+size*dy)));
      if (corners.filter(value=>!value).length<3) continue;
      let top=Math.round(y), edge=-1;
      for (let row=Math.max(3,top-Math.round(size*.08)); row<=y+size*.08; row++) {
        const strength=[.10,.22,.38,.62,.78,.90].filter(fraction =>
          background(x+fraction*size,row-3) && !background(x+fraction*size,row+2)).length;
        if (strength>edge) {
          edge=strength;
          top=row;
        }
      }
      // Require both horizontal edges against the panel. Scrolling can leave
      // the first or last row visible without its icon or quantity being whole.
      const bottomEdge=Array.from({ length:Math.round(size*.1)+1 },(_,j)=>
        Math.round(top+size*.95)+j).some(row=>[.10,.22,.38,.62,.78,.90].filter(fraction =>
          !background(x+fraction*size,row-3) && background(x+fraction*size,row+2)).length>=4);
      // The lighter surround outside the scroll panel can resemble a tile edge.
      // Require the gutter to stay inside the panel at both ends of the tile.
      const panelPixel=row => {
        const at=(Math.round(row)*width+Math.round(gutter))*4;
        return gridColor.every((color,i)=>Math.abs(pixels[at+i]-color)<=12);
      };
      if (edge>=4 && bottomEdge && [top+size*.03,top+size*.81,top+size*.96].every(panelPixel)) {
        tiles.push({ x,y:top,size,column:i });
      } else if(bottomEdge && y<pitch && [.18,.52,.92].every(d=>panelPixel(y+size*d))){
        partial.push({x,y:Math.round(y+size*.015),size,column:i});
      }
    }
  }
  return tiles;
}

// Only flag a gap bracketed by two visible tiles. Empty trailing slots,
// cropped rows and neutral panel space should not create inventory.
function interiorGaps(image,tiles) {
  const gaps=[];
  const context=image.getContext('2d');
  for (const left of tiles) {
    if (left.column>1) continue;
    const {size,y,column}=left;
    const sameRow=tile=>Math.abs(tile.y-y)<size*.10;
    const right=tiles.find(t=>t.column===column+2 && sameRow(t));
    if (!right || tiles.some(t=>t.column===column+1 && sameRow(t))) continue;
    const x=Math.round((left.x+right.x)/2);
    const occupied=[.09,.91].flatMap(dx=>[.09,.91].map(dy=>{
      const pixel=context.getImageData(Math.round(x+size*dx),Math.round(y+size*dy),1,1).data;
      return gridColor.some((v,i)=>Math.abs(pixel[i]-v)>25);
    }));
    if (occupied.filter(Boolean).length>=3) gaps.push({x,y,size,column:column+1});
  }
  return gaps;
}

// Full-width captures have the pale warehouse frame at both edges.
// Retain their calibrated OCR scale and tab coordinates.
function fullWidthPanel(bitmap) {
  const sample=canvas(2,3).getContext('2d',{willReadFrequently:true});
  let hits=0;
  for (let i=0;i<3;i++) {
    for (const side of [0,1]) {
      sample.drawImage(bitmap,side*(bitmap.width-1),Math.floor(bitmap.height*(.35+i*.15)),1,1,side,i,1,1);
      const [r,g,b]=sample.getImageData(side,i,1,1).data;
      if (Math.abs(r-219)<18 && Math.abs(g-215)<18 && Math.abs(b-209)<18) hits++;
    }
  }
  return hits>=5;
}

export function selectedWarehouseTab(image,firstTile,fullWidth) {
  // Anchor the tab strip to the measured four-column grid, ignoring desktop margins.
  const firstTileY=firstTile.y;
  const panelWidth=firstTile.size*4.96;
  const origin=firstTile.x-panelWidth*(.045+.236*firstTile.column);
  const { width }=image;
  if (firstTileY<=width*.055) return '';
  const { data }=image.getContext('2d',{willReadFrequently:true}).getImageData(0,0,width,firstTileY);
  const tabNames=['items','hero','equipment','resources','speedup'];
  let previous=-1;
  let streak=0;
  // Look upwards from the inventory. The raised edge spans almost a
  // whole tab, with a dark strip over its four neighbours. Titles,
  // translated labels and notifications are irrelevant to that geometry.
  for (let y=firstTileY-1;y>=0;y--) {
    const shades=tabNames.map((_,i)=> {
      // A bright letter in the warehouse title can mimic a selected tab.
      // Require a broad strip of light background across the raised tab.
      const left=fullWidth ? width*(.035+.198*i) : origin+panelWidth*(.05+.196*i);
      let light=0,dark=0;
      for (let sample=0;sample<9;sample++) {
        const offset=.015*sample;
        const at=(y*width+Math.round(left+offset*panelWidth))*4;
        if (data[at]>192 && data[at+1]>185 && data[at+2]>176) light++;
        if (data[at]<85 && data[at+1]<75 && data[at+2]<65) dark++;
      }
      return {light:light>=7,dark:dark>=7};
    });
    const selected=shades.findIndex(shade=>shade.light);
    const unique=selected>=0 && shades.filter(shade=>shade.dark).length===4 ? selected : -1;
    streak=unique>=0 && unique===previous ? streak+1 : 0;
    if (streak>=Math.ceil(width*.003)) return tabNames[unique];
    previous=unique;
  }
  return '';
}

let templateCache;
const iconShapes=[.65,.73,.81,.89,.96];

function samplesFor(icon, context, stamp) {
  const { width,height }=icon;
  const data=context.getImageData(0,0,width,height).data;
  let left=width, top=height, right=0, bottom=0;
  for (let y=0;y<height;y++) {
    for (let x=0;x<width;x++) {
      if (data[(y*width+x)*4+3]<180) continue;
      left=Math.min(left,x); right=Math.max(right,x);
      top=Math.min(top,y); bottom=Math.max(bottom,y);
    }
  }
  const trimmedWidth=right-left+1, trimmedHeight=bottom-top+1;
  return iconShapes.map(span => {
    const scale=span*matchSize/Math.max(trimmedWidth,trimmedHeight);
    const w=trimmedWidth*scale, h=trimmedHeight*scale;
    stamp.clearRect(0,0,matchSize,matchSize);
    stamp.drawImage(icon,left,top,trimmedWidth,trimmedHeight,(matchSize-w)/2,(matchSize-h)/2,w,h);
    const { data }=stamp.getImageData(0,0,matchSize,matchSize);
    const dense=[], sparse=[];
    for (let y=7;y<30;y++) {
      for (let x=3;x<matchSize-3;x++) {
        const at=(y*matchSize+x)*4;
        if (data[at+3]<220) continue;
        const pixel=[at,data[at],data[at+1],data[at+2]];
        dense.push(...pixel);
        if (x%3===0 && y%3===0) sparse.push(...pixel);
      }
    }
    return { dense:new Uint16Array(dense),sparse:new Uint16Array(sparse) };
  });
}

async function templates() {
  if (templateCache) return templateCache;
  const asset = new URL('./warehouse-reference.json',import.meta.url);
  const response=await fetch(asset);
  if (!response.ok) throw new Error('Warehouse reference unavailable.');
  const { size,columns,entries }=await response.json();
  const atlasResponse=await fetch(new URL('./warehouse-reference.webp',import.meta.url));
  if (!atlasResponse.ok) throw new Error('Warehouse reference image unavailable.');
  const atlas=await readImage(await atlasResponse.blob());
  const icon=canvas(size,size);
  const context=icon.getContext('2d',{willReadFrequently:true});
  const stamp=canvas(matchSize,matchSize).getContext('2d',{willReadFrequently:true});
  const reference=entries.map(([file,keys,label],index) => {
    context.clearRect(0,0,size,size);
    context.drawImage(atlas,index%columns*size,Math.floor(index/columns)*size,size,size,0,0,size,size);
    return { file,keys,label,scales:samplesFor(icon,context,stamp) };
  });
  atlas.close?.();
  templateCache=reference;
  return reference;
}

const coarseOffsets=[-3,0,3].flatMap(y=>[-2,0,2].map(x=>(y*matchSize+x)*4));
const exactOffsets=[-4,-2,0,2,4].flatMap(y=>[-3,0,3].map(x=>(y*matchSize+x)*4));
const fineOffsets=Array.from({length:11},(_,i)=>i-5).flatMap(y=>
  Array.from({length:9},(_,i)=>(y*matchSize+i-4)*4));

function score(pixels,icon,coarse) {
  const offsets=coarse ? coarseOffsets : exactOffsets;
  let best=Infinity;
  for (let scale=0;scale<icon.scales.length;scale+=coarse ? 2 : 1) {
    const sample=coarse ? icon.scales[scale].sparse : icon.scales[scale].dense;
    if (!sample.length) continue;
    for (const offset of offsets) {
      let error=0;
      const cutoff=best*3*sample.length/4;
      for (let i=0;i<sample.length;i+=4) {
        const at=sample[i]+offset;
        const r=pixels[at]-sample[i+1], g=pixels[at+1]-sample[i+2], b=pixels[at+2]-sample[i+3];
        error+=r*r+g*g+b*b;
        if (error>=cutoff) break;
      }
      best=Math.min(best,error*4/(3*sample.length));
    }
  }
  return Math.sqrt(best);
}

// Shift by single pixels and ignore the duration and
// count bands. Require a clear winner across the supplied templates.
function confirmArtwork(pixels,icons,limit,gap) {
  let winner,first=Infinity,second=Infinity;
  for (const icon of icons) {
    let best=Infinity;
    for (const {dense} of icon.scales) {
      for (const offset of fineOffsets) {
        let error=0,n=0;
        for (let i=0;i<dense.length;i+=4) {
          const at=dense[i]+offset;
          if (at<9*matchSize*4 || at>=30*matchSize*4) continue;
          const r=pixels[at]-dense[i+1],g=pixels[at+1]-dense[i+2],b=pixels[at+2]-dense[i+3];
          error+=r*r+g*g+b*b;
          n++;
        }
        if (n>60) best=Math.min(best,Math.sqrt(error/(3*n)));
      }
    }
    if(best<first) { second=first;first=best;winner=icon.file; }
    else second=Math.min(second,best);
  }
  return first<=limit && second-first>=gap ? winner : null;
}

// Equipped gear shows gold sockets along the bottom left instead of a
// stack count. Check the actual strip, not the tile's position in the grid.
function gearSockets(image,tile) {
  const pixels=labelPixels(image,tile,[.06,.76,.52,.16],26,8).data;
  let gold=0;
  for (let i=0;i<pixels.length;i+=4) {
    if (pixels[i]>228 && pixels[i+1]>191 && pixels[i+2]<97) gold++;
  }
  return gold>=10;
}

function match(image,tile,icons,patch) {
  patch.drawImage(image,tile.x,tile.y,tile.size,tile.size,0,0,matchSize,matchSize);
  const pixels=patch.getImageData(0,0,matchSize,matchSize).data;
  return classifyPixels(pixels,icons);
}

function classifyPixels(pixels,icons,refine=false) {
  const coarse=icons.map(icon => ({ icon,error:score(pixels,icon,true) })).sort((a,b)=>a.error-b.error);
  const shortlist=[
    ...coarse.filter(({icon})=>icon.keys.length).slice(0,16),
    ...coarse.filter(({icon})=>!icon.keys.length).slice(0,20)
  ];
  const matches=shortlist.map(({icon:{file,keys,label,...icon}}) =>
    ({ file,keys,label,error:score(pixels,icon,false) })).sort((a,b)=>a.error-b.error);
  // A red crystal can look like a generic frame or another red reward.
  // Compare the central artwork with BOTH scoring and excluded runners-up.
  if (refine) {
    const winner=confirmArtwork(pixels,shortlist.map(row=>row.icon),38,10);
    return winner ? matches.find(row=>row.file===winner) : null;
  }
  const best=matches.find(row=>row.keys.length);
  const excluded=matches.find(row=>!row.keys.length);
  const competitor=matches.find(other => other.keys.length && !other.keys.some(key => best.keys.includes(key)));
  const outOfScope=excluded && excluded.error<45 && excluded.error+5<best.error;
  return { ...best,scoringMargin:(competitor?.error ?? Infinity)-best.error,margin:Math.min(competitor?.error ?? Infinity,excluded?.error ?? Infinity)-best.error,
           excluded:outOfScope ? excluded.label : '', reference:outOfScope ? excluded.file : best.file };
}

// The same metal artwork appears on different stock tiers. Keep the
// printed count intact until the import converts each tier to base units.
function alloyTier(key,frame) {
  if (key!=='enhancement-alloys') return null;
  return frame==='purple' || frame==='green' ? frame : 'unknown';
}

function purplePuzzleTabs(image,tile) {
  const pixels=labelPixels(image,tile,[0,0,1,1],40,40).data;
  return [[.23,.21],[.77,.21],[.22,.73]].every(([u,v])=>{
    let purple=0;
    for(let y=Math.round(v*40)-2;y<=Math.round(v*40)+2;y++){
      for(let x=Math.round(u*40)-2;x<=Math.round(u*40)+2;x++){
        const i=4*(y*40+x);
        const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
        if (b>145 && b>r+19 && r>g+15) purple++;
      }
    }
    return purple>=10;
  });
}

function tileFrame(image,tile) {
  const {x,y,size}=tile;
  const context=image.getContext('2d');
  const votes={};
  for (const [dx,dy] of [[.08,.17],[.08,.26],[.91,.13]]) {
    const [r,g,b]=context.getImageData(Math.round(x+dx*size),Math.round(y+dy*size),1,1).data;
    const color=r>g+15 && g>b+18 ? 'orange' : b>g+20 && g>r+12 ? 'blue' :
      b>r+12 && r>g+7 ? 'purple' : g>r+12 && g>b+12 ? 'green' :
      r>g+40 && r>b+40 ? 'red' : '';
    if (color && (votes[color]=(votes[color] ?? 0)+1)===2) return color;
  }
  return '';
}

// The solid gold lower rim is shared by universal and hero-specific weapons.
// Puzzle pieces have gaps along this path, even with the same portrait.
function weaponRim(image,{x,y,size}) {
  const ctx=image.getContext('2d');
  let hits=0;
  for (const [u,v] of [[.17,.65],[.25,.72],[.34,.79],[.42,.84],[.51,.80],[.60,.76]]) {
    const [r,g,b]=ctx.getImageData(Math.round(x+u*size),Math.round(y+v*size),1,1).data;
    if (r>223 && g>155 && r>b+50) hits++;
  }
  return hits>=5;
}

function ticketPrint(image,tile,tilt) {
  const crop=canvas(148,78);
  const ctx=crop.getContext('2d');
  ctx.translate(74,39);
  ctx.rotate(tilt);
  const span=260;
  ctx.drawImage(image,tile.x,tile.y,tile.size,tile.size,-span*.51,-span*.43,span,span);
  const imageData=ctx.getImageData(0,0,148,78);
  const pixels=imageData.data;
  let green=0;
  for (let i=0;i<pixels.length;i+=4) {
    const [r,g,b]=pixels.subarray(i,i+3);
    if (g>r+12 && g>b+12) green++;
    const ink=Math.min(pixels[i],pixels[i+1],pixels[i+2])>178 &&
      Math.max(pixels[i],pixels[i+1],pixels[i+2])-Math.min(pixels[i],pixels[i+1],pixels[i+2])<48;
    pixels[i]=pixels[i+1]=pixels[i+2]=ink ? 0 : 255;
    pixels[i+3]=255;
  }
  ctx.resetTransform();
  ctx.putImageData(imageData,0,0);
  return {crop,green:green/(148*78)};
}

// Canvas filtering of fractional crops varies across engines. For a disputed
// label, sample sRGB pixel centres explicitly with the same bilinear weights.
// Read only the label plus its one-pixel interpolation margin.
function labelPixels(image,tile,region,width,height) {
  const [x,y,w,h]=region;
  const left=tile.x+x*tile.size, top=tile.y+y*tile.size;
  const dx=w*tile.size/width, dy=h*tile.size/height;
  const x0=Math.floor(left)-1, y0=Math.floor(top)-1;
  const stride=Math.ceil(w*tile.size)+3;
  const context=image.getContext('2d');
  const src=context.getImageData(x0,y0,stride,Math.ceil(h*tile.size)+3).data;
  const output=context.createImageData(width,height);
  for (let row=0;row<height;row++) {
    const sy=top-y0+(row+.5)*dy-.5, iy=Math.floor(sy), fy=sy-iy;
    for (let col=0;col<width;col++) {
      const sx=left-x0+(col+.5)*dx-.5, ix=Math.floor(sx), fx=sx-ix;
      const a=(iy*stride+ix)*4, b=a+stride*4, dest=(row*width+col)*4;
      for (let c=0;c<3;c++) {
        const upper=src[a+c]*(1-fx)+src[a+4+c]*fx;
        const lower=src[b+c]*(1-fx)+src[b+4+c]*fx;
        output.data[dest+c]=Math.round(upper*(1-fy)+lower*fy);
      }
      output.data[dest+3]=255;
    }
  }
  return output;
}

function textCrop(image,tile,topLabel,threshold,outlined,region) {
  const crop=canvas(256,88);
  const ctx=crop.getContext('2d');
  ctx.fillStyle='white';
  ctx.fillRect(0,0,256,88);
  const [x,y,w,h] = region ?? (topLabel ? [.21,.050,.58,.22] : [.32,.708,.65,.25]);
  if (!tile.normalized) ctx.drawImage(image,tile.x+x*tile.size,tile.y+y*tile.size,w*tile.size,h*tile.size,12,10,232,68);
  const pixels=tile.normalized ? labelPixels(image,tile,[x,y,w,h],232,68) : ctx.getImageData(12,10,232,68);
  const original=pixels.data.slice();
  for (let i=0;i<pixels.data.length;i+=4) {
    const r=original[i], g=original[i+1], b=original[i+2];
    const light=Math.min(r,g,b)>=threshold && Math.max(r,g,b)-Math.min(r,g,b)<45;
    const x=i/4%232, y=Math.floor(i/4/232);
    const hasOutline = !outlined || [[-6,0],[6,0],[0,-6],[0,6],[-4,-4],[4,-4],[-4,4],[4,4]]
      .some(([dx,dy]) => {
        if (x+dx<0 || x+dx>=232 || y+dy<0 || y+dy>=68) return false;
        const at=((y+dy)*232+x+dx)*4;
        return Math.max(original[at],original[at+1],original[at+2])<75;
      });
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=light && hasOutline ? 0 : 255;
  }
  ctx.putImageData(pixels,12,10);
  return crop;
}

function smallTextCrop(image,tile,topLabel,mode) {
  const [x,y,width,height]=topLabel ? [.23,.065,.54,.20] : [.30,.722,.67,.23];
  const inkHeight=92;
  const inkWidth=Math.round(inkHeight*width/height);
  const border=16;
  const crop=canvas(inkWidth+border*2,inkHeight+border*2);
  const context=crop.getContext('2d');
  context.fillStyle='white';
  context.fillRect(0,0,crop.width,crop.height);
  context.imageSmoothingQuality='high';
  if (!tile.normalized) context.drawImage(image,tile.x+x*tile.size,tile.y+y*tile.size,
    width*tile.size,height*tile.size,border,border,inkWidth,inkHeight);
  const pixels=tile.normalized ? labelPixels(image,tile,[x,y,width,height],inkWidth,inkHeight)
    : context.getImageData(border,border,inkWidth,inkHeight);
  const luminance=new Uint8Array(inkWidth*inkHeight);
  const chroma=new Uint8Array(luminance.length);
  for (let at=0;at<luminance.length;at++) {
    const [r,g,b]=pixels.data.subarray(at*4,at*4+3);
    luminance[at]=Math.round(.299*r+.587*g+.114*b);
    chroma[at]=Math.max(r,g,b)-Math.min(r,g,b);
  }
  for (let row=0;row<inkHeight;row++) {
    for (let col=0;col<inkWidth;col++) {
      const at=row*inkWidth+col;
      let shade=luminance[at];
      if (mode!=='contrast') {
        const radius=11;
        const left=Math.max(0,col-radius), right=Math.min(inkWidth-1,col+radius);
        const above=Math.max(0,row-radius), below=Math.min(inkHeight-1,row+radius);
        const edge=Math.min(luminance[row*inkWidth+left],luminance[row*inkWidth+right],
          luminance[above*inkWidth+col],luminance[below*inkWidth+col]);
        shade=shade>=175 && chroma[at]<55 && edge<115 ? 255 : 0;
      } else {
        shade=Math.max(0,Math.min(255,(shade-132)*2.9));
      }
      pixels.data[at*4]=pixels.data[at*4+1]=pixels.data[at*4+2]=255-shade;
    }
  }
  if (mode==='glyphs') trimAboveBaseline(pixels.data,inkWidth,inkHeight);
  context.putImageData(pixels,border,border);
  return crop;
}

// Keep glyphs and punctuation that reach the quantity label's baseline.
function trimAboveBaseline(pixels,width,height) {
  const visited=new Uint8Array(width*height);
  for (let start=0;start<visited.length;start++) {
    if (visited[start] || pixels[start*4]>=128) continue;
    const group=[start];
    visited[start]=1;
    let bottom=0;
    for (let index=0;index<group.length;index++) {
      const at=group[index];
      const row=Math.floor(at/width), col=at%width;
      bottom=Math.max(bottom,row);
      for (const next of [col ? at-1 : -1,col+1<width ? at+1 : -1,at-width,at+width]) {
        if (next<0 || next>=visited.length || visited[next] || pixels[next*4]>=128) continue;
        visited[next]=1;
        group.push(next);
      }
    }
    if (bottom<height*.66 || group.length<8) {
      for (const at of group) pixels.fill(255,at*4,at*4+4);
    }
  }
}

// Majority masks from the verified 17 speedup tiles in the Dec 18 PC scan.
// Each digit has 18 rows of 12 bits, least significant bit at the left.
const digitMasks=[
  [504,2046,2046,3999,3855,3855,3855,3855,3855,3855,3855,3855,3855,3855,3999,2046,2046,240],
  [4064,4092,4095,4095,4064,4064,4064,4064,4064,4064,4064,4064,4064,4064,4064,4064,4064,4064],
  [504,2044,2046,3998,3871,3855,3968,1920,1984,992,496,248,120,124,30,2047,2047,2047],
  [504,2046,2046,3855,3855,3840,3840,2016,992,2016,3968,3840,3855,3855,3871,2046,2046,240],
  [992,1008,1008,1008,1016,984,988,972,974,974,967,4095,4095,4095,960,960,960,960],
  [2046,2047,2047,15,15,239,1023,2047,3983,3855,3840,3840,3840,3855,3855,2046,2046,240],
  [504,2046,1982,3871,15,15,15,1023,2047,3999,3855,3855,3855,3855,3871,2046,2044,240],
  [4095,4095,4032,4032,1984,1984,960,960,992,992,496,496,504,248,252,124,124,60],
  [504,2046,1950,1950,1934,1950,1950,2046,508,2046,1950,3855,3855,3855,1935,2046,1022,240],
  [504,2046,1950,1951,3855,3855,3855,3999,4094,4094,4088,3840,3840,3982,3998,2046,2046,240]
];

function templateDigits(crop,compact=false,verify=false,requireMillions=false) {
  const {width,height}=crop;
  const data=crop.getContext('2d').getImageData(0,0,width,height).data;
  if(compact||verify)trimAboveBaseline(data,width,height);
  const ink=(x,y)=>data[4*(y*width+x)]===0;
  const runs=[];
  for(let x=0;x<width;x++){
    let top=height,bottom=-1,n=0;
    for(let y=0;y<height;y++) if(ink(x,y)){top=Math.min(y,top);bottom=y;n++;}
    if(n<3) continue;
    const last=runs.at(-1);
    if(!last || x!==last.end) runs.push({x,end:x+1,top,bottom});
    else {last.end++;last.top=Math.min(top,last.top);last.bottom=Math.max(bottom,last.bottom);}
  }
  if(compact){
    const suffix=runs.pop();
    if(!suffix || suffix.bottom-suffix.top<33 || suffix.end-suffix.x<15)return;
    if (requireMillions) {
      // A printed M has two vertical legs and a notch between the two upper strokes.
      // The decimal must be a small baseline mark, not a clipped digit.
      const {x,end,top,bottom}=suffix;
      const w=end-x,h=bottom-top;
      const mark=runs.at(-2);
      if (!mark || mark.top<top+.72*h || mark.bottom<bottom-4 ||
          runs[0].top<8 || end>=244 || w<h*.74 || w>h*1.15) return;
      for (const dy of [.3,.75,.85]) {
        const y=top+Math.floor(h*dy);
        if (!ink(x+Math.floor(w*.12),y) || !ink(x+Math.floor(w*.88),y)) return;
        if (ink(x+Math.floor(w*.5),y)!==(dy!==.3)) return;
      }
    }
    while(runs.length && runs[0].top<8)runs.shift();
  }
  let text='';
  for(const {x,end,top,bottom} of runs){
    const w=end-x,h=bottom-top+1;
    if(top>50 && h<23 && w<18){text+=',';continue;}
    if(x<=12 || h<33 || h>58 || w<10 || w>38 || bottom<59 || bottom>77) return;
    const errors=digitMasks.map(()=>0);
    for(let r=0;r<18;r++) for(let c=0;c<12;c++){
      const bit=Number(ink(x+Math.floor((c+.5)*w/12),top+Math.floor((r+.5)*h/18)));
      digitMasks.forEach((mask,i)=>errors[i]+=bit^((mask[r]>>c)&1));
    }
    const [best,next]=[...errors].sort((a,b)=>a-b);
    if(best>(compact?52:36) || next-best<(verify?6:compact?7:12)) return;
    text+=errors.indexOf(best);
  }
  if(compact)return /^\d{1,3},\d{1,2}$/.test(text)?text.replace(',','.'):undefined;
  if(/^[1-9]\d{0,2}(,\d{3})*$/.test(text)) return Number(text.replaceAll(',',''));
}

// Require the same complete number at two contrasts. Never fabricate a
// correction from a template alone or reinterpret abbreviated quantities.
function verifyDigits(image,tile,result,observed) {
  if(!result.value || result.value.approximate || observed.some(v=>v.approximate && v.count>0)) return result;
  const count=result.value.count;
  // Tesseract can repeat the same mistake on every pass. Cross-check
  // complete labels against the game font even when OCR is unanimous.
  if(count>0 && tile.size>=150){
    const values=[170,185,195,205,210].map(threshold=>templateDigits(
      textCrop(image,{...tile,normalized:true},false,threshold,false),false,true)).filter(Boolean);
    const original=String(count),suggestion=String(values[0]);
    // A 5 has a flat cap, a left stem above the waist and a right stem
    // below it. Two adjacent 5s can both look like 9s. For a second
    // correction require two OCR votes for the entire proposed number.
    if (original.length>=2 && suggestion.startsWith('5') && suggestion.length===original.length &&
        values.length>=4 && values.every(value=>value===values[0])) {
      const firstOnly=/^[29]/.test(original) && original.slice(1)===suggestion.slice(1);
      const pair=/^[259][29][0-9]{2}$/.test(original) && suggestion.startsWith('55') &&
        original.slice(2)===suggestion.slice(2);
      if (firstOnly || pair) {
        // A strict crop may reject a blurred digit. Require two complete
        // readings and veto any different number or contradictory shape.
        let confirmations=0;
        const consistent=[170,185,195,210].every(t=>{
          const crop=textCrop(image,tile,false,t,false);
          const native=templateDigits(crop);
          if (native==null) return true;
          confirmations++;
          return native===values[0] && leadingFive(crop,original.length,pair ? 2 : 1);
        });
        if (consistent && confirmations>=2) {
          const votes=observed.filter(v=>v.count===values[0]).length;
          return {value:{count:values[0],approximate:false},agreed:!pair || votes>=2};
        }
        return {...result,agreed:false,conflict:true};
      }
    }
    if(values.length>=3 && new Set(values).size===1 && values[0]!==count){
      const repeat=suggestion.length===original.length+1 && [...suggestion].some((v,i)=>
        i>0 && suggestion[i-1]===v && suggestion.slice(0,i)+suggestion.slice(i+1)===original);
      const leading=original.slice(1)===suggestion.slice(1) && [original[0],suggestion[0]].sort().join('')==='17';
      if(repeat||leading)return {value:{count:values[0],approximate:false},agreed:false,conflict:true};
      // A stable competing full number is meaningful even for unfamiliar
      // digit pairs. Never allow the default path to auto-accept it.
      if(values.length>=4 && observed.filter(v=>v.count===values[0]).length<2)
        return {...result,agreed:false,conflict:true};
    }
  }
  const visual=templateDigits(textCrop(image,tile,false,180,false));
  if(!visual || visual!==templateDigits(textCrop(image,tile,false,210,false))) return result;
  if(visual===count){
    if(!result.agreed && observed.filter(v=>v.count===count).length>=2) return {...result,agreed:true};
    return result;
  }
  const a=String(count),b=String(visual);
  const changed=[...a].findIndex((d,i)=>d!==b[i]);
  const pair=a.length===b.length && a.slice(changed+1)===b.slice(changed+1) &&
    ['38','68','17','59'].includes([a[changed],b[changed]].sort().join(''));
  const clipped=b.length>a.length && b.endsWith(a);
  if(!pair && !clipped) return {...result,agreed:false,conflict:true};
  const votes=observed.filter(v=>v.count===visual);
  if(votes.length>=2) return {value:votes[0],agreed:true};
  return {...result,agreed:false};
}

// A 5 has a flat top, an open upper right and an open lower left.
// A 9 has an enclosed upper loop. Check ink directly, independently of OCR.
function leadingFive(crop,digits=4,required=1) {
  const {width,height}=crop;
  const pixels=crop.getContext('2d').getImageData(0,0,width,height).data;
  const ink=(x,y)=>pixels[4*(y*width+x)]===0;
  const runs=[];
  for(let x=0;x<width;x++){
    let top=height,bottom=-1,count=0;
    for(let y=0;y<height;y++) if(ink(x,y)){
      top=Math.min(top,y);
      bottom=y;
      count++;
    }
    if(count<4) continue;
    const last=runs.at(-1);
    if(!last || x>last.right+1) runs.push({left:x,right:x,top,bottom});
    else {
      last.right=x;
      last.top=Math.min(last.top,top);
      last.bottom=Math.max(last.bottom,bottom);
    }
  }
  const grouped=digits===4;
  if(runs.length!==digits+Number(grouped)) return false;
  const first=runs[0],comma=grouped ? runs[1] : null,suffix=runs.slice(grouped ? 2 : 1);
  const w=first.right-first.left+1,h=first.bottom-first.top+1;
  if(w<20 || h<35 || first.left<=12 || (comma && (comma.top<first.top+.62*h ||
      comma.right-comma.left>w*.55)) || suffix.some(r=>Math.abs(r.top-first.top)>4 ||
        Math.abs(r.bottom-first.bottom)>4)) return false;
  function hasFiveShape(glyph) {
    const w=glyph.right-glyph.left+1,h=glyph.bottom-glyph.top+1;
    if (w<20 || h<35) return false;
    function density(x1,x2,y1,y2){
      let black=0,total=0;
      for(let y=Math.floor(h*y1);y<h*y2;y++)
        for(let x=Math.floor(w*x1);x<w*x2;x++){
          if(ink(glyph.left+x,glyph.top+y)) black++;
          total++;
        }
      return black/total;
    }
    return density(.12,.88,.04,.12)>.85 && density(.06,.26,.21,.32)>.85 &&
      density(.63,.97,.21,.32)<.08 && density(.15,.79,.38,.44)>.75 &&
      density(.05,.37,.56,.65)<.1 && density(.76,.94,.56,.65)>.8;
  }
  return hasFiveShape(first) && (required===1 || hasFiveShape(suffix[0]));
}

async function readLabel(worker,image,tile,topLabel,parse) {
  // Keep the original consensus. A resampled label can corroborate a
  // tentative value, but must never silently substitute a different one.
  const first=await readLabelOnce(worker,image,tile,topLabel,parse);
  if(!topLabel && first.value?.approximate){
    // Two masks can suggest a decimal correction, never confirm it.
    const suffixes=first.suffixes;
    if(suffixes?.size===1){
      const samples=[155,175,195,210].map(t=>templateDigits(textCrop(image,{...tile,normalized:true},false,t,false),true)).filter(Boolean);
      if(samples.length>=2 && new Set(samples).size===1){
        const suggestion=parse(samples[0]+[...suffixes][0]);
        if(suggestion && suggestion.count!==first.value.count){
          return {value:suggestion,agreed:false,conflict:true};
        }
        if(suggestion && !first.agreed){
          // A decimal in front of a million suffix can disappear in OCR.
          // Auto-accept only a repeated full reading with independent votes
          // for the digits, decimal point and M at three contrasts.
          const verified=suffixes.has('M') && first.repeated &&
            [155,175,195].every(t=>
              templateDigits(textCrop(image,{...tile,normalized:true},false,t,false),true,false,true)===samples[0]);
          return {value:suggestion,agreed:verified};
        }
      }
    }
  }
  if (first.agreed || first.conflict) return first;
  const retry=await readLabelOnce(worker,image,{...tile,normalized:true},topLabel,parse);
  if (!retry.agreed && parse===duration && first.value && (!retry.value || retry.value===first.value)) {
    if(first.value===1 && oneMinuteLegend(image,tile))return {...first,agreed:true};
    // Require the same printed duration in three tight, high-confidence readings.
    for (const [threshold,region] of [[160,[.32,.055,.36,.19]],[185,[.29,.055,.42,.19]],[210,[.31,.05,.38,.20]]]) {
      const crop=textCrop(image,{...tile,normalized:true},true,threshold,false,region);
      const {data}=await worker.read(crop,'7','0123456789hHmMdD');
      if (data.confidence<70 || duration(data.text.replace(/\s/g,''))!==first.value) return first;
    }
    return {...first,agreed:true};
  }
  // A thousands separator can be mistaken for a decimal, dropping
  // the last group. Only restore it with a full OCR consensus and an
  // independent visual match including the comma at multiple contrasts.
  if (!topLabel && retry.agreed && first.value && !first.value.approximate &&
      !retry.value.approximate && first.value.count>0 && first.value.count<1000 &&
      Math.floor(retry.value.count/1000)===first.value.count && !first.suffixes?.size &&
      [170,190,210].every(t=>templateDigits(textCrop(image,{...tile,normalized:true},
        false,t,false),false,true)===retry.value.count)) {
    return retry;
  }
  if (!retry.agreed) return first;
  if (topLabel) return first.value==null || first.value===retry.value ? retry : first;
  return first.value?.count===retry.value?.count && first.value?.approximate===retry.value?.approximate
    ? retry : first;
}

async function readLabelOnce(worker,image,tile,topLabel,parse) {
  if(topLabel) return readPasses(worker,image,tile,true,parse);
  const observed=[],suffixes=new Set();
  const result=await readPasses(worker,image,tile,false,text=>{
    const value=parse(text);
    if(value?.approximate)suffixes.add(text.slice(-1).toUpperCase());
    if(value) observed.push(value);
    return value;
  });
  const checked=verifyDigits(image,tile,result,observed);
  checked.suffixes=suffixes;
  checked.repeated=!!checked.value &&
    observed.filter(v=>v.count===checked.value.count && v.approximate===checked.value.approximate).length>=(checked.value.approximate ? 3 : 2);
  return checked;
}

async function readPasses(worker,image,tile,topLabel,parse) {
  const whitelist=topLabel ? '0123456789LVlvhHmdD' : '0123456789,.KkMmBb';
  const passes=[
    ['7',()=>textCrop(image,tile,topLabel,191,true)],
    ['7',()=>textCrop(image,tile,topLabel,213,false)],
    ['7',()=>textCrop(image,tile,topLabel,178,false)]
  ];
  const small=tile.size<155;
  if (small) {
    passes.splice(1,0,['7',()=>smallTextCrop(image,tile,topLabel,topLabel ? 'outline' : 'glyphs')]);
    passes.push(['8',()=>smallTextCrop(image,tile,topLabel,'contrast')]);
  }
  const readings=new Map();
  const exactCounts=new Map();
  // On an integer quantity OCR sometimes reads a thousands comma as a period.
  // A period can corroborate a plain integer read, but cannot establish it.
  function recordCount(text,confidence) {
    if (topLabel || confidence<60) return;
    const alternate=/^\d{1,3}(?:\.\d{3})+$/.test(text);
    const value=parseTileCount(alternate ? text.replaceAll('.',',') : text);
    if (!value || value.approximate) return;
    const evidence=exactCounts.get(value.count) ?? {value,votes:0,exact:0};
    if (confidence>=70) evidence.votes++;
    if (!alternate) evidence.exact++;
    exactCounts.set(value.count,evidence);
  }
  for (const [mode,crop] of passes) {
    const { data }=await worker.read(crop(),mode,whitelist);
    const text=data.text.replace(/\s/g,'');
    recordCount(text,data.confidence);
    const value=parse(text);
    if (value == null) continue;
    const id=JSON.stringify(value);
    const reading=readings.get(id) ?? { value,votes:0,confidence:0 };
    reading.votes++;
    reading.confidence=Math.max(reading.confidence,data.confidence);
    readings.set(id,reading);
    const exactLargeCount=small && !topLabel && value.count>=1000 && !value.approximate;
    if (reading.votes>=(small ? 3 : 2) && readings.size===1 && (!exactLargeCount || reading.confidence>=84)) {
      return {value,agreed:true};
    }
  }
  const candidates=[...readings.values()].sort((a,b)=>b.votes-a.votes);
  if (!topLabel && !small && candidates.length===2) {
    const five=candidates.find(r=>/^5[0-9]{3}$/.test(String(r.value.count)));
    const nine=candidates.find(r=>r.value.count===five?.value.count+4000);
    // Rounded lettering can give several weak 9s alongside a clear 5.
    // Require the whole number and the leading stroke in both samplers.
    if (five && nine && five.confidence>=90 && nine.confidence<70 &&
        !five.value.approximate && !nine.value.approximate &&
        [false,true].every(normalized=>[175,210].every(t=>{
          const crop=textCrop(image,{...tile,normalized},false,t,false);
          return templateDigits(crop,false,true)===five.value.count && leadingFive(crop);
        }))) return {value:five.value,agreed:true};
    if(five && nine && five.confidence>=75 && nine.confidence>=70 &&
        !five.value.approximate && !nine.value.approximate &&
        [175,210].every(t=>leadingFive(textCrop(image,tile,false,t,false)))) {
      return {value:five.value,agreed:true};
    }
  }
  // Narrow crops can lose the leading digit of an abbreviated count.
  // Only accept a repeated wide reading already seen by the first pass.
  if (small && !topLabel && candidates.filter(c=>c.value.approximate).length>1) {
    const votes=new Map();
    for (const [left,threshold] of [[.45,225],[.48,170],[.49,190],[.50,210]]) {
      const {data}=await worker.read(textCrop(image,tile,false,threshold,false,[left,.72,.98-left,.23]),'7',whitelist);
      const value=parse(data.text.trim());
      if (!value?.approximate || data.confidence<70) continue;
      const id=JSON.stringify(value);
      votes.set(id,(votes.get(id) ?? 0)+1);
      if (votes.get(id)>=3 && readings.has(id)) return {value,agreed:true};
    }
    return {value:candidates[0].value,agreed:false};
  }
  if (topLabel) {
    const recovered=new Map();
    for (const region of [[.33,.068,.34,.18],[.36,.066,.30,.19]]) {
      const {data}=await worker.read(textCrop(image,tile,true,185,false,region),'7',whitelist);
      const value=parse(data.text.replace(/\s/g,''));
      if (value==null || data.confidence<65) continue;
      const id=JSON.stringify(value);
      if (recovered.has(id) || (readings.size===1 && readings.has(id))) return {value,agreed:true};
      recovered.set(id,value);
    }
  }
  if (topLabel && !small) {
    const votes=new Map();
    for (const [threshold,region] of [[170,[.35,.07,.31,.16]],[190,[.35,.07,.31,.16]],
        [170,[.28,.06,.44,.18]],[190,[.28,.06,.44,.18]],[210,[.28,.06,.44,.18]]]) {
      const {data}=await worker.read(textCrop(image,tile,true,threshold,false,region),'7',whitelist);
      const value=parse(data.text.replace(/\s/g,''));
      if (value==null) continue;
      votes.set(value,(votes.get(value) ?? 0)+1);
    }
    for (const [value,n] of votes) {
      if (n>=3 && votes.size===1 && readings.size<=1 && (!readings.size || readings.has(JSON.stringify(value))))
        return {value,agreed:true};
    }
  }
  if (!topLabel) {
    // Resolve conflicting reads using a lower crop and two right-aligned crops.
    // These avoid the icon artwork above and to the left of short quantities.
    const recovery=new Map();
    const crops=[
      [187,true,[.53,.727,.443,.21]],
      [183,false,[.59,.731,.382,.216]],
      [190,true,[.32,.741,.65,.198]],
      [187,false,[.58,.727,.39,.22]]
    ];
    for (const [threshold,outline,region] of crops) {
      const { data }=await worker.read(textCrop(image,tile,false,threshold,outline,region),'7',whitelist);
      const text=data.text.replace(/\s/g,'');
      recordCount(text,data.confidence);
      const value=parse(text);
      if (!value || data.confidence<65) continue;
      const id=JSON.stringify(value);
      const reading=recovery.get(id) ?? {value,votes:0};
      reading.votes++;
      recovery.set(id,reading);
    }
    const rankedCounts=()=>[...exactCounts.values()].sort((a,b)=>b.votes-a.votes);
    let [consensus,alternative]=rankedCounts();
    if (small && consensus?.exact && consensus.value.count>=1000 &&
        consensus.votes>=2 && consensus.votes>=(alternative?.votes ?? 0)+2 &&
        (consensus.votes<3 || consensus.exact<2)) {
      // Preserve the whole leading digit when narrow recovery crops only agree on a suffix.
      for (const [threshold,outline,region] of [
        [180,true,[.40,.73,.57,.216]], [205,false,[.41,.72,.56,.218]], [213,false,[.37,.72,.60,.222]]
      ]) {
        const {data}=await worker.read(textCrop(image,tile,false,threshold,outline,region),'7',whitelist);
        recordCount(data.text.replace(/\s/g,''),data.confidence);
      }
      [consensus,alternative]=rankedCounts();
    }
    const supported=consensus?.exact && consensus.votes>=2 && consensus.votes>=(alternative?.votes ?? 0)+2 &&
      !candidates.some(({value,votes})=>value.approximate && votes>=2);
    if (supported && consensus.votes>=3 && consensus.exact>=2) return {value:consensus.value,agreed:true};
    for (const [id,reading] of recovery) {
      const original=readings.get(id);
      const strongestAlternative=Math.max(0,...[...recovery.values()].filter(other=>other!==reading).map(other=>other.votes));
      const recoveryConsensus=reading.votes>=2 && reading.votes>strongestAlternative &&
        (strongestAlternative===0 || reading.votes+(original?.votes ?? 0)>=3);
      const possiblyClipped=candidates.some(candidate=>candidate.value.count>=1000 &&
        (candidate.votes>=2 || candidate.confidence>=90));
      if (recoveryConsensus && (original || !possiblyClipped) &&
          (!supported || reading.value.count===consensus.value.count)) {
        return {value:reading.value,agreed:true};
      }
    }
    if (!small && !supported) {
      // Retry the full number at different contrasts before trusting a
      // clipped suffix. Require three consistent, confident observations.
      for (const [threshold,region] of [[165,[.35,.72,.63,.23]],[205,[.38,.73,.60,.22]],[220,[.36,.72,.62,.23]]]) {
        const {data}=await worker.read(textCrop(image,tile,false,threshold,false,region),'7',whitelist);
        recordCount(data.text.replace(/\s/g,''),data.confidence);
      }
      const [first,next]=rankedCounts();
      if (first?.votes>=3 && first.exact>=2 && first.votes>=(next?.votes ?? 0)+2 &&
          !candidates.some(c=>c.value.approximate)) return {value:first.value,agreed:true};
    }
    // A tight crop can rescue short numbers beside a portrait. Only try
    // this when no longer read or leading white digit would be cropped.
    if (!small && [...exactCounts.keys()].every(n=>n<100) &&
        candidates.every(c=>!c.value.approximate && c.value.count<100)) {
      const {x,y,size}=tile;
      const band=image.getContext('2d').getImageData(x+.09*size,y+.78*size,.60*size,.12*size).data;
      let ink=0;
      for (let i=0;i<band.length;i+=4) if (Math.min(band[i],band[i+1],band[i+2])>210) ink++;
      if (ink<size*size*.001) {
        const votes=[];
        for (const [threshold,left] of [[170,.62],[190,.68],[210,.65]]) {
          const {data}=await worker.read(textCrop(image,tile,false,threshold,false,[left,.72,.98-left,.23]),'7',whitelist);
          const value=parse(data.text.trim());
          if (data.confidence>=70 && value && exactCounts.has(value.count)) votes.push(value.count);
        }
        if (votes.length===3 && new Set(votes).size===1)
          return {value:exactCounts.get(votes[0]).value,agreed:true};
      }
    }
    if (supported) return {value:consensus.value,agreed:false};
  }
  return { value:candidates[0]?.value ?? null,agreed:false };
}

// A compact count may use a decimal comma. Keep unscaled counts
// and ambiguous three-digit groups under the existing OCR voting rules.
export function parseTileCount(text) {
  return parseWarehouseCount(text.replace(/^(\d+),(\d{1,2}[kmbg])$/i,'$1.$2'));
}

// 1m reference sampled from the original Dec 18 speedups. Require both
// a matching legend and independent OCR. Never infer a duration by position.
function oneMinuteLegend(image,tile){
  const mask=[0,0,192,224,240,252,262070476,532668612,946987200,946921664,946921664,946921664,946921664,946921664,946921664,408993984,0,0,0,0];
  const pixels=labelPixels(image,tile,[.33,.045,.34,.25],46,30).data;
  let best=Infinity;
  for(let y=2;y<=9;y++)for(let x=4;x<=10;x++){
    let errors=0;
    for(let r=0;r<20;r++)for(let c=0;c<32;c++){
      const i=4*((y+r)*46+x+c);
      errors+=Number(Math.min(pixels[i],pixels[i+1],pixels[i+2])>165)^((mask[r]>>>c)&1);
    }
    best=Math.min(best,errors);
  }
  return best<=86;
}

function duration(text) {
  const value=/^(1|5|15|3|8|24|120)([mhd])$/i.exec(text);
  if (!value) return null;
  const minutes=Number(value[1])*({ m:1,h:60,d:1440 }[value[2].toLowerCase()]);
  return [1,5,15,60,180,480,1440,7200].includes(minutes) ? minutes : null;
}

async function readImage(file) {
  if (typeof createImageBitmap==='function') {
    try { return await createImageBitmap(file); }
    catch {
      // Some WebKit file-backed blobs fail to decode inside a worker.
      try { return await createImageBitmap(await memoryCopy(file)); }
      catch (error) { if (typeof document==='undefined') throw error; }
    }
  }
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    return image;
  } finally { URL.revokeObjectURL(url); }
}

function tileFingerprint(image,tile,context) {
  const { x,y,size }=tile;
  context.drawImage(image,x+size*.05,y+size*.05,size*.90,size*.90,0,0,20,20);
  return context.getImageData(0,0,20,20).data;
}

function sameTile(first,second,portrait=false,confirmedCount=false) {
  let total=0, quantity=0;
  for (let pixel=0;pixel<400;pixel++) {
    const at=pixel*4;
    const difference=Math.abs(first[at]-second[at])+Math.abs(first[at+1]-second[at+1])+
      Math.abs(first[at+2]-second[at+2]);
    total+=difference;
    if (pixel>=280 && pixel%20>=7) quantity+=difference;
  }
  return portrait ? total<=28000 && (quantity<=7600 || (confirmedCount && total<=21000)) : total<=5400 && quantity<=160;
}

// Keep the original colours and punctuation. OCR masks can erase a decimal.
async function countPreview(image,tile) {
  const crop=canvas(320,96);
  crop.getContext('2d').drawImage(image,tile.x+.01*tile.size,tile.y+.70*tile.size,
    .98*tile.size,.294*tile.size,0,0,crop.width,crop.height);
  return encodePreview(crop);
}

function encodePreview(preview) {
  const options={ type:'image/jpeg',quality:.82 };
  return typeof preview.convertToBlob==='function' ? preview.convertToBlob(options) :
    new Promise(resolve=>preview.toBlob(resolve,options.type,options.quality));
}

async function scan(files,onProgress,signal) {
  const [reference,reader]=await Promise.allSettled([templates(),startWarehouseReader()]);
  if (reader.status==='rejected') throw reader.reason;
  const worker=reader.value;
  if (reference.status==='rejected') { await worker.terminate(); throw reference.reason; }
  const icons=reference.value;
  const speedIcons=icons.filter(speedupTemplate);
  const patch=canvas(matchSize,matchSize).getContext('2d',{willReadFrequently:true});
  const fingerprint=canvas(20,20).getContext('2d',{willReadFrequently:true});
  const priorImages=[];
  const stock=new Map();
  const preview=canvas(96,96);
  const previewContext=preview.getContext('2d');
  const results=[];
  const missingScreenshots=[];
  const coverage={},recoveries=new Map();
  const dimensions=[];
  let tileCount=0;
  let ignoredGear=0;
  let duplicates=0;
  try {
    for (const [index,file] of files.entries()) {
      if (signal?.aborted) throw signal.reason;
      onProgress(index+1,files.length,file.name);
      let bitmap;
      try { bitmap=await readImage(file); }
      catch {
        throw new Error('Could not read screenshot '+(index+1)+' ('+file.name+'). Select the file again or remove it and retry.');
      }
      dimensions.push([bitmap.width,bitmap.height]);
      const fullWidth=fullWidthPanel(bitmap);
      const scale=Math.min(1,(fullWidth ? 900 : 1000)/bitmap.width,2400/bitmap.height);
      const image=canvas(Math.round(bitmap.width*scale),Math.round(bitmap.height*scale));
      image.getContext('2d',{willReadFrequently:true}).drawImage(bitmap,0,0,image.width,image.height);
      bitmap.close?.();
      const partial=[];
      const tiles=warehouseTiles(image,partial);
      tileCount+=tiles.length;
      if (!tiles.length) { missingScreenshots.push(file.name); image.width=1; continue; }
      let tab=selectedWarehouseTab(image,tiles[0],fullWidth);
      if (tab==='resources') { image.width=1; continue; }
      const directSpeedup=tab==='speedup';
      const pageIcons=directSpeedup ? speedIcons : icons;
      let matches=[];
      for (const [position,tile] of tiles.entries()) {
        if (signal?.aborted) throw signal.reason;
        if (position%4===0 && typeof document!=='undefined') await new Promise(resolve=>setTimeout(resolve,0));
        if(position%4===0) onProgress(index+1,files.length,file.name,position+1,tiles.length,'icons');
        matches.push(match(image,tile,pageIcons,patch));
      }
      // An obscured or cropped header can still be identified by a run of
      // strongly matched character fragments, independent of tab order.
      if (matches.filter(hit=>!hit.excluded && hit.error<=42 && hit.scoringMargin>=5 &&
          portraitFamily(hit.keys[0],hit.file)).length>=3) tab='hero';
      const equipmentPage=matches.filter(hit=>/^D\d+-/i.test(hit.excluded)).length>=3 &&
        matches.some(hit=>hit.error<=41 && hit.keys.some(key=>equipmentMaterials.has(key)));
      const speedMatches=matches.filter(hit=>/speedup/i.test(hit.excluded) ||
        (hit.error<57 && hit.keys.some(speedup)));
      const speedupPage=directSpeedup || speedMatches.length>=4 && speedMatches.length>=tiles.length*.60;
      if (speedupPage && !directSpeedup) {
        matches=tiles.map(tile=>match(image,tile,speedIcons,patch));
      }
      const section=speedupPage?'speedup':equipmentPage?'equipment':tab;
      if(section) coverage[section]=(coverage[section]||0)+1;
      const captured=[];
      const usedDuplicates=new Set();
      for (const [position,tile] of tiles.entries()) {
        if (signal?.aborted) throw signal.reason;
        onProgress(index+1,files.length,file.name,position+1,tiles.length,'counts');
        let candidate=matches[position];
        // Equipped items have no quantity. Do not run repeated number OCR on
        // their level, portrait and stars. Always keep possible materials.
        const equipped=tab==='equipment' && (candidate.excluded || candidate.error>59) && gearSockets(image,tile);
        if ((equipmentPage || equipped) && !candidate.keys.some(key=>equipmentMaterials.has(key))) {
          ignoredGear++;
          continue;
        }
        // The printed S4 mark distinguishes the ticket from similar gold avatar art.
        // Only check it when the ticket is already the best warehouse candidate.
        let verifiedTicket=false;
        let suggestedTicket=false;
        if (candidate.keys[0]==='season-4-recruits' && candidate.error<=60 &&
            (candidate.excluded || candidate.margin<2.5 || candidate.error>41) &&
            candidate.scoringMargin>=5 && tileFrame(image,tile)==='orange') {
          let votes=0;
          const angles=new Set();
          let otherSeason=false;
          for (const [angle,mode] of [[.37,'7'],[.48,'7'],[.37,'8'],[.42,'7'],[.42,'8']]) {
            const {crop,green}=ticketPrint(image,tile,angle);
            if (green<.20) continue;
            const {data}=await worker.read(crop,mode,'S12345');
            const label=data.text.replace(/\s/g,'');
            if (/^S[1235]$/.test(label)) otherSeason=true;
            if (label!=='S4') continue;
            votes++;
            angles.add(angle);
            if (data.confidence>=65) { verifiedTicket=true; break; }
          }
          // A second rotation can corroborate faint lettering. Keep
          // conflicting seasons and weak matches under review.
          if (!otherSeason && angles.size>=2 && votes>=3 && candidate.scoringMargin>=15 &&
              candidate.error<=52) verifiedTicket=true;
          suggestedTicket=!verifiedTicket && votes>=2;
          if (verifiedTicket || suggestedTicket) candidate={...candidate,excluded:'',reference:candidate.file};
        }
        const frame=tileFrame(image,tile);
        const mineralCheck=tab==='hero' && frame==='red' && !candidate.excluded &&
          candidate.error<=60 && candidate.margin>=-6 &&
          (candidate.keys[0]==='breakthrough-minerals' || candidate.keys[0]==='fuel') &&
          classifyPixels(labelPixels(image,tile,[0,0,1,1],matchSize,matchSize).data,icons,true);
        const redMineral=mineralCheck?.keys?.[0]==='breakthrough-minerals';
        if (redMineral) candidate={...candidate,...mineralCheck,reference:mineralCheck.file};
        const bestKey=candidate.keys[0];
        const weapon=tab==='hero' && frame==='orange' && bestKey==='exclusive-fragments' &&
          candidate.error<=49 && candidate.margin>=-10 && weaponRim(image,tile);
        if (weapon) candidate={...candidate,excluded:'',reference:candidate.file};
        // A purple portrait can resemble an avatar border. Check the three
        // exposed puzzle tabs before rescuing a borderline excluded match.
        const purplePortrait=tab==='hero' && frame==='purple' && bestKey==='purple-fragments' &&
          heroPortrait(candidate.file) && candidate.error<=50 && candidate.scoringMargin>=16 &&
          candidate.margin>=-11 && purplePuzzleTabs(image,tile);
        if (purplePortrait) candidate={...candidate,excluded:'',reference:candidate.file};
        const fragmentFrame=heroFragment(bestKey) && candidate.error<=(tab==='hero' ? 49 : 46) &&
          candidate.scoringMargin>=10 && frame===bestKey.split('-')[0];
        if (fragmentFrame && candidate.excluded && candidate.margin>=(tab==='hero' ? -10 : -6)) {
          candidate={...candidate,excluded:'',reference:candidate.file};
        }
        const moduleLevel=/^vehicle-module-([134])$/.exec(bestKey)?.[1];
        const moduleFrame=moduleLevel && frame===({'1':'green','3':'blue','4':'purple'})[moduleLevel];
        let verifiedModule=false;
        if (tab==='items' && moduleFrame && (moduleLevel==='4' || candidate.margin<5 || candidate.error>41) &&
            candidate.error<=52 && candidate.scoringMargin>=(candidate.excluded ? 12 : 10) && candidate.margin>=-9) {
          const level=await readLabel(worker,image,tile,true,text => /^lv([1-7])$/i.exec(text)?.[1]);
          verifiedModule=level.agreed && level.value===moduleLevel;
          if (verifiedModule) candidate={...candidate,excluded:'',reference:candidate.file};
        }
        // A dim chest can resemble an avatar frame. Use another chest in
        // the same set as context, but require a human to approve any rescue.
        const pluginColour=/^([a-z]+)-plugin$/.exec(bestKey)?.[1];
        const matchingChest=moduleFrame || (pluginColour && pluginColour===frame);
        // Plugins have the same Z emblem in each rarity. Require a second
        // sample, the correct frame and another well-matched plugin nearby.
        let verifiedPlugin=false;
        let suggestedChest=false;
        if(tab==='items' && matchingChest && !verifiedModule &&
           (candidate.excluded || candidate.margin<2) && candidate.error<=55 &&
           candidate.margin>=-15 && candidate.scoringMargin>=6 &&
           matches.some((neighbor,j)=>Math.abs(j-position)<=2 && j!==position &&
             neighbor.error<42 && !neighbor.excluded && neighbor.margin>3 &&
             (moduleLevel?neighbor.keys[0]?.startsWith('vehicle-module-'):neighbor.keys[0]?.endsWith('-plugin')))){
          suggestedChest=true;
          if(moduleLevel){
            const level=await readLabel(worker,image,tile,true,text=>/^lv([1-7])$/i.exec(text)?.[1]);
            suggestedChest=level.value===moduleLevel;
          }
          if (suggestedChest && pluginColour && candidate.error<=43 && candidate.scoringMargin>=8) {
            const second=classifyPixels(labelPixels(image,tile,[0,0,1,1],matchSize,matchSize).data,icons);
            verifiedPlugin=second.file===candidate.file && second.error<=43 && second.scoringMargin>=8 &&
              candidate.margin>=-5 && second.margin>=-5 && !candidate.excluded && !second.excluded;
          }
          if(suggestedChest)candidate={...candidate,excluded:'',reference:candidate.file};
        }
        const { keys }=candidate;
        let capture;
        if (!candidate.excluded) {
          const reference=portraitFamily(keys[0],candidate.file) ? keys[0] : candidate.reference;
          const matchIdentity=keys[0]==='enhancement-alloys' ? reference+':'+frame : reference;
          const visual=tileFingerprint(image,tile,fingerprint);
          const duplicate=priorImages.find(previous=>previous.reference===matchIdentity &&
            previous.column===tile.column && !usedDuplicates.has(previous) && sameTile(visual,previous.visual));
          if (duplicate && !(tab==='hero' && portraitFamily(keys[0],candidate.file) && heroPortrait(candidate.file))) {
            usedDuplicates.add(duplicate);
            duplicates++;
            continue;
          }
          capture={ visual,reference:matchIdentity,column:tile.column,file:candidate.file };
          captured.push(capture);
        }
        const proposed=keys[0];
        const confidentFragment=heroFragment(proposed) && candidate.error<=44 && candidate.scoringMargin>=5 &&
          frame===proposed.split('-')[0];
        const pluginFrame=/^(green|blue|purple|orange)-plugin$/.test(proposed) && frame===proposed.split('-')[0] &&
          candidate.error<=43 && candidate.scoringMargin>=8 && candidate.margin>=-5;
        const fuelFrame=proposed==='fuel' && ['purple','green'].includes(frame) && candidate.error<=40 &&
          candidate.scoringMargin>=18 && candidate.margin>=-5;
        const closeSpeedup=speedupPage && speedup(proposed) && !candidate.excluded &&
          candidate.error<=62 && candidate.margin>=0 && (candidate.error>58 || candidate.margin<1) &&
          confirmArtwork(labelPixels(image,tile,[0,0,1,1],matchSize,matchSize).data,speedIcons,48,8)===candidate.file;
        const looksLikeScoringItem=redMineral || closeSpeedup || purplePortrait || suggestedChest || weapon || verifiedTicket || suggestedTicket || verifiedModule || fragmentFrame || confidentFragment ||
          pluginFrame || fuelFrame ||
          (speedupPage && speedup(proposed) && candidate.error<=58 && candidate.margin>=1) ||
          (candidate.error<=59 && (candidate.margin>=2 || candidate.error<=45 && candidate.margin>=-2));
        let key=!candidate.excluded && looksLikeScoringItem ? keys[0] : '';
        if (key==='wrenches' && frame && frame!=='orange') key='';
        let badgeAgreed=true;
        if (key && keys.length>1) {
          const level=await readLabel(worker,image,tile,true,text => /^lv([1-7])$/i.exec(text)?.[1]);
          key=keys.find(item => item.endsWith('-'+level.value)) ?? '';
          badgeAgreed=level.agreed;
        }
        const time=speedup(key) ? await readLabel(worker,image,tile,true,duration) : { value:1,agreed:true };
        const fuel=key==='fuel' ? await readLabel(worker,image,tile,true,text => {
          return /^\d{1,3}$/.test(text) && Number(text)>0 ? Number(text) : null;
        }) : { value:null,agreed:true };
        if (key==='fuel' && fuelFrame && candidate.margin<-2 && ![10,50].includes(fuel.value)) key='';
        let quantity=candidate.excluded ? { value:null,agreed:false } :
          await readLabel(worker,image,tile,false,parseTileCount);
        // Keep the legacy alphabet on common quantities. Probe G separately
        // so a small digit is never silently reclassified as a billion.
        if(key==='enhancement-alloys'){
          const large=[];
          for(const threshold of [175,205]){
            const {data}=await worker.read(textCrop(image,{...tile,normalized:true},false,threshold,false),'7','0123456789,.KkMmBbGg');
            const text=data.text.replace(/\s/g,'');
            if(/[gGbB]$/.test(text) && data.confidence>=55){
              const value=parseTileCount(text);
              if(value?.count>=1e9)large.push(value);
            }
          }
          if(large.length){
            if(large.length===2 && large[0].count===large[1].count)quantity.value=large[0];
            quantity.agreed=false;
          }
        }
        let repeatedPortrait;
        if (capture && tab==='hero' && portraitFamily(key,candidate.file) && heroPortrait(candidate.file)) {
          capture.quantity=quantity;
          // Scored fragments share a rarity, but overlapping screenshots only
          // use the clearer read when the portrait, column and pixels agree.
          // Never discard two confident but conflicting counts.
          repeatedPortrait=priorImages.find(previous=>previous.reference===key &&
            previous.file===capture.file && previous.column===capture.column && !usedDuplicates.has(previous) &&
            previous.quantity && (!previous.quantity.agreed || !quantity.agreed ||
              previous.quantity.value.count===quantity.value.count) &&
            (previous.quantity.agreed || quantity.agreed || (quantity.value && previous.quantity.value?.count===quantity.value.count)) &&
            // A downscaled count can shift slightly between images. Only relax
            // that region if both readings agree and the portrait is a closer match.
            sameTile(capture.visual,previous.visual,true,previous.quantity.agreed && quantity.agreed));
        }
        previewContext.drawImage(image,tile.x,tile.y,tile.size,tile.size,0,0,96,96);
        const review=suggestedChest && !verifiedPlugin?['Confirm icon']:[];
        const tier=alloyTier(key,frame);
        if (tier==='unknown') review.push('Choose green or purple alloy');
        const confidentPortrait=tab==='hero' && fragmentFrame && heroPortrait(candidate.file) &&
          !candidate.excluded && candidate.scoringMargin>=13 && candidate.margin>=-10;
        const confidentAwakening=tab==='hero' && key==='awakening-badges' && frame==='red' &&
          candidate.error<=45 && candidate.scoringMargin>=12 && candidate.margin>=8;
        const universal=tab==='hero' && fragmentFrame && candidate.file==='hero_fragment_'+frame+'.png' &&
          candidate.error<=46 && candidate.margin>=-5;
        // Fuel has a printed pack size as well as a coloured frame. A
        // contradictory size or weak artwork still needs manual approval.
        const verifiedFuel=key==='fuel' && fuelFrame && fuel.agreed && candidate.margin>=-2 &&
          ((frame==='purple' && fuel.value===50) || (frame==='green' && fuel.value===10));
        // Universal fragments have no portrait. Confirm the same template
        // in a normalized sample with a clear gap to other scoring items.
        const universalCandidate=tab==='hero' && fragmentFrame && candidate.file==='hero_fragment_'+frame+'.png' &&
          !universal && candidate.margin>=-5 && candidate.scoringMargin>=12 &&
          classifyPixels(labelPixels(image,tile,[0,0,1,1],matchSize,matchSize).data,icons);
        const verifiedFragment=universalCandidate && universalCandidate.file===candidate.file &&
          universalCandidate.error<=49 && universalCandidate.margin>=-5 && universalCandidate.scoringMargin>=12;
        // Additional evidence for previously validated red mineral templates. Require
        // the exact artwork in both samplers and a red Hero inventory frame.
        const mineral=!redMineral && tab==='hero' && frame==='red' && key==='breakthrough-minerals' &&
          /^hero_fragment_weapon_break_0[01]\.png$/.test(candidate.file) && !candidate.excluded &&
          candidate.error<=52 && candidate.margin>=2 && candidate.scoringMargin>=7.5 &&
          classifyPixels(labelPixels(image,tile,[0,0,1,1],matchSize,matchSize).data,icons);
        const verifiedMineral=mineral && mineral.file===candidate.file && !mineral.excluded &&
          mineral.error<=52 && mineral.margin>=2 && mineral.scoringMargin>=7.5;
        const confidentFamily=redMineral || (closeSpeedup && time.agreed) ||
          purplePortrait || verifiedMineral || verifiedFuel || verifiedFragment || weapon || universal || verifiedModule || verifiedTicket || confidentFragment || confidentPortrait || confidentAwakening ||
          (speedup(key) && speedupPage && time.agreed && candidate.error<=58 && candidate.margin>=1) ||
          (key==='forging-stones' && candidate.error<=43 && candidate.margin>=-2 && candidate.scoringMargin>=18) ||
          (key==='orange-skill-books' && candidate.error<=37 && candidate.margin>=4 && candidate.scoringMargin>=12) ||
          (key.startsWith('vehicle-module-') && badgeAgreed && candidate.error<=46 &&
            candidate.margin>=1 && candidate.scoringMargin>=15) ||
          ((key==='fuel' && fuel.agreed || /^season-[1-5]-recruits$/.test(key)) &&
            candidate.error<=41 && candidate.margin>=2.5 && candidate.scoringMargin>=8);
        if (!suggestedChest && key && (suggestedTicket || !badgeAgreed || (!confidentFamily && (candidate.error>(speedup(key) ? 54 : 41) || candidate.margin<5)))) {
          // A second sampling method can confirm the same artwork, never change its family.
          const second=badgeAgreed && !suggestedTicket && candidate.scoringMargin>=7 &&
            candidate.error<=46 && candidate.margin>=0 && !speedup(key) &&
            classifyPixels(labelPixels(image,tile,[0,0,1,1],matchSize,matchSize).data,icons);
          if (!second || second.file!==candidate.file || second.excluded || second.error>41 ||
              second.margin<5 || second.scoringMargin<8) review.push('Confirm icon');
        }
        if (key && quantity.conflict) review.push('Digit readings disagree');
        if (key && (!quantity.agreed || !quantity.value?.count)) review.push('Confirm count');
        if (!time.agreed) review.push('Confirm duration');
        if (!fuel.agreed) review.push('Confirm fuel per item');
        if (key==='badges') {
          const count=quantity.value?.count;
          if (quantity.agreed && !quantity.value.approximate && count>=1 && count<=3) {
            candidate={...candidate,excluded:'Likely unopened Badge reward'};
            key='';
          } else if (!quantity.agreed || !(count>=40) || candidate.error>41 || candidate.margin<5) {
            review.push('Badge packs share this icon');
          }
        }
        // A compressed tile may retain a strong scoring match but miss the
        // normal icon threshold. Keep the item blank until the player chooses.
        const possibleMissing=!key && !candidate.excluded && candidate.error<=52 &&
          candidate.scoringMargin>=6 && (equipmentPage || tile.size<155);
        if (possibleMissing) review.push('Possible missing item — choose the item and check the count');
        const result={
          ...candidate,file:key ? candidate.file : null,key,minutes:time.value,reading:quantity.value,
          fuelUnits:fuel.value,alloyTier:tier,review,
          preview:await encodePreview(preview),possibleMissing,
          countPreview:!candidate.excluded && (!key || review.length) ? await countPreview(image,tile) : null,
          location:file.name+' · tile '+(position+1),
          uncertain:!key || review.length>0
        };
        if (repeatedPortrait) {
          usedDuplicates.add(repeatedPortrait);
          duplicates++;
          capture.position=repeatedPortrait.position;
          // Corroborate two independent captures of the very same portrait.
          // Exact duplicate files are not independent evidence.
          const kept=results[capture.position];
          if (!quantity.agreed && !repeatedPortrait.quantity.agreed &&
              quantity.repeated && repeatedPortrait.quantity.repeated &&
              quantity.value.count===repeatedPortrait.quantity.value.count &&
              !sameTile(capture.visual,repeatedPortrait.visual)) {
            kept.review=kept.review.filter(reason=>reason!=='Confirm count');
            kept.uncertain=kept.review.length>0;
          }
          if (quantity.agreed && (!repeatedPortrait.quantity.agreed || review.length<results[capture.position].review.length)) results[capture.position]=result;
          continue;
        }
        if (capture) capture.position=results.length;
        // Each speedup family and duration is one stock. For other items the
        // exact reference keeps distinct seasonal, portrait and chest variants.
        const identity=key && !portraitFamily(key,candidate.file) && time.agreed && fuel.agreed && badgeAgreed && JSON.stringify([
          key,speedup(key) ? null : candidate.file,time.value,fuel.value,tier
        ]);
        const entries=identity ? stock.get(identity) ?? [] : [];
        const previous=entries.find(entry=>!entry.images.has(index) &&
          ((quantity.value && entry.reading?.count===quantity.value.count) ||
            (speedup(key) && entry.agreed!==quantity.agreed)));
        if (previous) {
          duplicates++;
          previous.images.add(index);
          if (Number(quantity.agreed)>Number(previous.agreed) ||
              (quantity.agreed===previous.agreed && review.length<results[previous.position].review.length)) {
            results[previous.position]=result;
            Object.assign(previous,{ reading:quantity.value,agreed:quantity.agreed });
          }
          continue;
        }
        if (identity) {
          const conflicts=entries.filter(entry=>!entry.images.has(index) && entry.agreed && quantity.agreed &&
            entry.reading?.count!==quantity.value?.count);
          if (conflicts.length) {
            const issue='Different counts in screenshots';
            review.push(issue);
            result.uncertain=true;
            for (const entry of conflicts) {
              const other=results[entry.position];
              if (!other.review.includes(issue)) other.review.push(issue);
              other.uncertain=true;
            }
          }
          entries.push({ images:new Set([index]),reading:quantity.value,agreed:quantity.agreed,position:results.length });
          stock.set(identity,entries);
        }
        results.push(result);
      }
      for (const gap of interiorGaps(image,tiles)) {
        // Skip rows of equipped gear, which have no warehouse quantity.
        if (equipmentPage && !tiles.some((tile,i)=>Math.abs(tile.y-gap.y)<gap.size*.1 &&
            matches[i].keys.some(key=>equipmentMaterials.has(key)))) continue;
        previewContext.drawImage(image,gap.x,gap.y,gap.size,gap.size,0,0,96,96);
        results.push({key:'',reading:null,uncertain:true,possibleMissing:true,
          review:['Possible missing tile — check the screenshot before entering an item'],
          preview:await encodePreview(preview),countPreview:await countPreview(image,gap),
          location:file.name+' · column '+(gap.column+1)});
      }
      // Only recover single-stack materials. Never infer an obscured quantity,
      // a portrait, or a duration. A complete stack always takes precedence.
      for(const tile of partial){
        const hit=match(image,tile,icons,patch);
        const key=hit.keys[0];
        if(hit.excluded || !['orange-skill-books','power-cores','enhancement-alloys','blueprints','wrenches','forging-stones'].includes(key)
          || hit.error>50 || hit.scoringMargin<6)continue;
        const tier=alloyTier(key,tileFrame(image,tile));
        const stockKey=JSON.stringify([key,tier]);
        if(results.some(r=>r.key===key && r.alloyTier===tier))continue;
        const {value}=await readLabel(worker,image,tile,false,parseTileCount);
        if(!value?.count)continue;
        previewContext.drawImage(image,tile.x,tile.y,tile.size,tile.size,0,0,96,96);
        recoveries.set(stockKey,{key,alloyTier:tier,file:hit.file,minutes:1,reading:value,uncertain:true,
          review:['Cropped tile — check item and count'],preview:await encodePreview(preview),
          countPreview:await countPreview(image,tile),
          location:file.name+' · cropped row, column '+(tile.column+1)});
      }
      priorImages.push(...captured);
      image.width=1;
    }
  } finally { await worker.terminate(); }
  for(const row of recoveries.values()){
    if(!results.some(r=>r.key===row.key && r.alloyTier===row.alloyTier))results.push(row);
  }
  return { results,tileCount,ignoredGear,duplicates,coverage,dimensions,missingScreenshots,engine:typeof document==='undefined'?'worker':'page' };
}

export function scanWarehouse(files,onProgress,signal) {
  // Firefox can stall when its background scanner starts a nested OCR worker.
  // Its compatible path yields between batches while OCR runs in a single worker.
  if (/Firefox\//.test(navigator.userAgent) || typeof Worker!=='function' ||
      typeof OffscreenCanvas!=='function' || typeof createImageBitmap!=='function') {
    return scan(files,onProgress,signal);
  }
  return new Promise((resolve,reject)=>{
    let worker;
    try { worker=new Worker(new URL('./warehouse-grid.mjs',import.meta.url),{ type:'module' }); }
    catch { resolve(scan(files,onProgress,signal)); return; }
    let started=false;
    let timer;
    const stop=()=>{
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
      worker.terminate();
    };
    const cancel=()=>{ stop(); reject(signal.reason); };
    if (signal?.aborted) { cancel(); return; }
    signal?.addEventListener('abort',cancel,{ once:true });
    const watch=()=>{
      clearTimeout(timer);
      timer=setTimeout(()=>{ stop(); reject(new Error('The screenshot reader stopped responding.')); },45_000);
    };
    watch();
    worker.onmessage=({ data })=>{
      watch();
      if (data.ready) {
        started=true;
        worker.postMessage(files);
      } else if (data.progress) onProgress(...data.progress);
      else {
        stop();
        if (data.error) reject(new Error(data.error));
        else resolve(data.result);
      }
    };
    worker.onerror=()=>{
      stop();
      if (started) reject(new Error('The background screenshot reader stopped.'));
      else resolve(scan(files,onProgress,signal));
    };
  });
}

if (typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage=async ({ data:files })=>{
    try {
      const result=await scan(files,(...progress)=>self.postMessage({ progress }));
      self.postMessage({ result });
    } catch (error) { self.postMessage({ error:error?.message || 'Unable to start the screenshot reader.' }); }
  };
  self.postMessage({ ready:true });
}
