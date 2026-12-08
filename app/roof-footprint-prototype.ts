import { fromArrayBuffer } from "geotiff";

const FEET_PER_METER = 3.280839895;
const SQFT_PER_M2 = 10.7639104167;
type Point = [number, number];
const SIMPLIFY_TOLERANCE_METERS = .6;
const MIN_EDGE_METERS = .9;
const MAX_AREA_VARIANCE = .02;

const distanceToLine = (point:Point,start:Point,end:Point) => {
  const dx=end[0]-start[0],dy=end[1]-start[1],length=dx*dx+dy*dy;
  if(!length)return Math.hypot(point[0]-start[0],point[1]-start[1]);
  const t=Math.max(0,Math.min(1,((point[0]-start[0])*dx+(point[1]-start[1])*dy)/length));
  return Math.hypot(point[0]-(start[0]+t*dx),point[1]-(start[1]+t*dy));
};

function simplifyOpen(points:Point[],tolerance:number):Point[]{
  if(points.length<=2)return points;
  let farthest=0,index=0;
  for(let i=1;i<points.length-1;i++){const value=distanceToLine(points[i],points[0],points[points.length-1]);if(value>farthest){farthest=value;index=i}}
  if(farthest<=tolerance)return [points[0],points[points.length-1]];
  const left=simplifyOpen(points.slice(0,index+1),tolerance),right=simplifyOpen(points.slice(index),tolerance);
  return [...left.slice(0,-1),...right];
}

function simplifyClosed(input:Point[],tolerance:number){
  const points=input.length>1&&input[0][0]===input[input.length-1][0]&&input[0][1]===input[input.length-1][1]?input.slice(0,-1):input;
  if(points.length<5)return points;
  let split=1,best=0;
  for(let i=1;i<points.length;i++){const value=Math.hypot(points[i][0]-points[0][0],points[i][1]-points[0][1]);if(value>best){best=value;split=i}}
  const first=simplifyOpen(points.slice(0,split+1),tolerance),second=simplifyOpen([...points.slice(split),points[0]],tolerance);
  return [...first.slice(0,-1),...second.slice(0,-1)];
}

function polygonArea(points:Point[]){let sum=0;for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length];sum+=a[0]*b[1]-b[0]*a[1]}return Math.abs(sum)/2}
function areaIsSafe(points:Point[],referenceArea:number){return points.length>=4&&Math.abs(polygonArea(points)-referenceArea)/Math.max(referenceArea,.001)<=MAX_AREA_VARIANCE}
function simplifyWithAreaGuard(points:Point[]){
  const referenceArea=polygonArea(points);
  for(const tolerance of [SIMPLIFY_TOLERANCE_METERS,.45,.3]){const candidate=simplifyClosed(points,tolerance);if(areaIsSafe(candidate,referenceArea))return candidate}
  return simplifyClosed(points,.2);
}
function mergeShortEdges(input:Point[],referenceArea:number){
  let points=[...input],changed=true,passes=0;
  while(changed&&points.length>4&&passes++<100){changed=false;for(let i=0;i<points.length;i++){
    const previous=points[(i-1+points.length)%points.length],current=points[i],next=points[(i+1)%points.length];
    if(Math.hypot(current[0]-previous[0],current[1]-previous[1])>=MIN_EDGE_METERS&&Math.hypot(next[0]-current[0],next[1]-current[1])>=MIN_EDGE_METERS)continue;
    const candidate=points.filter((_,index)=>index!==i),deviation=distanceToLine(current,previous,next);
    if(deviation<=.75&&areaIsSafe(candidate,referenceArea)){points=candidate;changed=true;break}
  }}
  return points;
}
function lineIntersection(originA:Point,directionA:Point,originB:Point,directionB:Point):Point|null{
  const cross=directionA[0]*directionB[1]-directionA[1]*directionB[0];if(Math.abs(cross)<1e-6)return null;
  const dx=originB[0]-originA[0],dy=originB[1]-originA[1],t=(dx*directionB[1]-dy*directionB[0])/cross;
  return [originA[0]+t*directionA[0],originA[1]+t*directionA[1]];
}
function snapNearRightAngles(input:Point[],referenceArea:number){
  let points=[...input];
  for(let i=0;i<points.length;i++){
    const previous=points[(i-1+points.length)%points.length],current=points[i],next=points[(i+1)%points.length],incoming:[number,number]=[previous[0]-current[0],previous[1]-current[1]],outgoing:[number,number]=[next[0]-current[0],next[1]-current[1]],inLength=Math.hypot(...incoming),outLength=Math.hypot(...outgoing);
    if(!inLength||!outLength)continue;const cosine=Math.max(-1,Math.min(1,(incoming[0]*outgoing[0]+incoming[1]*outgoing[1])/(inLength*outLength))),angle=Math.acos(cosine)*180/Math.PI;if(angle<82||angle>98)continue;
    let candidate:Point|null=null;
    if(inLength>=outLength){const direction:[number,number]=[(current[0]-previous[0])/inLength,(current[1]-previous[1])/inLength];candidate=lineIntersection(previous,direction,next,[-direction[1],direction[0]])}
    else{const direction:[number,number]=[(current[0]-next[0])/outLength,(current[1]-next[1])/outLength];candidate=lineIntersection(next,direction,previous,[-direction[1],direction[0]])}
    if(!candidate||Math.hypot(candidate[0]-current[0],candidate[1]-current[1])>.4)continue;const trial=points.map((point,index)=>index===i?candidate!:point);if(areaIsSafe(trial,referenceArea))points=trial;
  }
  return points;
}

