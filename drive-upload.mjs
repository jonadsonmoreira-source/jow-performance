const CHUNK = 8 * 1024 * 1024;
const MAX = 2 * 1024 * 1024 * 1024;
const TYPES = {mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm',m4v:'video/x-m4v',avi:'video/x-msvideo'};
export function videoType(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  if (!TYPES[extension]) throw new Error('Selecione um vídeo MP4, MOV, WebM, M4V ou AVI.');
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX) throw new Error('O vídeo deve ter até 2 GB e não pode estar vazio.');
  return TYPES[extension];
}
export function acknowledgedOffset(range, size) {
  if (!range) return 0;
  const match = /^bytes=0-(\d+)$/.exec(range);
  if (!match) throw new Error('Resposta de envio inválida.');
  const offset = Number(match[1]) + 1;
  if (!Number.isSafeInteger(offset) || offset > size) throw new Error('Resposta de envio inválida.');
  return offset;
}
function put(url, body, range, mime, progress) {
  return new Promise((resolve,reject)=>{
    const xhr = new XMLHttpRequest();
    xhr.open('PUT',url);
    xhr.timeout = 120000;
    xhr.setRequestHeader('Content-Range',range);
    if (body) xhr.setRequestHeader('Content-Type',mime);
    xhr.upload.onprogress = event => {if (event.lengthComputable) progress(event.loaded);};
    xhr.onerror = () => reject(new Error('A conexão caiu. Clique em tentar novamente para retomar.'));
    xhr.ontimeout = () => reject(new Error('O envio demorou a responder. Tente novamente.'));
    xhr.onload = () => resolve({status:xhr.status,range:xhr.getResponseHeader('Range')});
    xhr.send(body);
  });
}
export async function uploadChunks(file, session, progress, transport = put) {
  if (!/^https:\/\/www.googleapis.com\/upload\//.test(session.uploadUrl)) throw new Error('Destino de envio inválido.');
  const mime=videoType(file);
  if (session.started && !session.uploaded) {
    const status=await transport(session.uploadUrl,null,'bytes */'+file.size,mime,()=>{});
    if(status.status===200||status.status===201) {session.uploaded=true;progress(file.size);return;}
    if(status.status!==308) throw new Error('O envio expirou. Selecione o arquivo novamente.');
    session.offset=acknowledgedOffset(status.range,file.size);
  }
  while(!session.uploaded && (session.offset||0)<file.size) {
    const start=session.offset||0, end=Math.min(start+CHUNK,file.size);
    session.started=true;
    const response=await transport(session.uploadUrl,file.slice(start,end),'bytes '+start+'-'+(end-1)+'/'+file.size,mime,loaded=>progress(start+loaded));
    if(response.status===200||response.status===201) {session.uploaded=true;session.offset=file.size;progress(file.size);return;}
    if(response.status!==308) throw new Error('O Google Drive interrompeu o envio. Tente novamente.');
    const next=acknowledgedOffset(response.range,file.size);
    if(next<=start || next>=file.size) throw new Error('O Drive não confirmou este trecho. Tente novamente.');
    session.offset=next;
    progress(next);
  }
}