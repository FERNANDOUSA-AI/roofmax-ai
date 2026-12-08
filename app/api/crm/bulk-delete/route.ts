import { NextRequest,NextResponse } from "next/server";
import { env } from "cloudflare:workers";
import { ensureEstimateCrmSchema } from "../../../../db";

type Target={type:"property"|"customer";id:string};
export async function POST(request:NextRequest){
  const user=request.headers.get("oai-authenticated-user-id");if(!user)return NextResponse.json({error:"Authentication required."},{status:401});
  try{
    const body=await request.json() as {targets?:Target[]},targets=(body.targets||[]).filter(item=>(item.type==="property"||item.type==="customer")&&/^[a-zA-Z0-9-]{8,80}$/.test(item.id));
    if(!targets.length)return NextResponse.json({error:"Select at least one property or customer."},{status:400});
    if(targets.length>500)return NextResponse.json({error:"Delete no more than 500 records at once."},{status:400});
    await ensureEstimateCrmSchema();
    const propertyIds=new Set(targets.filter(item=>item.type==="property").map(item=>item.id)),customerIds=[...new Set(targets.filter(item=>item.type==="customer").map(item=>item.id))];
    for(const customerId of customerIds){const rows=await env.DB.prepare("SELECT id FROM properties WHERE customer_id = ? AND created_by = ?").bind(customerId,user).all<{id:string}>();for(const row of rows.results)propertyIds.add(row.id)}
    const statements:any[]=[];
    for(const id of propertyIds){statements.push(env.DB.prepare("DELETE FROM property_trash WHERE property_id = ? AND created_by = ?").bind(id,user),env.DB.prepare("DELETE FROM estimates WHERE property_id = ? AND created_by = ?").bind(id,user),env.DB.prepare("DELETE FROM activities WHERE property_id = ? AND created_by = ?").bind(id,user),env.DB.prepare("DELETE FROM tasks WHERE property_id = ? AND created_by = ?").bind(id,user),env.DB.prepare("DELETE FROM properties WHERE id = ? AND created_by = ?").bind(id,user))}
    for(const id of customerIds){statements.push(env.DB.prepare("DELETE FROM estimates WHERE customer_id = ? AND created_by = ?").bind(id,user),env.DB.prepare("DELETE FROM activities WHERE customer_id = ? AND created_by = ?").bind(id,user),env.DB.prepare("DELETE FROM tasks WHERE customer_id = ? AND created_by = ?").bind(id,user),env.DB.prepare("DELETE FROM customer_phones WHERE customer_id IN (SELECT id FROM customers WHERE id = ? AND created_by = ?)").bind(id,user),env.DB.prepare("DELETE FROM customer_emails WHERE customer_id IN (SELECT id FROM customers WHERE id = ? AND created_by = ?)").bind(id,user),env.DB.prepare("DELETE FROM customers WHERE id = ? AND created_by = ?").bind(id,user))}
    if(statements.length)await env.DB.batch(statements);
    return NextResponse.json({ok:true,deleted:{properties:propertyIds.size,customers:customerIds.length}});
  }catch(error){console.error("Permanent bulk deletion failed",error instanceof Error?error.message:"Unknown error");return NextResponse.json({error:"The selected records could not be permanently deleted."},{status:500})}
}
