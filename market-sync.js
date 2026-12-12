import { db } from "hatchable";
export const access = "user";
export const methods = ["POST"];

const BASE = "https://api.agmarknet.gov.in/v1";
const HEADERS = {
  "Accept": "application/json, text/plain, */*",
  "Content-Type": "application/json",
  "Origin": "https://agmarknet.gov.in",
  "Referer": "https://agmarknet.gov.in/",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36"
};
const clean = x => String(x ?? "").trim();
const num = x => {
  const n = Number(String(x ?? "").replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const isoDate = (value, fallback) => {
  const s = clean(value);
  if (/^\\d{4}-\\d{2}-\\d{2}$/.test(s)) return s;
  const m = s.match(/^(\\d{2})[-/](\\d{2})[-/](\\d{4})$/);
  return m ? m[3] + "-" + m[2] + "-" + m[1] : fallback;
};
const pickRows = payload => {
  const root = payload?.data ?? payload;
  if (Array.isArray(root)) return root;
  if (Array.isArray(root?.records)) return root.records;
  if (Array.isArray(root?.data?.records)) return root.data.records;
  if (Array.isArray(root?.rows)) return root.rows;
  return [];
};
async function getJson(path) {
  const r = await fetch(BASE + path, { timeout_ms: 25000, headers: HEADERS });
  const body = await r.text();
  if (!r.ok) throw new Error("AGMARKNET 2.0 returned HTTP " + r.status + ": " + body.slice(0, 300));
  try { return JSON.parse(body); }
  catch { throw new Error("AGMARKNET 2.0 returned a non-JSON response: " + body.slice(0, 180)); }
}
async function postJson(path, payload) {
  const r = await fetch(BASE + path, {
    method: "POST", timeout_ms: 30000, headers: HEADERS, body: JSON.stringify(payload)
  });
  const body = await r.text();
  if (!r.ok) throw new Error("AGMARKNET 2.0 returned HTTP " + r.status + ": " + body.slice(0, 300));
  try { return JSON.parse(body); }
  catch { throw new Error("AGMARKNET 2.0 returned a non-JSON response: " + body.slice(0, 180)); }
}
export default async function(req, res) {
  const userId = req.user.id;
  try {
    const filters = await getJson("/daily-price-arrival/filters");
    const filterRoot = filters?.data ?? filters;
    const commodities = Array.isArray(filterRoot?.cmdt_data) ? filterRoot.cmdt_data : [];
    const soybean = commodities.find(x => /soyabean|soybean/i.test(clean(x.name ?? x.cmdt_name ?? x.commodity_name)));
    if (!soybean) {
      console.error("AGMARKNET soybean commodity not found", Object.keys(filterRoot || {}));
      return res.status(502).json({ error: "AGMARKNET 2.0 responded, but its commodity list did not contain Soyabean. No prices were imported." });
    }
    const commodityId = soybean.id ?? soybean.cmdt_id ?? soybean.commodity_id;
    if (!commodityId) return res.status(502).json({ error: "AGMARKNET 2.0 returned Soyabean without a commodity ID." });

    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const report = await postJson("/dashboard-data/", {
      dashboard: "market_details_sp",
      commodity: [Number(commodityId)],
      date: today,
      limit: 500,
      page: 1,
      format: "json"
    });
    const records = pickRows(report);
    let inserted = 0, skipped = 0;
    const valid = [];
    for (const row of records) {
      const market = clean(row.mkt_name ?? row.market ?? row.market_name);
      const state = clean(row.state ?? row.state_name);
      const district = clean(row.district ?? row.district_name);
      const modal = num(row.modal_price_wt ?? row.modal_price ?? row.modal);
      const date = isoDate(row.as_on ?? row.arrival_date ?? row.date, today);
      if (!market || !modal || /non.?reported/i.test(clean(row.status))) { skipped++; continue; }
      const location = [district, state].filter(Boolean).join(", ");
      const recordId = [date, state, district, market, clean(row.variety), clean(row.mkt_id ?? row.market_id), commodityId].join("|");
      valid.push([userId, date, market, location, modal * 10, modal, recordId]);
    }
    // Insert in batches to stay below the hosted database's per-request rate limit.
    for (let start = 0; start < valid.length; start += 50) {
      const batch = valid.slice(start, start + 50), params = [], tuples = [];
      for (const item of batch) {
        const base = params.length;
        params.push(item[0], item[1], item[2], item[3], item[4], item[5], item[6]);
        tuples.push(`($${base+1},$${base+2}::date,$${base+3},$${base+4},$${base+5},'AGMARKNET 2.0',NULL,NULL,$${base+6},'INR/MT',$${base+7})`);
      }
      const q = await db.query(
        "INSERT INTO soybean_prices(user_id,observed_on,market,location,price_per_mt,source,min_price_per_qtl,max_price_per_qtl,modal_price_per_qtl,unit,source_record_id) VALUES " + tuples.join(",") +
        " ON CONFLICT (user_id,source,source_record_id) WHERE source_record_id IS NOT NULL DO NOTHING RETURNING id",
        params
      );
      inserted += q.rows.length;
    }
    skipped += valid.length - inserted;
    res.json({
      ok: true,
      source: "AGMARKNET 2.0 public market-details report",
      report_date: today,
      commodity: clean(soybean.name ?? soybean.cmdt_name ?? "Soyabean"),
      records_received: records.length,
      inserted,
      skipped,
      unit: "INR/metric tonne",
      conversion: "Official modal price in INR/quintal multiplied by 10.",
      note: "AGMARKNET 2.0 market-details report. Minimum and maximum prices are not supplied by this report; only the official modal price is stored. Check report date before procurement decisions."
    });
  } catch (e) {
    console.error("AGMARKNET 2.0 sync failed:", e?.message || String(e));
    res.status(502).json({
      error: "Could not sync official mandi prices from AGMARKNET 2.0.",
      detail: clean(e?.message || e).slice(0, 400)
    });
  }
}