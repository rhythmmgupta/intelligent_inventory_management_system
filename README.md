# FreshGuard — Intelligent Food & Sweet Shop Inventory Management System

Final-Year Project implementation for:
> *"Design and Implement a Secure, Automated CI/CD Pipeline for Deploying an Intelligent Inventory Management System to Minimize Food Waste and Prevent Stockouts in Food Retail Stores."*

## 1. Project Purpose

Food and sweet retail stores face simultaneous losses from perishable spoilage (expired sweets, dairy, bakery, and produce) and preventable stockouts during regular and festival periods (such as Diwali). FreshGuard tracks batch-level expiry dates, enforces First-Expire-First-Out (FEFO) consumption, isolates expired stock from active inventory, predicts future demand using machine learning, and visualizes a live **7-step Automated Inventory Pipeline** whenever products are added, updated, or checked out in a cart.

## 2. System Architecture

- **Frontend (`frontend/`):** React + Vite + Recharts SPA served via unprivileged Nginx (`/api` reverse proxy).
- **Backend API (`backend/`):** Node.js + Express + Mongoose + Zod + JWT/RBAC (`admin`, `manager`, `staff`), FEFO stock engine, 7-step automated pipeline orchestrator, waste analytics, and Prometheus `/metrics` & `/ready`.
- **ML Service (`ml-service/`):** Python + FastAPI + scikit-learn (`MovingAverage7dBaseline`, `RidgeRegression`, `RandomForestRegressor`, `LogisticRegression`, `RandomForestClassifier`) with expiry-aware day-by-day FEFO simulation, festival/seasonal uplift, and cold-start rule fallback.
- **Database (`MongoDB 7`):** Collections for `users`, `store_configs`, `products`, `inventory_batches`, `sales_records`, `waste_logs`, `reorder_recommendations`, `ml_model_runs`, `pipeline_runs`, and `audit_logs`.
- **CI/CD & DevSecOps:** 17-stage `Jenkinsfile` integrating Gitleaks, Jest/Vitest/pytest, SonarQube, npm/pip/OWASP dependency scanning, Docker multi-stage builds, Trivy container CVE gating, AWS EC2 deployment, DB initialization, smoke tests, and automated rollback.

## 3. Automated Inventory Workflow & 7-Step Pipeline

Whenever a product/batch is **added**, **updated**, **checked out from the Cart**, or triggered manually via **Run Pipeline**, the backend executes and persists a live `PipelineRun`:

```text
1. Product Added / Cart Checked Out
→ 2. Inventory Record Created (MongoDB)
→ 3. Expiry Validation (Active vs Near Expiry vs Expired)
→ 4. Stock-Level Validation (Available Stock vs Min Threshold)
→ 5. ML Demand Prediction (RandomForest / Fallback)
→ 6. Inventory Status Updated (Reorder Queue Sync)
→ 7. Recommendation Generated (Restock / Discount / Festival Uplift)
```

Each step reports a real runtime status: `Pending`, `Processing`, `Completed`, `Warning`, or `Failed`.

## 4. Expiry & Stock Calculation Rules

- **Calendar Date Normalization:** Expiry comparisons normalize dates to the store timezone (`STORE_TZ_OFFSET_MINUTES=330` for IST).
- **Expired (`expiryDate < today`):** Marked `Expired`, **excluded** from `activeUsableQuantity`, blocked from FEFO sales (`409 Conflict`), and retained in `totalPhysicalQuantity` and waste analytics until disposed.
- **Near Expiry (`today <= expiryDate <= today + windowDays`):** Default configurable window of `7` days (supports `3`, `7`, `14`, `30` days). Counted in usable stock with priority warnings (`Sell soon`, `Discount`, `Prioritize usage`).
- **Valid / Active (`expiryDate > today + windowDays`):** Healthy usable stock.
- **Availability Status:** Evaluated strictly on `activeUsableQuantity` vs. `minStockThreshold` (`In Stock`, `Low Stock`, `Out of Stock`).

## 5. ML Model Usage & Explainability

