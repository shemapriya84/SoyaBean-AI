import { db, config } from "hatchable";
import { resolveWorkspace } from "lib/workspace.js";
import { audit, num, fail } from "lib/common.js";

export const access = "user";
export const methods = ["POST"];

const OPTIMIZER_URL = "https://soybeaniq-python-optimizer.onrender.com";

function nullableNumber(value) {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function pct(value) {
  const parsed = nullableNumber(value);
  return parsed === null ? null : (parsed >= 0 && parsed <= 100 ? parsed : NaN);
}

export default async function (req, res) {
  const workspaceId = await resolveWorkspace(req);
  const body = req.body || {};

  const required = num(body.required_mt, -1);
  const budget = nullableNumber(body.budget);
  const maxDays = nullableNumber(body.max_delivery_days);
  const minSuppliers = Math.max(1, Math.min(20, Math.floor(num(body.min_suppliers, 1))));
  const maxSuppliers = nullableNumber(body.max_suppliers);
  const maxMoisture = pct(body.max_moisture_pct);
  const maxForeign = pct(body.max_foreign_matter_pct);
  const maxDamaged = pct(body.max_damaged_grain_pct);
  const requiredQuality = String(body.required_quality || "").trim();
  const supplierType = String(body.supplier_type || "").trim();

  if (required <= 0 || required > 1000000) {
    return fail(res, 400, "Required procurement quantity must be positive and no more than 1,000,000 MT.");
  }
  if ([budget, maxDays, maxSuppliers, maxMoisture, maxForeign, maxDamaged].some(Number.isNaN)) {
    return fail(res, 400, "Budget, delivery, supplier count or quality limits contain an invalid number.");
  }
  if (budget !== null && budget <= 0) return fail(res, 400, "Budget must be positive when supplied.");
  if (maxDays !== null && (maxDays < 0 || !Number.isInteger(maxDays))) return fail(res, 400, "Maximum delivery days must be a non-negative whole number.");
  if (maxSuppliers !== null && (!Number.isInteger(maxSuppliers) || maxSuppliers < minSuppliers || maxSuppliers > 20)) return fail(res, 400, "Maximum supplier count must be a whole number between the minimum and 20.");

  const { rows: quotes } = await db.query(
    "SELECT q.id::text AS quote_id,q.supplier_id::text AS supplier_id,s.name AS supplier_name,s.supplier_type,s.quality,q.price_per_mt,q.transport_per_mt,q.available_mt,s.capacity_mt,q.delivery_days,q.expires_on::text AS expires_on,q.moisture_pct,q.foreign_matter_pct,q.damaged_grain_pct FROM supplier_quotes q JOIN suppliers s ON s.id=q.supplier_id AND s.user_id=q.user_id WHERE q.user_id=$1 AND s.active=true ORDER BY q.created_at DESC",
    [workspaceId]
  );

  if (!quotes.length) {
    return res.status(422).json({ error: "No active supplier quotations are available. Add suppliers and current quotations before optimizing." });
  }

  const serviceKey = await config.get("SOYBEANIQ_SERVICE_KEY");
  let upstream;
  try {
    upstream = await fetch(OPTIMIZER_URL + "/v1/optimize", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-SoybeanIQ-Service-Key": serviceKey
      },
      body: JSON.stringify({
        required_mt: required,
        budget,
        max_delivery_days: maxDays,
        required_supplier_type: supplierType || null,
        required_quality: requiredQuality || null,
        min_suppliers: minSuppliers,
        max_suppliers: maxSuppliers,
        max_moisture_pct: maxMoisture,
        max_foreign_matter_pct: maxForeign,
        max_damaged_grain_pct: maxDamaged,
        quotes
      }),
      timeout_ms: 25000
    });
  } catch (error) {
    console.error("SoybeanIQ optimizer connection failed", { message: String(error?.message || error).slice(0, 180) });
    return res.status(502).json({ error: "Advanced optimizer is temporarily unavailable. Please retry shortly." });
  }

  if (!upstream.ok) {
    console.error("SoybeanIQ optimizer returned an error", { status: upstream.status });
    return res.status(502).json({ error: "Advanced optimizer rejected the request. Check supplier data and try again." });
  }

  let result;
  try {
    result = await upstream.json();
  } catch {
    return res.status(502).json({ error: "Advanced optimizer returned an unreadable response." });
  }

  const qualityRequirements = {
    required_quality: requiredQuality || null,
    supplier_type: supplierType || null,
    min_suppliers: minSuppliers,
    max_suppliers: maxSuppliers,
    max_delivery_days: maxDays,
    max_moisture_pct: maxMoisture,
    max_foreign_matter_pct: maxForeign,
    max_damaged_grain_pct: maxDamaged
  };

  if (!result.feasible) {
    return res.status(422).json({
      error: "No procurement allocation satisfies all selected constraints.",
      solver: result.solver,
      solver_status: result.status,
      required_mt: result.required_mt,
      unfilled_mt: result.unfilled_mt,
      excluded: result.excluded || [],
      diagnostics: result.diagnostics || {},
      warning: result.warning
    });
  }

  const allocation = result.allocation || [];
  const totalCost = Number(result.total_cost);
  const averageCost = Number(result.avg_cost_per_mt);
  if (!allocation.length || !Number.isFinite(totalCost) || !Number.isFinite(averageCost)) {
    return res.status(502).json({ error: "Optimizer response did not contain a valid allocation." });
  }

  const snapshot = {
    algorithm: "Google OR-Tools CP-SAT",
    solver: result.solver,
    status: result.status,
    diagnostics: result.diagnostics || {},
    excluded: result.excluded || [],
    generated_at: new Date().toISOString(),
    source: "workspace supplier quotations"
  };

  const { rows: saved } = await db.query(
    "INSERT INTO procurement_plans(user_id,required_mt,total_cost,avg_cost_per_mt,allocation,quality_requirements,constraints_snapshot) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb) RETURNING id,created_at",
    [workspaceId, required, totalCost, averageCost, JSON.stringify(allocation), JSON.stringify(qualityRequirements), JSON.stringify(snapshot)]
  );

  await audit(workspaceId, "generated", "procurement_plan", saved[0].id, {
    solver: "OR-Tools CP-SAT",
    status: result.status,
    required_mt: required,
    total_cost: totalCost,
    supplier_count: result.diagnostics?.supplier_count_used || null
  });

  return res.json({
    feasible: true,
    plan_id: saved[0].id,
    required_mt: result.required_mt,
    total_cost: totalCost,
    avg_cost_per_mt: averageCost,
    allocation,
    excluded: result.excluded || [],
    quality_requirements: qualityRequirements,
    method: "Google OR-Tools CP-SAT mixed-integer procurement optimization",
    solver_status: result.status,
    diagnostics: result.diagnostics || {},
    warning: result.warning || "Decision support only. Verify physical quality, weights, certificates, contract terms and delivery commitments before approval."
  });
}