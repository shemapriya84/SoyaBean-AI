import { db } from "hatchable";
import { resolveWorkspace } from "lib/workspace.js";
export const access="user";
export const methods=["GET"];
const csv=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
export default async function(req,res){
 const [prices,suppliers,plans,approvals,inventory]=await Promise.all([
 db.query("SELECT observed_on,market,location,price_per_mt,source,unit FROM soybean_prices WHERE user_id=$1 ORDER BY observed_on DESC LIMIT 1000",[await resolveWorkspace(req)]),
 db.query("SELECT name,supplier_type,location,quality,capacity_mt,active FROM suppliers WHERE user_id=$1 ORDER BY name",[req.user.id]),
 db.query("SELECT id,required_mt,total_cost,avg_cost_per_mt,status,allocation,quality_requirements,created_at FROM procurement_plans WHERE user_id=$1 ORDER BY created_at DESC LIMIT 200",[req.user.id]),
 db.query("SELECT plan_id,status,requested_by,reviewed_by,review_note,requested_at,reviewed_at FROM procurement_approvals WHERE user_id=$1 ORDER BY requested_at DESC LIMIT 200",[req.user.id]),
 db.query("SELECT stock_mt,safety_stock_mt,expected_demand_mt,updated_at FROM inventory WHERE user_id=$1",[req.user.id])
 ]);
 const rows=[["Section","Date","Name / Market","Location / Status","Quantity MT","Price INR/MT","Source / Details"]];
 for(const x of prices.rows)rows.push(["Market",x.observed_on,x.market,x.location,"",x.price_per_mt,x.source+" "+x.unit]);
 for(const x of suppliers.rows)rows.push(["Supplier","",x.name,x.location,x.capacity_mt,"",x.supplier_type+"; quality="+x.quality+"; active="+x.active]);
 for(const x of plans.rows)rows.push(["Procurement plan",x.created_at,x.id,x.status,x.required_mt,x.avg_cost_per_mt,"total INR "+x.total_cost+"; "+JSON.stringify(x.allocation)+"; quality "+JSON.stringify(x.quality_requirements)]);
 for(const x of approvals.rows)rows.push(["Approval",x.requested_at,x.plan_id,x.status,"","", "requester "+x.requested_by+"; reviewer "+x.reviewed_by+"; note "+x.review_note]);
 if(inventory.rows[0]){const x=inventory.rows[0];rows.push(["Inventory",x.updated_at,"Current stock","",""+x.stock_mt,"","safety="+x.safety_stock_mt+"; expected demand="+x.expected_demand_mt])}
 const body=rows.map(r=>r.map(csv).join(",")).join("\r\n");
 res.setHeader("Content-Type","text/csv; charset=utf-8");
 res.setHeader("Content-Disposition",'attachment; filename="soybeaniq-procurement-report.csv"');
 res.send("\uFEFF"+body);
}