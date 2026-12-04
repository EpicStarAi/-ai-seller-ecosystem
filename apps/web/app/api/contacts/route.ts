import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
export const runtime="nodejs";
export const dynamic="force-dynamic";
async function getContext(){
 const db=await createClient(),{data:{user},error}=await db.auth.getUser();
 if(error||!user)return {db,user:null,organizationId:"",membershipError:false};
 const {data:membership,error:membershipError}=await db.from("memberships").select("organization_id").eq("user_id",user.id).limit(1).maybeSingle();
 return {db,user,organizationId:membership?.organization_id||"",membershipError:Boolean(membershipError)};
}
export async function GET(){
 const c=await getContext();if(!c.user)return NextResponse.json({error:"Требуется авторизация."},{status:401});
 if(c.membershipError)return NextResponse.json({error:"Не удалось проверить доступ к рабочему пространству."},{status:500});
 if(!c.organizationId)return NextResponse.json({error:"Рабочее пространство не найдено."},{status:409});
 const {data,error,count}=await c.db.from("contacts").select("id,display_name,email,phone,source,consent_status,created_at",{count:"exact"}).eq("organization_id",c.organizationId).order("created_at",{ascending:false}).limit(500);
 if(error)return NextResponse.json({error:"Не удалось загрузить контакты."},{status:500});
 return NextResponse.json({contacts:data||[],count:count||0});
}
export async function POST(request:Request){
 const c=await getContext();if(!c.user)return NextResponse.json({error:"Требуется авторизация."},{status:401});
 if(c.membershipError)return NextResponse.json({error:"Не удалось проверить доступ к рабочему пространству."},{status:500});
 if(!c.organizationId)return NextResponse.json({error:"Рабочее пространство не найдено."},{status:409});
 let body:Record<string,unknown>;try{body=await request.json();}catch{return NextResponse.json({error:"Некорректный JSON."},{status:400});}
 const displayName=typeof body.display_name==="string"?body.display_name.trim():"",email=typeof body.email==="string"?body.email.trim().toLowerCase():null,phone=typeof body.phone==="string"?body.phone.trim():null;
 if(!displayName||displayName.length>160)return NextResponse.json({error:"Имя контакта обязательно (до 160 символов)."},{status:422});
 if(email&&(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))return NextResponse.json({error:"Проверь адрес электронной почты."},{status:422});
 if(phone&&phone.length>40)return NextResponse.json({error:"Телефон слишком длинный."},{status:422});
 const {data,error}=await c.db.from("contacts").insert({organization_id:c.organizationId,display_name:displayName,email,phone,source:"manual",consent_status:"unknown"}).select("id,display_name,email,phone,source,consent_status,created_at").single();
 if(error||!data)return NextResponse.json({error:"Не удалось сохранить контакт. Проверь права доступа к CRM."},{status:500});
 return NextResponse.json({contact:data},{status:201});
}