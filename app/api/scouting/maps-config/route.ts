import { NextRequest, NextResponse } from "next/server";

export async function GET(request:NextRequest){
 const user=request.headers.get("oai-authenticated-user-id");
 if(!user)return NextResponse.json({error:"Authentication required."},{status:401});
 const key=process.env.GOOGLE_MAPS_BROWSER_API_KEY||process.env.GOOGLE_MAPS_API_KEY||process.env.GOOGLE_ROOF_API_KEY;
 if(!key)return NextResponse.json({error:"Google Maps is not configured."},{status:503});
 return NextResponse.json({key},{headers:{"cache-control":"private, no-store"}});
}
