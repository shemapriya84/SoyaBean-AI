import { db } from "hatchable";
import { resolveWorkspace } from "lib/workspace.js";
import { audit, num, fail } from "lib/common.js";
export const access="user";
export const methods=["GET","POST"];
const pct=(v,max)=>v==null||v===""?null:(Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=max?Number(v):NaN);
export default async function(req,res){
 const u=await resolveWorkspace(req);
 if(req.method==="GET"){
  const {rows}=await db.query("SELECT q.id,q.supplier_id,s.name,s.supplier_type,q.price_per_mt,q.transport_per_mt,(q.price_per_mt+q.transport_per_mt) AS landed_cost,q.available_mt,q.delivery_days,q.expires_on,q.moisture_pct,q.foreign_matter_pct,q.damaged_grain_pct,q.quality_tested_at,q.quality_certificate_ref FROM supplier_quotes q JOIN suppliers s ON s.id=q.supplier_id AND s.user_id=q.user_id WHERE q.user_id=$1 ORDER BY q.created_at DESC",[u]);
  return res.json({quotes:rows});
 }
 const b=req.body||{},price=num(b.price_per_mt,-1),available=num(b.available_mt,-1),moisture=pct(b.moisture_pct,100),foreignMatter=pct(b.foreign_matter_pct,100),damaged=pct(b.damaged_grain_pct,100);
 if(!b.supplier_id||price<=0||available<0||[moisture,foreignMatter,damaged].some(Number.isNaN))return fail(res,400,"Supplier, positive price, non-negative availability and quality percentages from 0 to 100 are required.");
 const own=await db.query("SELECT id FROM suppliers WHERE id=$1 AND user_id=$2 AND active=true",[b.supplier_id,u]);
 if(!own.rows.length)return fail(res,404,"Supplier not found.");
 const {rows}=await db.query("INSERT INTO supplier_quotes(user_id,supplier_id,price_per_mt,transport_per_mt,available_mt,delivery_days,expires_on,moisture_pct,foreign_matter_pct,damaged_grain_pct,quality_tested_at,quality_certificate_ref) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id",[u,b.supplier_id,price,num(b.transport_per_mt),available,Math.max(0,Math.floor(num(b.delivery_days))),b.expires_on||null,moisture,foreignMatter,damaged,b.quality_tested_at||null,String(b.quality_certificate_ref||"").slice(0,160)]);
 await audit(u,"created","supplier_quote",rows[0].id,{moisture_pct:moisture,foreign_matter_pct:foreignMatter,damaged_grain_pct:damaged});
 res.json({ok:true,id:rows[0].id});
}