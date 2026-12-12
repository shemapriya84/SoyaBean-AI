ALTER TABLE supplier_quotes ADD COLUMN IF NOT EXISTS moisture_pct NUMERIC;
ALTER TABLE supplier_quotes ADD COLUMN IF NOT EXISTS foreign_matter_pct NUMERIC;
ALTER TABLE supplier_quotes ADD COLUMN IF NOT EXISTS damaged_grain_pct NUMERIC;
ALTER TABLE supplier_quotes ADD COLUMN IF NOT EXISTS quality_tested_at DATE;
ALTER TABLE supplier_quotes ADD COLUMN IF NOT EXISTS quality_certificate_ref TEXT;
ALTER TABLE procurement_approvals ADD COLUMN IF NOT EXISTS procurement_status TEXT NOT NULL DEFAULT 'Pending';
ALTER TABLE procurement_approvals ADD COLUMN IF NOT EXISTS finance_status TEXT NOT NULL DEFAULT 'Not started';
ALTER TABLE procurement_approvals ADD COLUMN IF NOT EXISTS procurement_reviewed_by TEXT;
ALTER TABLE procurement_approvals ADD COLUMN IF NOT EXISTS finance_reviewed_by TEXT;
ALTER TABLE procurement_approvals ADD COLUMN IF NOT EXISTS procurement_note TEXT;
ALTER TABLE procurement_approvals ADD COLUMN IF NOT EXISTS finance_note TEXT;
CREATE TABLE IF NOT EXISTS workspace_members (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 member_user_id TEXT,
 member_email TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('admin','procurement_manager','finance_manager','buyer','analyst')),
 active BOOLEAN NOT NULL DEFAULT true,
 invited_by TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,member_email),
 UNIQUE(member_user_id)
);
CREATE INDEX IF NOT EXISTS workspace_members_email_idx ON workspace_members(lower(member_email));
CREATE INDEX IF NOT EXISTS workspace_members_workspace_idx ON workspace_members(workspace_id,active);
CREATE TABLE IF NOT EXISTS price_forecasts (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id TEXT NOT NULL,
 model_run_id UUID REFERENCES price_model_runs(id),
 forecast_date DATE NOT NULL,
 predicted_price NUMERIC NOT NULL,
 model_name TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(user_id,model_run_id,forecast_date)
);
CREATE INDEX IF NOT EXISTS price_forecasts_eval_idx ON price_forecasts(user_id,forecast_date);
CREATE TABLE IF NOT EXISTS purchase_actuals (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id TEXT NOT NULL,
 plan_id UUID REFERENCES procurement_plans(id),
 supplier_id UUID REFERENCES suppliers(id),
 purchased_on DATE NOT NULL,
 quantity_mt NUMERIC NOT NULL CHECK(quantity_mt > 0),
 price_per_mt NUMERIC NOT NULL CHECK(price_per_mt > 0),
 transport_per_mt NUMERIC NOT NULL DEFAULT 0,
 moisture_pct NUMERIC,
 foreign_matter_pct NUMERIC,
 damaged_grain_pct NUMERIC,
 invoice_ref TEXT,
 notes TEXT,
 created_by TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS purchase_actuals_user_date_idx ON purchase_actuals(user_id,purchased_on);
CREATE TABLE IF NOT EXISTS market_sync_runs (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id TEXT NOT NULL,
 source TEXT NOT NULL,
 report_date DATE NOT NULL,
 records_received INTEGER NOT NULL DEFAULT 0,
 inserted INTEGER NOT NULL DEFAULT 0,
 skipped INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL,
 detail TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS market_sync_runs_user_idx ON market_sync_runs(user_id,created_at DESC);