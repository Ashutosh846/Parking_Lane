export const HOSTED_IMAGE_BYTES=4_000_000;
// Compress before reserving media metadata so the server can validate the exact bytes.
export async function prepareImage(file, kind, hosted=import.meta.env.PROD, maxBytes=HOSTED_IMAGE_BYTES) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('Choose a JPEG, PNG or WebP image.');
    const max=(kind==='PANORAMA_360'?25:10)*1024*1024;
    if(file.size>max) throw Error('Image exceeds the original file size limit.');
    if (kind !== 'PANORAMA_360' && (!hosted || file.size <= maxBytes)) return file;
    const image=await createImageBitmap(file);
    try {
        if(image.width*image.height>80_000_000) throw Error('Image resolution is too large.');
        if(kind==='PANORAMA_360'&&(Math.abs(image.width/image.height-2)>.05||image.width<1000))throw Error('Choose a 2:1 equirectangular panorama at least 1000 pixels wide.');
        if (!hosted || file.size <= maxBytes) return file;
        const canvas=document.createElement('canvas');
        for(const [width,quality] of (kind==='PANORAMA_360'?[[6400,.85],[4800,.78],[3200,.72],[2000,.65]]:[[2400,.85],[1800,.78],[1200,.72]])){
            const scale=Math.min(1,width/Math.max(image.width,image.height));canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
            const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
            const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
            if(blob&&blob.size<=maxBytes)return new File([blob],file.name.replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'});
        }
        throw Error('Image cannot be compressed below the upload limit; choose a smaller image.');
    } finally {image.close();}
}
