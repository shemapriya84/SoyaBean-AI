import { db } from "hatchable";
import { resolveWorkspace } from "lib/workspace.js";
export const access="user"; export const methods=["GET"];
export default async function(req,res){const {rows}=await db.query("SELECT id,required_mt,total_cost,avg_cost_per_mt,allocation,status,created_at FROM procurement_plans WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100",[await resolveWorkspace(req)]);res.json({plans:rows});}