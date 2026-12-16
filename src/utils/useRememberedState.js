import { useEffect,useState } from 'react';
import { getStoredUser } from '../services/api.js';
export function useRememberedState(name,fallback){
 const key=`olimen:${getStoredUser()?.id||'session'}:${name}`;
 const [value,setValue]=useState(()=>{try{const saved=sessionStorage.getItem(key);return saved===null?fallback:JSON.parse(saved)}catch{return fallback}});
 useEffect(()=>{try{sessionStorage.setItem(key,JSON.stringify(value))}catch{}},[key,value]);
 return [value,setValue];
}
export function useRememberedScroll(name,ready){
 const key=`olimen:${getStoredUser()?.id||'session'}:${name}:scroll`;
 useEffect(()=>{
  if(!ready)return;
  let frame=requestAnimationFrame(()=>{try{window.scrollTo(0,Number(sessionStorage.getItem(key)||0))}catch{}});
  const save=()=>{try{sessionStorage.setItem(key,String(window.scrollY))}catch{}};
  window.addEventListener('scroll',save,{passive:true});
  return()=>{cancelAnimationFrame(frame);window.removeEventListener('scroll',save)};
 },[key,ready]);
}
