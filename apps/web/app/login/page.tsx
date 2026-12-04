"use client";
import { FormEvent, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import "./login.css";
export default function LoginPage() {
 const [mode,setMode]=useState<"signin"|"signup">("signin"),[email,setEmail]=useState(""),[password,setPassword]=useState("");
 const [busy,setBusy]=useState(false),[resending,setResending]=useState(false),[showResend,setShowResend]=useState(false);
 const [message,setMessage]=useState(""),[error,setError]=useState(""),[callbackError,setCallbackError]=useState("");
 const [tgBusy,setTgBusy]=useState(false),[tgError,setTgError]=useState("");
 useEffect(()=>{const p=new URLSearchParams(window.location.search);if(p.get("error")!=="auth_callback")return;setCallbackError(p.get("reason")==="otp_expired"?"Ссылка подтверждения истекла или уже использована. Запроси новое письмо ниже.":"Не удалось завершить подтверждение. Попробуй запросить новое письмо.");setShowResend(true);},[]);
 useEffect(()=>{let cancelled=false;(async()=>{
  for(let attempt=0;attempt<25&&!cancelled;attempt++){
   const webApp=(window as unknown as {Telegram?:{WebApp?:{initData?:string;ready?:()=>void;expand?:()=>void}}}).Telegram?.WebApp;
   const initData=typeof webApp?.initData==="string"?webApp.initData.trim():"";
   if(!initData){await new Promise(resolve=>setTimeout(resolve,200));continue;}
   webApp?.ready?.();webApp?.expand?.();setTgBusy(true);setTgError("");
   try{
    const response=await fetch("/api/auth/telegram",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({initData})});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||"Не удалось войти через Telegram.");
    const next=new URLSearchParams(window.location.search).get("next");
    window.location.replace(next&&next.startsWith("/")&&!next.startsWith("//")?next:"/");
    return;
   }catch(cause){if(!cancelled)setTgError(cause instanceof Error?cause.message:"Не удалось войти через Telegram.");}
   finally{if(!cancelled)setTgBusy(false);}
   return;
  }
 })();return()=>{cancelled=true;};},[]);
 function clearFeedback(){setError("");setMessage("");setCallbackError("");setShowResend(false);}
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setBusy(true);clearFeedback();
  try{
   const supabase=createClient(),normalizedEmail=email.trim().toLowerCase(),emailRedirectTo=`${window.location.origin}/auth/callback`;
   if(mode==="signup"){
    await supabase.auth.signOut({scope:"local"});
    const {data,error:signupError}=await supabase.auth.signUp({email:normalizedEmail,password,options:{emailRedirectTo}});
    if(signupError)throw signupError;
    if(data.session){window.location.assign("/");return;}
    setShowResend(true);
    setMessage(data.user?.identities?.length===0?"Этот адрес уже может быть зарегистрирован. Попробуй войти. Если подтверждение ещё не завершено, запроси новое письмо.":"Запрос регистрации принят. Проверь почту. Если письмо не пришло, запроси повторную отправку.");
   }else{
    await supabase.auth.signOut({scope:"local"});
    const {error:signinError}=await supabase.auth.signInWithPassword({email:normalizedEmail,password});
    if(signinError)throw signinError;
    const next=new URLSearchParams(window.location.search).get("next"),safeNext=next?.startsWith("/")&&!next.startsWith("//")?next:"/";
    window.location.assign(safeNext);return;
   }
  }catch(cause){
   const raw=cause instanceof Error?cause.message:"";
   if(/invalid login credentials/i.test(raw))setError("Неверная почта или пароль.");
   else if(/email not confirmed/i.test(raw)){setError("Сначала подтверди адрес электронной почты. Можно запросить новое письмо.");setShowResend(true);}
   else if(/rate limit|too many requests/i.test(raw))setError("Слишком много попыток. Подожди немного и повтори запрос.");
   else setError(raw||"Не удалось выполнить запрос авторизации.");
  }finally{setBusy(false);}
 }
 async function resendConfirmation(){
  if(!email.trim()){setError("Укажи адрес электронной почты.");return;}
  setResending(true);setError("");setMessage("");
  try{
   const supabase=createClient();
   const {error:resendError}=await supabase.auth.resend({type:"signup",email:email.trim().toLowerCase(),options:{emailRedirectTo:`${window.location.origin}/auth/callback`}});
   if(resendError)throw resendError;
   setMessage("Если адрес ещё не подтверждён, новое письмо отправлено. Проверь входящие и папку «Спам».");
  }catch(cause){const raw=cause instanceof Error?cause.message:"";setError(/rate limit|too many requests/i.test(raw)?"Повторная отправка временно ограничена. Подожди и попробуй позже.":raw||"Не удалось повторно отправить письмо.");}
  finally{setResending(false);}
 }
 return <main className="auth-shell"><section className="auth-card">
  <div className="auth-brand"><span className="auth-mark">✦</span><span>AI Seller <i>Ecosystem</i></span></div>
  <div className="auth-heading"><span className="auth-eyebrow">PERSONAL WORKSPACE</span><h1>{mode==="signin"?"Вход в систему":"Создать аккаунт"}</h1><p>{mode==="signin"?"Войди в своё рабочее пространство.":"Создай личный аккаунт AI Seller Ecosystem."}</p></div>
  <form onSubmit={submit} className="auth-form">
   <label htmlFor="email">Электронная почта</label><input id="email" type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/>
   <label htmlFor="password">Пароль</label><input id="password" type="password" autoComplete={mode==="signin"?"current-password":"new-password"} minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} placeholder="Не менее 8 символов"/>
   {tgBusy&&<div className="auth-success" role="status">Входим через Telegram…</div>}{tgError&&<div className="auth-error" role="alert">{tgError}</div>}{callbackError&&<div className="auth-error" role="alert">{callbackError}</div>}{error&&<div className="auth-error" role="alert">{error}</div>}{message&&<div className="auth-success" role="status">{message}</div>}
   <button className="auth-submit" type="submit" disabled={busy||resending}>{busy?"Подожди...":mode==="signin"?"Войти":"Зарегистрироваться"}</button>
  </form>
  {showResend&&<button className="auth-resend" type="button" onClick={resendConfirmation} disabled={busy||resending}>{resending?"Отправляем...":"Отправить письмо повторно"}</button>}
  <div className="auth-switch">{mode==="signin"?"Ещё нет аккаунта?":"Уже есть аккаунт?"}<button type="button" onClick={()=>{setMode(mode==="signin"?"signup":"signin");clearFeedback();}}>{mode==="signin"?"Создать аккаунт":"Войти"}</button></div>
  <p className="auth-footnote">Защищённая авторизация через Supabase Auth. Не передавай пароль и ссылки подтверждения третьим лицам.</p>
 </section></main>;
}