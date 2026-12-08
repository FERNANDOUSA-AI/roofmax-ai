import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { ensureCrmSchema, getDb } from "../../../db";
import { properties } from "../../../db/schema";
import { createReadOnlyFootprint } from "../../roof-footprint-prototype";

const googleError=(value:any,fallback:string)=>value?.error?.message||fallback;
const layerUrl=(value:string,key:string)=>{const url=new URL(value);if(!url.searchParams.has("key"))url.searchParams.set("key",key);return url};
async function readOptionalCache(cacheKey:Request){
  try{const cache=(globalThis as any).caches?.default;if(!cache)return null;return await cache.match(cacheKey)}catch(error){console.info("Roof footprint cache unavailable; continuing without cache",error instanceof Error?error.message:"Cache access denied");return null}
}
async function writeOptionalCache(cacheKey:Request,result:unknown){
  try{const cache=(globalThis as any).caches?.default;if(!cache)return;await cache.put(cacheKey,new Response(JSON.stringify(result),{headers:{"content-type":"application/json","cache-control":"private, max-age=86400"}}))}catch(error){console.info("Roof footprint cache write unavailable; preview remains read-only",error instanceof Error?error.message:"Cache access denied")}
}

export async function GET(request:NextRequest){
  const user=request.headers.get("oai-authenticated-user-id");if(!user)return NextResponse.json({error:"Authentication required."},{status:401});
  const propertyId=request.nextUrl.searchParams.get("propertyId");if(!propertyId)return NextResponse.json({error:"Selected property id is required."},{status:400});
  const key=process.env.GOOGLE_ROOF_API_KEY||process.env.GOOGLE_MAPS_API_KEY;if(!key)return NextResponse.json({error:"DATA_LAYERS_NOT_CONFIGURED: Google Solar Data Layers is not configured."},{status:503});
  try{
    await ensureCrmSchema();const [property]=await getDb().select().from(properties).where(and(eq(properties.id,propertyId),eq(properties.createdBy,user)));
    if(!property)return NextResponse.json({error:"Selected property not found."},{status:404});
    const latitude=Number(property.latitude),longitude=Number(property.longitude);if(!Number.isFinite(latitude)||!Number.isFinite(longitude))return NextResponse.json({error:"PROPERTY_COORDINATES_MISSING: This property has no saved map coordinates."},{status:422});
    const cacheKey=new Request(`https://roofmax.internal/footprint/v3-guarded-ortho/${encodeURIComponent(user)}/${property.id}`),cached=await readOptionalCache(cacheKey);
    if(cached){const data=await cached.json();return NextResponse.json({...data,cached:true},{headers:{"cache-control":"private, max-age=300"}})}
    const url=new URL("https://solar.googleapis.com/v1/dataLayers:get");url.searchParams.set("location.latitude",String(latitude));url.searchParams.set("location.longitude",String(longitude));url.searchParams.set("radiusMeters","40");url.searchParams.set("view","IMAGERY_LAYERS");url.searchParams.set("requiredQuality","MEDIUM");url.searchParams.set("pixelSizeMeters","0.1");url.searchParams.set("key",key);
    const response=await fetch(url),layers=await response.json() as any;if(!response.ok)throw new Error(`DATA_LAYERS_FAILED: ${googleError(layers,"Google did not return Data Layers for this property.")}`);
    if(!layers.maskUrl)throw new Error("BUILDING_MASK_URL_MISSING: Google did not return a rooftop mask URL.");if(!layers.dsmUrl)throw new Error("DSM_URL_MISSING: Google did not return a DSM URL.");if(!layers.rgbUrl)throw new Error("RGB_URL_MISSING: Google did not return an aerial imagery URL.");
    const downloads=await Promise.all([fetch(layerUrl(layers.maskUrl,key)),fetch(layerUrl(layers.dsmUrl,key)),fetch(layerUrl(layers.rgbUrl,key))]);for(const [index,item] of downloads.entries())if(!item.ok)throw new Error(`${["BUILDING_MASK","DSM","RGB"][index]}_DOWNLOAD_FAILED: Google returned HTTP ${item.status}.`);
    const [mask,dsm,rgb]=await Promise.all(downloads.map(item=>item.arrayBuffer())),footprint=await createReadOnlyFootprint(mask,dsm,rgb),result={propertyId:property.id,address:property.propertyAddress,cached:false,...footprint};
    await writeOptionalCache(cacheKey,result);
    return NextResponse.json(result,{headers:{"cache-control":"private, max-age=300"}});
  }catch(error){const message=error instanceof Error?error.message:"UNKNOWN_FOOTPRINT_ERROR: The perimeter preview could not be generated.";console.error("Read-only roof footprint preview failed",{propertyId,message});return NextResponse.json({error:message},{status:422})}
}