function selectComponent(mask:ArrayLike<number>,width:number,height:number,startX:number,startY:number){
  const valid=(index:number)=>Number(mask[index])>0;
  let seed=-1,best=Infinity;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const index=y*width+x;if(!valid(index))continue;const value=Math.hypot(x-startX,y-startY);if(value<best){best=value;seed=index}}
  if(seed<0)return new Set<number>();
  const selected=new Set<number>([seed]),queue=[seed];
  for(let cursor=0;cursor<queue.length;cursor++){
    const index=queue[cursor],x=index%width,y=Math.floor(index/width);
    for(const [nx,ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){const next=ny*width+nx;if(nx>=0&&nx<width&&ny>=0&&ny<height&&!selected.has(next)&&valid(next)){selected.add(next);queue.push(next)}}
  }
  return selected;
}

function traceBoundary(selected:Set<number>,width:number){
  const edges=new Map<string,Point[]>(),add=(a:Point,b:Point)=>{const key=`${a[0]},${a[1]}`;edges.set(key,[...(edges.get(key)||[]),b])};
  for(const index of selected){const x=index%width,y=Math.floor(index/width);if(!selected.has(index-width))add([x,y],[x+1,y]);if(!selected.has(index+1))add([x+1,y],[x+1,y+1]);if(!selected.has(index+width))add([x+1,y+1],[x,y+1]);if(!selected.has(index-1))add([x,y+1],[x,y])}
  if(!edges.size)return [] as Point[];
  const start=[...edges.keys()][0],points:Point[]=[];let key=start;
  for(let count=0;count<=edges.size;count++){const [x,y]=key.split(",").map(Number);points.push([x,y]);const next=edges.get(key)?.[0];if(!next)break;key=`${next[0]},${next[1]}`;if(key===start)break}
  return points;
}

function feetAndInches(meters:number){let inches=Math.round(meters*FEET_PER_METER*12),feet=Math.floor(inches/12);inches%=12;return `${feet}' ${inches}\"`}

function bmpDataUrl(rgb:ArrayLike<number>,width:number,height:number,crop:{x:number;y:number;width:number;height:number}){
  const scale=Math.min(1,900/crop.width),outWidth=Math.max(1,Math.round(crop.width*scale)),outHeight=Math.max(1,Math.round(crop.height*scale)),rowSize=Math.ceil(outWidth*3/4)*4,pixelBytes=rowSize*outHeight,bytes=new Uint8Array(54+pixelBytes),view=new DataView(bytes.buffer);
  bytes.set([0x42,0x4d]);view.setUint32(2,bytes.length,true);view.setUint32(10,54,true);view.setUint32(14,40,true);view.setInt32(18,outWidth,true);view.setInt32(22,outHeight,true);view.setUint16(26,1,true);view.setUint16(28,24,true);view.setUint32(34,pixelBytes,true);
  for(let oy=0;oy<outHeight;oy++)for(let ox=0;ox<outWidth;ox++){const sx=Math.min(width-1,crop.x+Math.floor(ox/scale)),sy=Math.min(height-1,crop.y+Math.floor(oy/scale)),source=(sy*width+sx)*3,target=54+(outHeight-1-oy)*rowSize+ox*3;bytes[target]=Number(rgb[source+2])||0;bytes[target+1]=Number(rgb[source+1])||0;bytes[target+2]=Number(rgb[source])||0}
  return `data:image/bmp;base64,${Buffer.from(bytes).toString("base64")}`;
}

