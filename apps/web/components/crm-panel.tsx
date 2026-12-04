"use client";
import { FormEvent,useEffect,useState } from "react";
import { LoaderCircle,Plus,RefreshCw,Search } from "lucide-react";
type Contact={id:string;display_name:string|null;email:string|null;phone:string|null;source:string|null;consent_status:string};
export default function CrmPanel(){
 const [contacts,setContacts]=useState<Contact[]>([]),[query,setQuery]=useState(""),[displayName,setDisplayName]=useState(""),[email,setEmail]=useState(""),[phone,setPhone]=useState("");
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[showForm,setShowForm]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 async function loadContacts(){
  setLoading(true);setError("");
  try{const boot=await fetch("/api/bootstrap",{method:"POST",cache:"no-store"}),bd=await boot.json();if(!boot.ok)throw new Error(bd.error||"Не удалось инициализировать пространство.");
   const res=await fetch("/api/contacts",{cache:"no-store"}),data=await res.json();if(!res.ok)throw new Error(data.error||"Не удалось загрузить контакты.");setContacts(data.contacts||[]);
  }catch(e){setError(e instanceof Error?e.message:"Ошибка загрузки CRM.");}finally{setLoading(false);}
 }
 useEffect(()=>{void loadContacts();},[]);
 async function addContact(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!displayName.trim())return;setBusy(true);setError("");setNotice("");
  try{const res=await fetch("/api/contacts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({display_name:displayName.trim(),email:email.trim()||null,phone:phone.trim()||null})}),data=await res.json();
   if(!res.ok)throw new Error(data.error||"Не удалось сохранить контакт.");setContacts(old=>[data.contact,...old]);setDisplayName("");setEmail("");setPhone("");setShowForm(false);setNotice("Контакт сохранён в Supabase.");
  }catch(e){setError(e instanceof Error?e.message:"Ошибка сохранения контакта.");}finally{setBusy(false);}
 }
 const filtered=contacts.filter(c=>[c.display_name,c.email,c.phone,c.source].some(v=>v?.toLowerCase().includes(query.toLowerCase())));
 return <section className="panel"><div className="panel-head"><div><h2>CRM · Контакты</h2><p>Реальные записи рабочего пространства в Supabase.</p></div><div style={{display:"flex",gap:8}}>
  <button className="secondary" type="button" onClick={()=>void loadContacts()} disabled={loading}><RefreshCw size={14}/> Обновить</button><button className="primary" type="button" onClick={()=>setShowForm(v=>!v)}><Plus size={16}/> Добавить</button></div></div>
  {error&&<div className="integration-alert error">{error}</div>}{notice&&<div className="integration-alert success">{notice}</div>}
  {showForm&&<form onSubmit={addContact} className="crm-form"><label>Имя / название<input value={displayName} onChange={e=>setDisplayName(e.target.value)} required maxLength={160} placeholder="Имя контакта"/></label>
   <label>Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} maxLength={254} placeholder="email@example.com"/></label><label>Телефон<input value={phone} onChange={e=>setPhone(e.target.value)} maxLength={40} placeholder="+380..."/></label>
   <button className="primary" type="submit" disabled={busy||!displayName.trim()}>{busy?<LoaderCircle className="spin" size={14}/>:<Plus size={14}/>} Сохранить контакт</button></form>}
  <div className="toolbar"><div className="searchbox"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Поиск контактов"/></div><span className="pill muted">{filtered.length} записей</span></div>
  {loading?<div className="activity-empty"><LoaderCircle className="spin" size={17}/> Загрузка CRM...</div>:filtered.length===0?<div className="activity-empty">{query?"По запросу ничего не найдено.":"В CRM пока нет контактов. Добавь первую запись или подключи источник."}</div>:
   <div className="contact-list">{filtered.map(c=>{const label=c.display_name||c.email||c.phone||"Без имени",initials=label.split(/\s+/).map(x=>x[0]).join("").slice(0,2).toUpperCase();return <div className="contact-row" key={c.id}><div className="avatar">{initials}</div><div><b>{label}</b><small>{[c.email,c.phone,c.source].filter(Boolean).join(" · ")||"Дополнительные данные не указаны"}</small></div><span className="pill muted">{c.consent_status==="opted_in"?"Есть согласие":c.consent_status==="opted_out"?"Отказ":"Согласие не указано"}</span></div>;})}</div>}
 </section>;
}