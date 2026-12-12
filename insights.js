import { db, ai } from "hatchable";
export const access="user";
export const methods=["POST"];
export default async function(req,res){
 const u=req.user.id,b=req.body||{};
 const question=typeof b.question==="string"?b.question.trim():"";
 if(question.length>1200)return res.status(400).json({error:"Question must be under 1,200 characters."});
 const [prices,suppliers,quotes,inventory,plans]=await Promise.all([
  db.query("SELECT observed_on,market,location,price_per_mt,source FROM soybean_prices WHERE user_id=$1 ORDER BY observed_on DESC LIMIT 12",[u]),
  db.query("SELECT count(*)::int AS count, count(*) FILTER (WHERE active)::int AS active FROM suppliers WHERE user_id=$1",[u]),
  db.query("SELECT s.name,s.supplier_type,s.quality,q.price_per_mt,q.transport_per_mt,(q.price_per_mt+q.transport_per_mt) AS landed_cost,q.available_mt,q.delivery_days,q.expires_on FROM supplier_quotes q JOIN suppliers s ON s.id=q.supplier_id WHERE q.user_id=$1 AND s.user_id=$1 AND s.active=true AND (q.expires_on IS NULL OR q.expires_on>=CURRENT_DATE) ORDER BY landed_cost ASC LIMIT 20",[u]),
  db.query("SELECT stock_mt,safety_stock_mt,expected_demand_mt FROM inventory WHERE user_id=$1",[u]),
  db.query("SELECT required_mt,total_cost,avg_cost_per_mt,status,created_at FROM procurement_plans WHERE user_id=$1 ORDER BY created_at DESC LIMIT 5",[u])
 ]);
 const context={recent_market_observations:prices.rows,supplier_summary:suppliers.rows[0],active_supplier_quotes:quotes.rows,inventory:inventory.rows[0]||null,recent_plans:plans.rows};
 const prompt="Analyze this soybean procurement workspace data. Separate observed facts from assumptions. Identify market movement only if dates support it; flag stale, sparse or missing data. Assess landed cost, supply coverage, delivery lead times and inventory risk. Give 3 prioritized actions and explain uncertainty. Never invent external prices, suppliers, official rates or facts. Do not authorize purchases. User question: "+(question||"Give an executive procurement health review and next actions.")+"\n\nWorkspace data JSON:\n"+JSON.stringify(context);
 try{
  const result=await ai.generateText({purpose:"soybean-procurement-analysis",model:"gpt-mini",userId:u,system:"You are SoybeanIQ, a cautious procurement decision-support analyst. Use only supplied workspace data. Explicitly distinguish evidence, inference and missing information. Be concise, practical and never claim a forecast is certain.",prompt,maxTokens:1300,signal:AbortSignal.timeout(45000)});
  if(result.finishReason==="length")return res.status(502).json({error:"Analysis was truncated. Please retry with a shorter question."});
  return res.json({analysis:result.text,generated_at:new Date().toISOString(),data_coverage:{market_observations:prices.rows.length,active_suppliers:suppliers.rows[0]?.active||0,active_quotes:quotes.rows.length,inventory_available:!!inventory.rows[0]},disclaimer:"AI-generated decision support. Verify source data, quotations, specifications and contracts before action."});
 }catch(e){return res.status(502).json({error:"AI analysis is unavailable. Check that an AI provider is connected in account settings.",detail:String(e.message||e).slice(0,220)});}
}