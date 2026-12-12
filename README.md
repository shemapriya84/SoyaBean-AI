# SoybeanIQ

AI-assisted dynamic soybean procurement decision support for Sakthi Hackathon 2.0 – PS-035 (ABT-CPD).

## Hosted build
This project is implemented for the Hatchable hosted runtime using static HTML/CSS/JavaScript, authenticated serverless API routes and managed PostgreSQL. The platform does not run a Vite build or Python/Scikit-learn runtime. The current forecast is an explicitly labelled moving-average/trend baseline; the procurement allocation is a lowest-landed-cost greedy heuristic, not a full OR-Tools mixed-integer optimizer.

## Features
- Passwordless email authentication
- Market observations with CSV import
- Supplier directory and quotations
- Inventory position
- Baseline price trend projection
- Supplier allocation with capacity, delivery and budget checks
- Saved procurement plans
- Price threshold and low-stock alerts
- Printable report view

## Data format
CSV headers: `date,market,location,price,source`. Dates should be ISO format (YYYY-MM-DD); price is INR per metric tonne. Synthetic demonstration data must be clearly labelled.

## Important production limitations
Before operational procurement use, validate data sources, units, tax/duty/insurance/handling calculations, supplier quality equivalence, contractual constraints, delivery feasibility, model accuracy and business approval workflows with ABT-CPD. No purchase order is placed automatically.

## Local/hosted platform
The app is deployed on Hatchable. Database migrations are under `migrations/`; serverless endpoints are under `api/`; static frontend files are under `public/`.