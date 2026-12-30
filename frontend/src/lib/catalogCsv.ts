export type CatalogCsvProduct = {title:string;destination_url:string;price_inr?:number;mrp_inr?:number;image_url?:string;description?:string;category?:string;subcategory?:string;coupon_code?:string};

function parseRow(line:string):string[]{const fields:string[]=[];let value="";let quoted=false;for(let i=0;i<line.length;i+=1){const char=line[i];if(char==='"'&&line[i+1]==='"'&&quoted){value+='"';i+=1}else if(char==='"'){quoted=!quoted}else if(char===","&&!quoted){fields.push(value.trim());value=""}else value+=char}fields.push(value.trim());return fields}
function numberValue(value:string|undefined):number|undefined{if(!value)return undefined;const parsed=Number(value.replace(/[₹,\s]/g,""));return Number.isFinite(parsed)?parsed:undefined}

/** Accept a header CSV with title,url,price,mrp,image,description,category,subcategory,coupon columns. */
export function parseCatalogCsv(raw:string):CatalogCsvProduct[]{
 const lines=raw.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);if(!lines.length)return [];
 const first=parseRow(lines[0]).map(x=>x.toLowerCase().replace(/[^a-z0-9]+/g,"_"));const hasHeader=first.some(x=>["title","name","destination_url","url","product_url"].includes(x));const header=hasHeader?first:["title","destination_url","price_inr","mrp_inr","image_url","description","category","subcategory","coupon_code"];
 const result:CatalogCsvProduct[]=[];
 for(const line of lines.slice(hasHeader?1:0)){const fields=parseRow(line);const row=Object.fromEntries(header.map((name,index)=>[name,fields[index]??""]));const title=String(row.title||row.name||"").trim();const url=String(row.destination_url||row.product_url||row.url||"").trim();if(!title||!url)continue;const price=numberValue(row.price_inr||row.sale_price||row.price);const mrp=numberValue(row.mrp_inr||row.mrp);result.push({title,destination_url:url,...(price===undefined?{}:{price_inr:price}),...(mrp===undefined?{}:{mrp_inr:mrp}),image_url:row.image_url||row.image||"",description:row.description||"",category:row.category||"Featured",subcategory:row.subcategory||"",coupon_code:row.coupon_code||row.coupon||""})}
 return result;
}
