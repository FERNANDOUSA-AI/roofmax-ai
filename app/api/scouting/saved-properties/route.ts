import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { ensureCanvassSchema, ensureCrmSchema, getDb } from "../../../../db";
import { properties, propertyTrash } from "../../../../db/schema";

function roofBounds(value:string|null){try{return value?JSON.parse(value):null}catch{return null}}

export async function GET(request:NextRequest){
 const user=request.headers.get("oai-authenticated-user-id");
 if(!user)return NextResponse.json({error:"Authentication required."},{status:401});
 try{
  await ensureCrmSchema();
  await ensureCanvassSchema();
  const db=getDb(),[rows,trash]=await Promise.all([db.select().from(properties).where(eq(properties.createdBy,user)),db.select().from(propertyTrash).where(eq(propertyTrash.createdBy,user))]),trashed=new Set(trash.map(item=>item.propertyId));
  const saved=rows.filter(item=>!item.deletedAt&&!trashed.has(item.id)&&(item.scoutedAt||item.mapRoofBoundsJson||item.canvassService)&&Number.isFinite(Number(item.latitude))&&Number.isFinite(Number(item.longitude))).map(item=>({id:item.id,customerId:item.customerId,address:item.propertyAddress,latitude:Number(item.latitude),longitude:Number(item.longitude),scoutedAt:item.scoutedAt,scoutStatus:"prospect" as const,canvassService:item.canvassService||null,roofBounds:roofBounds(item.mapRoofBoundsJson)}));
  return NextResponse.json({properties:saved},{headers:{"Cache-Control":"no-store, no-cache, must-revalidate"}});
 }catch(error){console.error("Saved scouting map feed failed",error instanceof Error?error.message:"Unknown error");return NextResponse.json({error:"Saved scouting properties could not be loaded."},{status:500})}
}
