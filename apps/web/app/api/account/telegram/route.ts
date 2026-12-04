import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { resolveRequestAuth } from "@/lib/auth/request-auth";
import { decryptIntegrationSecret, encryptIntegrationSecret } from "@/lib/integrations/crypto";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const KIND="telegram_user";
async function context(request:Request){
 const auth=await resolveRequestAuth(request);
 if(!auth)return {response:NextResponse.json({error:"Требуется авторизация."},{status:401})};
 const supabase=auth.supabase;const user=auth.user;
 const organizationId=new URL(request.url).searchParams.get("organizationId")||"";
 if(!/^[0-9a-f-]{36}$/i.test(organizationId))return {response:NextResponse.json({error:"Не указано рабочее пространство."},{status:400})};
 const {data:membership}=await supabase.from("memberships").select("role").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(!membership)return {response:NextResponse.json({error:"Нет доступа к рабочему пространству."},{status:403})};
 if(!["owner","admin"].includes(membership.role))return {response:NextResponse.json({error:"Настраивать Telegram API может только владелец или администратор."},{status:403})};
 return {supabase,organizationId};
}
export async function GET(request:Request){
 const c=await context(request);if("response" in c)return c.response;
 const {data,error}=await c.supabase.from("integrations").select("id,label,status,external_account_id,secret_ref,metadata,created_at,updated_at").eq("organization_id",c.organizationId).eq("kind",KIND).maybeSingle();
 if(error)return NextResponse.json({error:"Не удалось загрузить Telegram-настройки."},{status:500});
 return NextResponse.json({configured:!!data,integration:data?{id:data.id,label:data.label,status:data.status,phone:data.external_account_id,username:data.metadata?.username||"",apiId:data.metadata?.apiId||"",hasApiHash:!!data.secret_ref,hasSession:!!data.metadata?.hasSession,profile:data.metadata?.profile||null,sessionError:data.metadata?.sessionError||null}:null});
}
export async function POST(request:Request){
 const c=await context(request);if("response" in c)return c.response;
 let body:any;try{body=await request.json()}catch{return NextResponse.json({error:"Некорректный JSON."},{status:400})}
 const {supabase,organizationId}=c;
 const {data:existing,error:findError}=await supabase.from("integrations").select("id,external_account_id,metadata").eq("organization_id",organizationId).eq("kind",KIND).maybeSingle();
 if(findError)return NextResponse.json({error:"Не удалось проверить существующие настройки."},{status:500});
 let previous:any={};
 if(existing){
  const {data:secret,error}=await supabase.from("integration_secrets").select("nonce,ciphertext").eq("organization_id",organizationId).eq("integration_id",existing.id).maybeSingle();
  if(error||!secret)return NextResponse.json({error:"Сохранённый Telegram credential не найден."},{status:409});
  try{previous=JSON.parse(decryptIntegrationSecret(secret.nonce,secret.ciphertext,organizationId,KIND))}catch{return NextResponse.json({error:"Не удалось расшифровать сохранённые данные. Проверьте ключ шифрования сервера."},{status:500})}
 }
 const apiId=String(body.apiId??existing?.metadata?.apiId??"").trim();
 const apiHash=String(body.apiHash??"").trim().toLowerCase()||previous.apiHash||"";
 const phone=String(body.phone??existing?.external_account_id??"").trim();
 const username=String(body.username??existing?.metadata?.username??"").trim().replace(/^@/,"");
 const sessionInput=String(body.sessionString??"").trim();
 const sessionString=sessionInput||previous.sessionString||"";
 if(!/^\d{5,10}$/.test(apiId))return NextResponse.json({error:"API ID должен содержать от 5 до 10 цифр."},{status:422});
 if(!/^[a-f0-9]{32}$/.test(apiHash))return NextResponse.json({error:"Введите API Hash из 32 символов (hex). При обновлении можно оставить поле пустым."},{status:422});
 if(!/^\+[1-9]\d{7,14}$/.test(phone))return NextResponse.json({error:"Укажите телефон в международном формате, например +380XXXXXXXXX."},{status:422});
 if(username&&!/^[A-Za-z0-9_]{5,32}$/.test(username))return NextResponse.json({error:"Проверьте Telegram username."},{status:422});
 if(sessionString.length>8192)return NextResponse.json({error:"Session string слишком длинная."},{status:422});
 let encrypted;try{encrypted=encryptIntegrationSecret(JSON.stringify({apiId,apiHash,phone,username,sessionString}),organizationId,KIND)}catch{return NextResponse.json({error:"Серверное шифрование credentials не настроено."},{status:503})}
 const integrationId=existing?.id||randomUUID(),secretId=randomUUID(),now=new Date().toISOString();
 if(existing){
  const {error:secretError}=await supabase.from("integration_secrets").upsert({id:secretId,organization_id:organizationId,integration_id:integrationId,nonce:encrypted.nonce,ciphertext:encrypted.ciphertext,key_version:1,updated_at:now},{onConflict:"integration_id"});
  if(secretError)return NextResponse.json({error:"Не удалось сохранить зашифрованные credentials."},{status:500});
  const {error:updateError}=await supabase.from("integrations").update({external_account_id:phone,secret_ref:secretId,status:"configured",label:username?"@"+username:"Telegram account",metadata:{...(existing?.metadata||{}),apiId,username:username||null,hasSession:!!sessionString,credentialType:"telegram-mtproto",sessionError:sessionString?null:(existing?.metadata?.sessionError||null)},last_tested_at:null,updated_at:now}).eq("id",integrationId).eq("organization_id",organizationId);
  if(updateError)return NextResponse.json({error:"Секрет сохранён, но запись интеграции не обновилась."},{status:500});
 }else{
  const {error:insertError}=await supabase.from("integrations").insert({id:integrationId,organization_id:organizationId,kind:KIND,external_account_id:phone,secret_ref:secretId,status:"configured",label:username?"@"+username:"Telegram account",metadata:{...(existing?.metadata||{}),apiId,username:username||null,hasSession:!!sessionString,credentialType:"telegram-mtproto",sessionError:sessionString?null:(existing?.metadata?.sessionError||null)},last_tested_at:null,created_at:now,updated_at:now});
  if(insertError)return NextResponse.json({error:"Не удалось создать Telegram-подключение."},{status:500});
  const {error:secretError}=await supabase.from("integration_secrets").insert({id:secretId,organization_id:organizationId,integration_id:integrationId,nonce:encrypted.nonce,ciphertext:encrypted.ciphertext,key_version:1});
  if(secretError){await supabase.from("integrations").delete().eq("id",integrationId).eq("organization_id",organizationId);return NextResponse.json({error:"Не удалось сохранить зашифрованные credentials."},{status:500})}
 }
 return NextResponse.json({ok:true,status:"configured",message:"Данные Telegram API зашифрованы и сохранены. Авторизация аккаунта ещё не проверялась."});
}
