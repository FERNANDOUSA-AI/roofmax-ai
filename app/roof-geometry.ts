import { fromArrayBuffer } from "geotiff";

export const GEOMETRY_VERSION = 1;
export const SQFT_PER_M2 = 10.7639104167;
type Point = [number, number];

const distance = (a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function simplify(points:Point[], tolerance:number):Point[]{
  if(points.length<4)return points;
  const first=points[0],last=points[points.length-1];let max=0,index=0;
  const dx=last[0]-first[0],dy=last[1]-first[1],den=dx*dx+dy*dy;
  for(let i=1;i<points.length-1;i++){const t=den?Math.max(0,Math.min(1,((points[i][0]-first[0])*dx+(points[i][1]-first[1])*dy)/den)):0;const d=distance(points[i],[first[0]+t*dx,first[1]+t*dy]);if(d>max){max=d;index=i}}
  if(max>tolerance){const left:Point[]=simplify(points.slice(0,index+1),tolerance),right:Point[]=simplify(points.slice(index),tolerance);return [...left.slice(0,-1),...right]}
  return [first,last];
}

function component(mask:ArrayLike<number>,width:number,height:number,startX:number,startY:number,searchRadius=20){
  const valid=(i:number)=>Number(mask[i])>0;
  let seed=startY*width+startX;
  if(!valid(seed)){let best=-1,bestD=Infinity;for(let i=0;i<width*height;i++){if(!valid(i))continue;const x=i%width,y=Math.floor(i/width),d=Math.hypot(x-startX,y-startY);if(d<=searchRadius&&d<bestD){best=i;bestD=d}}seed=best}
  if(seed<0)return new Set<number>();
  const seen=new Set<number>([seed]),queue=[seed];
  for(let q=0;q<queue.length;q++){const i=queue[q],x=i%width,y=Math.floor(i/width);for(const n of [i-1,i+1,i-width,i+width]){const nx=n%width,ny=Math.floor(n/width);if(n>=0&&n<width*height&&Math.abs(nx-x)+Math.abs(ny-y)===1&&!seen.has(n)&&valid(n)){seen.add(n);queue.push(n)}}}
  return seen;
}

function boundary(component:Set<number>,width:number){
  const edges=new Map<string,Point>(),add=(a:Point,b:Point)=>edges.set(`${a[0]},${a[1]}`,b);
  for(const i of component){const x=i%width,y=Math.floor(i/width);if(!component.has(i-width))add([x,y],[x+1,y]);if(!component.has(i+1))add([x+1,y],[x+1,y+1]);if(!component.has(i+width))add([x+1,y+1],[x,y+1]);if(!component.has(i-1))add([x,y+1],[x,y])}
  if(!edges.size)return [] as Point[];const start=[...edges.keys()][0],points:Point[]=[];let key=start;
  for(let i=0;i<edges.size+1;i++){const [x,y]=key.split(",").map(Number);points.push([x,y]);const next=edges.get(key);if(!next)break;key=`${next[0]},${next[1]}`;if(key===start){points.push(next);break}}
  return points;
}

function triangleArea(a:[number,number,number],b:[number,number,number],c:[number,number,number]){const u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],v=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];return Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2}

type PerimeterGeometry={version:number;source:string;polygon:Point[];groundAreaM2:number;pixelSizeMeters:{x:number;y:number};maskPixels:number;bounds:number[];perimeterStatus:"COMPLETE"};

