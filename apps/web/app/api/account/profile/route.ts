import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
export async function PATCH(request:Request){
 const supabase=await createClient();
 const {data:{user},error:authError}=await supabase.auth.getUser();
 if(authError||!user)return NextResponse.json({error:"Требуется авторизация."},{status:401});
 let body:any;try{body=await request.json()}catch{return NextResponse.json({error:"Некорректный запрос."},{status:400})}
 const displayName=typeof body.displayName==="string"?body.displayName.trim():"";
 if(!displayName||displayName.length>80)return NextResponse.json({error:"Имя должно содержать от 1 до 80 символов."},{status:400});
 const {error:dbError}=await supabase.from("users").update({display_name:displayName}).eq("id",user.id);
 if(dbError)return NextResponse.json({error:"Ошибка сохранения профиля: "+dbError.message},{status:400});
 const {error:authUpdateError}=await supabase.auth.updateUser({data:{...user.user_metadata,full_name:displayName}});
 if(authUpdateError)return NextResponse.json({error:"Имя сохранено в базе, но Auth-профиль не обновлён: "+authUpdateError.message},{status:400});
 return NextResponse.json({ok:true});
}