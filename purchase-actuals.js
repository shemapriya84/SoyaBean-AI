import { db } from "hatchable";
import { resolveWorkspace } from "lib/workspace.js";
import { num, fail } from "lib/common.js";
export const access="user";
export const methods=["GET","POST"];
const pct=(v,max)=>v==null||v===""?null:(Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=max?Number(v):NaN);
export default async function(req,res){
 const u=await resolveWorkspace(req);
 if(req.method==="GET"){
  const {rows}=await db.query("SELECT a.*,s.name AS supplier_name FROM purchase_actuals a LEFT JOIN suppliers s ON s.id=a.supplier_id AND s.user_id=a.user_id WHERE a.user_id=$1 ORDER BY a.purchased_on DESC LIMIT 500",[u]);
  return res.json({actuals:rows});
 }
 const b=req.body||{},qty=num(b.quantity_mt,-1),price=num(b.price_per_mt,-1),transport=num(b.transport_per_mt,0);
 const moisture=pct(b.moisture_pct,100),foreignMatter=pct(b.foreign_matter_pct,100),damaged=pct(b.damaged_grain_pct,100);
 if(!b.purchased_on||qty<=0||price<=0||transport<0||[moisture,foreignMatter,damaged].some(Number.isNaN))return fail(res,400,"Valid purchase date, positive quantity/price, non-negative transport and quality percentages from 0 to 100 are required.");
 if(b.supplier_id){const s=await db.query("SELECT id FROM suppliers WHERE id=$1 AND user_id=$2",[b.supplier_id,u]);if(!s.rows.length)return fail(res,404,"Supplier not found in this workspace.");}
 const {rows}=await db.query("INSERT INTO purchase_actuals(user_id,plan_id,supplier_id,purchased_on,quantity_mt,price_per_mt,transport_per_mt,moisture_pct,foreign_matter_pct,damaged_grain_pct,invoice_ref,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id",[u,b.plan_id||null,b.supplier_id||null,b.purchased_on,qty,price,transport,moisture,foreignMatter,damaged,String(b.invoice_ref||"").slice(0,120),String(b.notes||"").slice(0,1000),req.user.id]);
 res.json({ok:true,id:rows[0].id,landed_cost_per_mt:price+transport});
}