export async function extractRoofGeometry(maskBuffer:ArrayBuffer,dsmBuffer:ArrayBuffer,latitude:number,longitude:number,onPerimeter?:(geometry:PerimeterGeometry)=>Promise<void>){
  let maskTiff,dsmTiff,maskImage,dsmImage;
  try{[maskTiff,dsmTiff]=await Promise.all([fromArrayBuffer(maskBuffer),fromArrayBuffer(dsmBuffer)]);[maskImage,dsmImage]=await Promise.all([maskTiff.getImage(),dsmTiff.getImage()])}catch(error){throw new Error(`GEOTIFF_PARSE_FAILED: ${error instanceof Error?error.message:"GeoTIFF headers could not be parsed."}`)}
  const width=maskImage.getWidth(),height=maskImage.getHeight(),bbox=maskImage.getBoundingBox();
  let mask:ArrayLike<number>;try{mask=(await maskImage.readRasters({interleave:true})) as ArrayLike<number>}catch(error){throw new Error(`BUILDING_MASK_MISSING: ${error instanceof Error?error.message:"Building mask pixels could not be decoded."}`)}
  const metersPerLon=111320*Math.cos(latitude*Math.PI/180),metersPerLat=111320;
  const derivedPixelX=Math.abs((bbox[2]-bbox[0])*metersPerLon/width),derivedPixelY=Math.abs((bbox[3]-bbox[1])*metersPerLat/height);
  // Google Data Layers was requested at 0.1 m/pixel. Some GeoTIFFs expose a
  // projected/axis-swapped bounding box that cannot be treated as lon/lat.
  // Never let an invalid georeference turn a residential roof into trillions
  // of square feet; retain raster geometry at the requested physical scale.
  const pixelX=derivedPixelX>=.02&&derivedPixelX<=10?derivedPixelX:.1,pixelY=derivedPixelY>=.02&&derivedPixelY<=10?derivedPixelY:.1;
  const sx=Math.max(0,Math.min(width-1,Math.floor((longitude-bbox[0])/(bbox[2]-bbox[0])*width))),sy=Math.max(0,Math.min(height-1,Math.floor((bbox[3]-latitude)/(bbox[3]-bbox[1])*height)));
  const searchRadius=Math.max(20,Math.ceil(30/Math.max(.05,Math.min(pixelX,pixelY))));let selected=component(mask,width,height,sx,sy,searchRadius);
  // Data Layers is requested around the verified Building Insights center. Some
  // Google mask GeoTIFFs do not expose a usable geographic transform, so use
  // the raster center only when the georeferenced lookup cannot find a roof.
  if(!selected.size)selected=component(mask,width,height,Math.floor(width/2),Math.floor(height/2),searchRadius);
  if(!selected.size)throw new Error(`TARGET_BUILDING_NOT_FOUND: No roof mask was found near the verified building center (mask ${width}x${height}, target pixel ${sx},${sy}).`);
  const raw=boundary(selected,width);if(raw.length<4)throw new Error("GEOMETRY_EXTRACTION_FAILED: Google's building mask did not contain a usable roof boundary.");
  const polygon=simplify(raw.map(([x,y])=>[x*pixelX,y*pixelY] as Point),Math.max(.15,Math.min(pixelX,pixelY)*1.2));
  const ground=selected.size*pixelX*pixelY,perimeter:PerimeterGeometry={version:GEOMETRY_VERSION,source:"GOOGLE_SOLAR_BUILDING_MASK",polygon,groundAreaM2:ground,pixelSizeMeters:{x:pixelX,y:pixelY},maskPixels:selected.size,bounds:bbox,perimeterStatus:"COMPLETE"};
  if(onPerimeter)await onPerimeter(perimeter);
  const dsmWidth=dsmImage.getWidth(),dsmHeight=dsmImage.getHeight(),dsmBox=dsmImage.getBoundingBox();
  let dsm:ArrayLike<number>;try{dsm=(await dsmImage.readRasters({interleave:true})) as ArrayLike<number>}catch(error){throw new Error(`DSM_MISSING: ${error instanceof Error?error.message:"DSM pixels could not be decoded."}`)}let surface=0;
  const elevation=(lon:number,lat:number)=>{const x=Math.max(0,Math.min(dsmWidth-1,Math.round((lon-dsmBox[0])/(dsmBox[2]-dsmBox[0])*(dsmWidth-1)))),y=Math.max(0,Math.min(dsmHeight-1,Math.round((dsmBox[3]-lat)/(dsmBox[3]-dsmBox[1])*(dsmHeight-1))));return Number(dsm[y*dsmWidth+x])};
  for(const i of selected){const x=i%width,y=Math.floor(i/width);if(x>=width-1||y>=height-1)continue;const lon=bbox[0]+x/width*(bbox[2]-bbox[0]),lat=bbox[3]-y/height*(bbox[3]-bbox[1]);const z00=elevation(lon,lat),z10=elevation(lon+(bbox[2]-bbox[0])/width,lat),z01=elevation(lon,lat-(bbox[3]-bbox[1])/height),z11=elevation(lon+(bbox[2]-bbox[0])/width,lat-(bbox[3]-bbox[1])/height);if([z00,z10,z01,z11].every(Number.isFinite)){surface+=triangleArea([0,0,z00],[pixelX,0,z10],[0,pixelY,z01])+triangleArea([pixelX,0,z10],[pixelX,pixelY,z11],[0,pixelY,z01])}}
  if(!surface||surface<ground*.95||surface>ground*3)throw new Error(`SURFACE_AREA_CALCULATION_FAILED: DSM surface ${surface.toFixed(2)} m² is not defensible against mask ground area ${ground.toFixed(2)} m².`);
  return {...perimeter,source:"GOOGLE_SOLAR_BUILDING_MASK_DSM",surfaceAreaM2:surface};
}

export function geometrySvg(geometry:{polygon:Point[];surfaceAreaM2:number}){const p=geometry.polygon;if(!p?.length)return null;const xs=p.map(v=>v[0]),ys=p.map(v=>v[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),scale=Math.min(440/Math.max(1,maxX-minX),250/Math.max(1,maxY-minY)),points=p.map(([x,y])=>`${(30+(x-minX)*scale).toFixed(1)},${(25+(y-minY)*scale).toFixed(1)}`).join(" ");return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 310" role="img" aria-label="Measured roof geometry" data-geometry-source="roof-polygons"><rect width="500" height="310" fill="white"/><polygon points="${points}" fill="#1711ee22" stroke="#1711ee" stroke-width="3" vector-effect="non-scaling-stroke"/><text x="250" y="294" text-anchor="middle" font-family="Arial" font-size="17" font-weight="700" fill="#111827">${(geometry.surfaceAreaM2*SQFT_PER_M2/100).toFixed(2)} SQ · Google mask + DSM</text></svg>`}
