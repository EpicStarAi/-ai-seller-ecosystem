import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
export async function GET(request:Request){
 const url=new URL(request.url),origin=process.env.NEXT_PUBLIC_SITE_URL||url.origin,code=url.searchParams.get("code"),next=url.searchParams.get("next");
 const safeNext=next&&next.startsWith("/")&&!next.startsWith("//")?next:"/";
 if(url.searchParams.has("error")){
  const reason=url.searchParams.get("error_code")==="otp_expired"?"otp_expired":"callback_failed";
  return NextResponse.redirect(new URL(`/login?error=auth_callback&reason=${reason}`,origin));
 }
 if(code){const supabase=await createClient();const {error}=await supabase.auth.exchangeCodeForSession(code);if(!error)return NextResponse.redirect(new URL(safeNext,origin));return NextResponse.redirect(new URL("/login?error=auth_callback&reason=exchange_failed",origin));}
 return NextResponse.redirect(new URL("/login?error=auth_callback&reason=missing_code",origin));
}