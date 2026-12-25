type UrlApi={createObjectURL:(blob:Blob)=>string;revokeObjectURL:(url:string)=>void};
export function createSourceUrlPool(api:UrlApi=URL){
  const urls=new Set<string>();
  return {
    create(blob:Blob){const url=api.createObjectURL(blob);urls.add(url);return url;},
    revoke(url:string){if(urls.delete(url))api.revokeObjectURL(url);},
    clear(){for(const url of urls)api.revokeObjectURL(url);urls.clear();},
    get size(){return urls.size;},
  };
}
export type SourceUrlPool=ReturnType<typeof createSourceUrlPool>;
const aborted=()=>new DOMException('Добавление видео отменено.','AbortError');
export async function prepareSourcePreview(file:File,signal:AbortSignal,pool:SourceUrlPool,thumbnail:(url:string,signal:AbortSignal)=>Promise<string|undefined>){
  if(signal.aborted)throw aborted();const url=pool.create(file);
  try{const image=await thumbnail(url,signal);if(signal.aborted)throw aborted();return{url,image};}
  catch(error){pool.revoke(url);throw error;}
}