export async function createReadOnlyFootprint(maskBuffer:ArrayBuffer,dsmBuffer:ArrayBuffer,rgbBuffer:ArrayBuffer){
  let maskImage,dsmImage,rgbImage;
  try{const [maskTiff,dsmTiff,rgbTiff]=await Promise.all([fromArrayBuffer(maskBuffer),fromArrayBuffer(dsmBuffer),fromArrayBuffer(rgbBuffer)]);[maskImage,dsmImage,rgbImage]=await Promise.all([maskTiff.getImage(),dsmTiff.getImage(),rgbTiff.getImage()])}catch(error){throw new Error(`GEOTIFF_PARSE_FAILED: ${error instanceof Error?error.message:"Google mask, DSM, or RGB data could not be parsed."}`)}
  const width=maskImage.getWidth(),height=maskImage.getHeight();let mask:ArrayLike<number>,dsm:ArrayLike<number>,rgb:ArrayLike<number>;
  try{[mask,dsm,rgb]=await Promise.all([maskImage.readRasters({interleave:true}),dsmImage.readRasters({interleave:true}),rgbImage.readRasters({interleave:true})]) as ArrayLike<number>[];}catch(error){throw new Error(`GEOTIFF_DECODE_FAILED: ${error instanceof Error?error.message:"Google raster pixels could not be decoded."}`)}
  const selected=selectComponent(mask,width,height,Math.floor(width/2),Math.floor(height/2));if(!selected.size)throw new Error("TARGET_BUILDING_NOT_FOUND: No rooftop-mask component was found near the selected property.");
  const raw=traceBoundary(selected,width);if(raw.length<4)throw new Error("PERIMETER_EXTRACTION_FAILED: The rooftop mask did not contain a usable outer perimeter.");
  const bbox=maskImage.getBoundingBox(),derivedX=Math.abs((bbox[2]-bbox[0])/width),derivedY=Math.abs((bbox[3]-bbox[1])/height),pixelX=derivedX>=.02&&derivedX<=5?derivedX:.1,pixelY=derivedY>=.02&&derivedY<=5?derivedY:.1;
  const metricRaw=raw.map(([x,y])=>[x*pixelX,y*pixelY] as Point),referenceArea=polygonArea(metricRaw),simplified=simplifyWithAreaGuard(metricRaw),merged=mergeShortEdges(simplified,referenceArea),cleaned=snapNearRightAngles(merged,referenceArea),polygon=cleaned.map(([x,y])=>[x/pixelX,y/pixelY] as Point);if(polygon.length<4)throw new Error("PERIMETER_SIMPLIFICATION_FAILED: The extracted outline could not be simplified safely.");
  const dsmWidth=dsmImage.getWidth(),dsmHeight=dsmImage.getHeight(),elevation=(point:Point)=>Number(dsm[Math.max(0,Math.min(dsmHeight-1,Math.round(point[1]/height*(dsmHeight-1))))*dsmWidth+Math.max(0,Math.min(dsmWidth-1,Math.round(point[0]/width*(dsmWidth-1))))]);
  const edges=polygon.map((start,index)=>{const end=polygon[(index+1)%polygon.length],dx=(end[0]-start[0])*pixelX,dy=(end[1]-start[1])*pixelY,z1=elevation(start),z2=elevation(end);if(!Number.isFinite(z1)||!Number.isFinite(z2))throw new Error(`DSM_ELEVATION_MISSING: Elevation was unavailable for perimeter edge ${index+1}.`);const lengthMeters=Math.hypot(dx,dy,z2-z1);return {index:index+1,start,end,lengthMeters,label:feetAndInches(lengthMeters),elevationChangeMeters:z2-z1}}).filter(edge=>edge.lengthMeters>=MIN_EDGE_METERS);
  const indices=[...selected],xs=indices.map(index=>index%width),ys=indices.map(index=>Math.floor(index/width)),padding=Math.max(20,Math.round(8/Math.max(.05,Math.min(pixelX,pixelY)))),minX=Math.max(0,Math.min(...xs)-padding),maxX=Math.min(width,Math.max(...xs)+padding),minY=Math.max(0,Math.min(...ys)-padding),maxY=Math.min(height,Math.max(...ys)+padding),crop={x:minX,y:minY,width:maxX-minX,height:maxY-minY};
  return {source:"GOOGLE_SOLAR_DATA_LAYERS_READ_ONLY",algorithmVersion:"v3_guarded_ortho",rawEdgeCount:raw.length,angleSnapToleranceDegrees:[82,98],simplificationToleranceMeters:SIMPLIFY_TOLERANCE_METERS,minimumEdgeMeters:MIN_EDGE_METERS,polygon,edges,groundAreaM2:selected.size*pixelX*pixelY,groundAreaSqFt:selected.size*pixelX*pixelY*SQFT_PER_M2,pixelSizeMeters:{x:pixelX,y:pixelY},crop,backgroundImage:bmpDataUrl(rgb,rgbImage.getWidth(),rgbImage.getHeight(),crop)};
}
