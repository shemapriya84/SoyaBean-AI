import { db } from "hatchable";
// workspace helper disabled; account-scoped role model is required.
import { audit, fail } from "lib/common.js";
export const access="user";
export const methods=["GET","POST","PUT"];
export default async function(req,res){
 const u=req.user.id,role=await getWorkspaceRole(req,u);
 if(req.method==="GET"){
  const {rows}=await db.query("SELECT a.id,a.plan_id,a.status,a.requested_by,a.reviewed_by,a.review_note,a.requested_at,a.reviewed_at,a.procurement_status,a.finance_status,a.procurement_reviewed_by,a.finance_reviewed_by,a.procurement_note,a.finance_note,p.required_mt,p.total_cost,p.avg_cost_per_mt FROM procurement_approvals a JOIN procurement_plans p ON p.id=a.plan_id AND p.user_id=a.user_id WHERE a.user_id=$1 ORDER BY a.requested_at DESC LIMIT 200",[u]);
  return res.json({approvals:rows,workflow:"Sequential procurement-manager then finance-manager approval. Separate users are required."});
 }
 const b=req.body||{};
 if(req.method==="POST"){
  if(!["admin","buyer","procurement_manager"].includes(role))return res.status(403).json({error:"Only buyers, procurement managers or admins can submit plans."});
  if(!b.plan_id)return fail(res,400,"plan_id is required.");
  const plan=await db.query("SELECT id,status FROM procurement_plans WHERE id=$1 AND user_id=$2",[b.plan_id,u]);
  if(!plan.rows.length)return fail(res,404,"Procurement plan not found.");
  if(plan.rows[0].status!=="Pending review")return fail(res,409,"Only plans awaiting review can be submitted.");
  const existing=await db.query("SELECT id FROM procurement_approvals WHERE plan_id=$1 AND user_id=$2 AND status='Pending'",[b.plan_id,u]);
  if(existing.rows.length)return fail(res,409,"A pending approval request already exists.");
  const {rows}=await db.query("INSERT INTO procurement_approvals(user_id,plan_id,requested_by,procurement_status,finance_status) VALUES($1,$2,$3,'Pending','Not started') RETURNING id,status,requested_at",[u,b.plan_id,req.user.id]);
  await db.query("INSERT INTO procurement_audit_events(user_id,plan_id,actor_id,event,note) VALUES($1,$2,$3,'Approval requested',$4)",[u,b.plan_id,req.user.id,"Submitted for sequential approval"]);
  await audit(u,"requested_approval","procurement_plan",b.plan_id,{approval_id:rows[0].id});
  return res.json({ok:true,approval:rows[0]});
 }
 const id=String(b.approval_id||""),stage=String(b.stage||""),status=String(b.status||"");
 if(!id||!["procurement","finance"].includes(stage)||!["Approved","Rejected","Changes requested"].includes(status))return fail(res,400,"Valid approval_id, stage and decision are required.");
 const note=String(b.note||"").slice(0,1000);
 if(status!=="Approved"&&!note)return fail(res,400,"Add a reason for rejection or requested changes.");
 const current=await db.query("SELECT id,plan_id,status,requested_by,procurement_status,procurement_reviewed_by,finance_status FROM procurement_approvals WHERE id=$1 AND user_id=$2",[id,u]);
 if(!current.rows.length)return fail(res,404,"Approval request not found.");
 const a=current.rows[0];
 if(a.status!=="Pending")return fail(res,409,"This approval has already been closed.");
 if(a.requested_by===req.user.id)return res.status(403).json({error:"The requester cannot approve their own procurement plan."});
 if(stage==="procurement"){
  if(!["admin","procurement_manager"].includes(role))return res.status(403).json({error:"Only procurement managers can review this stage."});
  if(a.procurement_status!=="Pending")return fail(res,409,"Procurement review is already complete.");
  const overall=status==="Approved"?"Pending":status==="Rejected"?"Rejected":"Changes requested";
  await db.transaction([
   {sql:"UPDATE procurement_approvals SET procurement_status=$1,procurement_reviewed_by=$2,procurement_note=$3,status=$4,reviewed_by=CASE WHEN $4<>'Pending' THEN $2 ELSE reviewed_by END,review_note=$3,reviewed_at=CASE WHEN $4<>'Pending' THEN now() ELSE reviewed_at END WHERE id=$5 AND user_id=$6 AND procurement_status='Pending'",params:[status,req.user.id,note||null,overall,id,u]},
   {sql:"UPDATE procurement_plans SET status=$1,updated_at=now() WHERE id=$2 AND user_id=$3",params:[overall==="Pending"?"Finance review":overall,a.plan_id,u]},
   {sql:"INSERT INTO procurement_audit_events(user_id,plan_id,actor_id,event,note) VALUES($1,$2,$3,$4,$5)",params:[u,a.plan_id,req.user.id,"Procurement stage "+status,note||null]}
  ]);
  await audit(u,"procurement_stage_review","procurement_plan",a.plan_id,{status,note});
  return res.json({ok:true,stage,stage_status:status,overall_status:overall==="Pending"?"Finance review":overall});
 }
 if(!["admin","finance_manager"].includes(role))return res.status(403).json({error:"Only finance managers can review the finance stage."});
 if(a.procurement_status!=="Approved")return fail(res,409,"Finance review can start only after procurement approval.");
 if(a.finance_status!=="Not started")return fail(res,409,"Finance review is already complete.");
 if(a.procurement_reviewed_by===req.user.id)return res.status(403).json({error:"The procurement reviewer cannot approve the finance stage."});
 const finalStatus=status==="Approved"?"Approved":status==="Rejected"?"Rejected":"Changes requested";
 await db.transaction([
  {sql:"UPDATE procurement_approvals SET finance_status=$1,finance_reviewed_by=$2,finance_note=$3,status=$4,reviewed_by=$2,review_note=$3,reviewed_at=now() WHERE id=$5 AND user_id=$6 AND finance_status='Not started'",params:[status,req.user.id,note||null,finalStatus,id,u]},
  {sql:"UPDATE procurement_plans SET status=$1,updated_at=now() WHERE id=$2 AND user_id=$3",params:[finalStatus,a.plan_id,u]},
  {sql:"INSERT INTO procurement_audit_events(user_id,plan_id,actor_id,event,note) VALUES($1,$2,$3,$4,$5)",params:[u,a.plan_id,req.user.id,"Finance stage "+status,note||null]}
 ]);
 await audit(u,"finance_stage_review","procurement_plan",a.plan_id,{status,note});
 res.json({ok:true,stage,stage_status:status,overall_status:finalStatus});
}