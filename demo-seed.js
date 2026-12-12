import { db } from "hatchable";
import { resolveWorkspace } from "lib/workspace.js";
import { audit } from "lib/common.js";

export const access = "user";
export const methods = ["POST"];

const demoSuppliers = [
  {
    name: "DEMO | Kongu Farmers Producer Organisation",
    supplier_type: "FPO",
    location: "Coimbatore, Tamil Nadu",
    contact: "Demo record only — replace with verified contact",
    capacity_mt: 100,
    quality: "FAQ",
    price_per_mt: 51200,
    transport_per_mt: 900,
    available_mt: 60,
    delivery_days: 3,
    moisture_pct: 11.5,
    foreign_matter_pct: 1.2,
    damaged_grain_pct: 1.0,
    reference: "DEMO ONLY — no real certificate"
  },
  {
    name: "DEMO | Erode Soybean Trading Cooperative",
    supplier_type: "Trader",
    location: "Erode, Tamil Nadu",
    contact: "Demo record only — replace with verified contact",
    capacity_mt: 80,
    quality: "FAQ",
    price_per_mt: 50700,
    transport_per_mt: 1200,
    available_mt: 50,
    delivery_days: 4,
    moisture_pct: 12.0,
    foreign_matter_pct: 1.0,
    damaged_grain_pct: 1.3,
    reference: "DEMO ONLY — no real certificate"
  }
];

export default async function (req, res) {
  const workspaceId = await resolveWorkspace(req);
  const expiry = new Date();
  expiry.setDate(expiry.getDate() + 30);
  const expiresOn = expiry.toISOString().slice(0, 10);
  const result = { suppliers_created: 0, quotations_created: 0 };

  for (const item of demoSuppliers) {
    let found = await db.query(
      "SELECT id FROM suppliers WHERE user_id=$1 AND name=$2 LIMIT 1",
      [workspaceId, item.name]
    );
    let supplierId = found.rows[0]?.id;

    if (!supplierId) {
      const inserted = await db.query(
        "INSERT INTO suppliers(user_id,name,supplier_type,location,contact,capacity_mt,quality) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
        [workspaceId,item.name,item.supplier_type,item.location,item.contact,item.capacity_mt,item.quality]
      );
      supplierId = inserted.rows[0].id;
      result.suppliers_created += 1;
      await audit(workspaceId,"created","supplier",supplierId,{name:item.name,source:"demo_seed"});
    }

    const existingQuote = await db.query(
      "SELECT id FROM supplier_quotes WHERE user_id=$1 AND supplier_id=$2 AND quality_certificate_ref=$3 LIMIT 1",
      [workspaceId,supplierId,item.reference]
    );

    if (!existingQuote.rows.length) {
      const insertedQuote = await db.query(
        "INSERT INTO supplier_quotes(user_id,supplier_id,price_per_mt,transport_per_mt,available_mt,delivery_days,expires_on,moisture_pct,foreign_matter_pct,damaged_grain_pct,quality_tested_at,quality_certificate_ref) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULL,$11) RETURNING id",
        [workspaceId,supplierId,item.price_per_mt,item.transport_per_mt,item.available_mt,item.delivery_days,expiresOn,item.moisture_pct,item.foreign_matter_pct,item.damaged_grain_pct,item.reference]
      );
      result.quotations_created += 1;
      await audit(workspaceId,"created","supplier_quote",insertedQuote.rows[0].id,{source:"demo_seed",note:"Illustrative values; not a real supplier offer or lab certificate."});
    }
  }

  return res.json({
    ok: true,
    ...result,
    message: "Illustrative demo suppliers and quotations loaded. Replace all demo details with verified supplier offers before real procurement."
  });
}