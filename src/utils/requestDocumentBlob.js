import { api,getStoredToken } from '../services/api.js';
const pending=new Map();
// Share only concurrent reads. No completed-document cache can outlive an edit.
export function requestDocumentBlob(url,config={}){
 const key=JSON.stringify([getStoredToken(),url,config.params||null]);
 if(pending.has(key))return pending.get(key);
 const promise=api.request({method:'get',url,...config,responseType:'blob'}).finally(()=>pending.delete(key));
 pending.set(key,promise);return promise;
}