- Models are trained on historical/seeded daily sales (`sales_records`) using chronological 80/20 splits and lag/rolling features (`lag_1`, `lag_7`, `rolling_mean_7`, `rolling_mean_14`, `rolling_std_7`, `is_weekend`, `category_code`).
- **Festival & Seasonality:** Products tagged with `Diwali`, `Holi`, or `Festive` receive an explainable `+45%` festival demand uplift; `Summer`, `Winter`, or `Monsoon` tags receive `+20%`.
- **Honest Fallback:** If a new product has `< 14` days of sales history or the FastAPI container is unreachable, the system uses user-supplied `historicalMonthlyAvg` or a 14-day moving average and explicitly labels the output **`Rule Fallback`** (never faking ML output).

## 6. Key API Endpoints

| Endpoint | Purpose |
| :--- | :--- |
| `POST /api/auth/login` | Authenticate user and issue JWT |
| `GET /api/inventory` | List products with active/expired/near-expiry totals & filters (`category`, `supplier`, `stockStatus`, `expiryStatus`, `seasonalTag`) |
| `POST /api/inventory/batches` | Add product/batch and execute the 7-step automated pipeline |
| `PATCH /api/inventory/products/:id` / `DELETE /api/inventory/products/:id` | Update or safely delete/archive product |
| `POST /api/sales/checkout` | FEFO cart checkout + automated pipeline execution |
| `POST /api/pipeline/run/:productId` / `GET /api/pipeline/runs` | Run or inspect 7-step pipeline executions |
| `POST /api/demo/load-scenarios` | Refresh sweet-shop demo scenarios without restarting |
| `GET /api/dashboard/summary` | KPIs, charts, filters, recommendations, and recent pipeline runs |
| `POST /api/predictions/retrain` / `GET /api/predictions/metrics` | Retrain scikit-learn models & inspect MAE/RMSE/Precision/Recall/F1 |

## 7. How to Run Locally

```bash
docker compose up --build
```
Open `http://localhost` and sign in with `manager@freshguard.local` / `FreshGuardDemo2026!` (configured via `SEED_USER_PASSWORD` in `docker-compose.yml`).

## 8. How to Run Tests

```bash
cd backend && npm run lint && npm test
cd frontend && npm run lint && npm test && npm run build
cd ml-service && . .venv/bin/activate && pytest -v --cov=app
```

## 9. How to Demonstrate the Complete Workflow

1. Open **Store Overview** (`http://localhost`) and click **Demo Mode: Sweet Shop Scenarios** to load Normal, Near-Expiry, Expired, Low-Stock, and Diwali Sweet (`Kaju Katli Gift Box 500g`) items and immediately inspect the 7-step pipeline.
2. Go to **Inventory & FEFO**, click **Add Item / Batch**, enter a new sweet (e.g., `Rasgulla Tin`, `Diwali` tag, expiry date, quantity), and watch the live 7-step pipeline run automatically on save.
3. Go to **Cart, Checkout & FEFO**, add items to the cart, click **Checkout Cart**, and watch FEFO batch deduction + the post-checkout ML pipeline update stock levels and restocking recommendations.

## 10. GitHub Actions CI/CD Setup (Recommended Over Self-Hosted Jenkins)

The workflow in [ci-cd.yml](file:///Users/rhythmgupta/Documents/projects/cicd%20project/.github/workflows/ci-cd.yml) runs all secret scans, tests, SonarCloud/SonarQube quality gates, Docker builds, Trivy CVE gates, AWS EC2 deployment, smoke tests, and automated/manual rollback on GitHub-hosted runners.

1. **Repository Secrets** (`GitHub → Settings → Secrets and variables → Actions → Secrets`):
   - `DOCKERHUB_USERNAME` & `DOCKERHUB_TOKEN`
   - `EC2_HOST` (App EC2 IP), `EC2_USER` (`ubuntu`), `EC2_SSH_KEY` (full `.pem` key)
   - `SONAR_TOKEN` (from SonarCloud or your SonarQube server)
2. **Repository Variables** (`Actions → Variables`):
   - `SONAR_ORG` (your SonarCloud organization key)
   - `SONAR_PROJECT_KEY` (your SonarCloud project key)
   - *(Optional)* `SONAR_HOST_URL` (defaults to `https://sonarcloud.io` if omitted)
3. **App EC2 Preparation:** Ensure Docker + Docker Compose are installed, inbound ports `80` and `22` are open, and `/opt/freshguard-inventory/.env.prod` exists (copied from `.env.example` with a strong `JWT_SECRET`).
