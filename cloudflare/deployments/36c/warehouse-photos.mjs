// One private object per revision. Read only the requested image's byte range.
export async function cleanupPhotos(env) {
  const {results}=await env.DB.prepare(`SELECT object_key FROM warehouse_photo_cleanup
    WHERE due<=unixepoch() AND NOT EXISTS (SELECT 1 FROM warehouse_submissions WHERE photo_key=object_key)
    ORDER BY due LIMIT 50`).all();
  if (!results.length) return;
  await env.PHOTOS.delete(results.map(r=>r.object_key));
  await env.DB.batch(results.map(r=>env.DB.prepare('DELETE FROM warehouse_photo_cleanup WHERE object_key=?').bind(r.object_key)));
}

export async function packPhotos(files) {
  if (!files.length || files.length>10) throw Error('Invalid photo count');
  let offset=0;
  const index=[];
  for(const file of files){
    if(!file.size || file.size>600000) throw Error('Invalid size');
    const bytes=new Uint8Array(await file.slice(0,16).arrayBuffer());
    const magic=String.fromCharCode(...bytes);
    const webp=magic.startsWith('RIFF') && magic.slice(8,15)==='WEBPVP8';
    const jpeg=bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
    if(!webp&&!jpeg) throw Error('Invalid image');
    index.push({offset,length:file.size,type:webp?'image/webp':'image/jpeg'});
    offset+=file.size;
  }
  return {key:crypto.randomUUID(),index,blob:new Blob(files)};
}

export async function readPhoto(env,params) {
  const row=await env.DB.prepare(`SELECT photo_key,photo_index FROM warehouse_submissions
    JOIN players USING(uid) WHERE public_id=? AND revision=?`).bind(params.get('member'),params.get('revision')).first();
  const item=row && JSON.parse(row.photo_index)[Number(params.get('photo'))];
  const object=item && await env.PHOTOS.get(row.photo_key,{range:{offset:item.offset,length:item.length}});
  if(!object) return new Response('Reload submissions to see the latest screenshots.',{status:404,headers:{'cache-control':'no-store'}});
  return new Response(object.body,{headers:{'content-type':item.type,'cache-control':'private, no-store',
    'x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox",'cross-origin-resource-policy':'same-origin'}});
}
