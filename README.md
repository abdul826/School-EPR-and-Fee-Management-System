# School ERP & Fee Management SaaS

Multi-school School ERP: **one shared application, one MongoDB database per school**, platform DB for tenant registry, school-owned Razorpay merchant accounts (TEST MODE ONLY for now).

- Original reference docs: [`docs/`](docs/) (unchanged)
- Corrected specifications: [`docs/implementation/`](docs/implementation/)
- Decisions: [`architecture_decisions.md`](architecture_decisions.md) Â· Progress: [`development_progress.md`](development_progress.md) Â· Tests: [`test_results.md`](test_results.md)

> **New to this project?** Follow the step-by-step [SETUP_GUIDE.md](SETUP_GUIDE.md) (clone, install, run). It is updated after every phase.
> **How to use the app** (every module, Hinglish, non-technical): [FUNCTIONAL_GUIDE.md](FUNCTIONAL_GUIDE.md). **Test data:** [sample-data/](sample-data/) (Excel workbook + students import CSV).

## Local development

Prerequisites: Node â‰¥ 20.19, Docker Desktop.

```bash
npm install                      # installs workspaces (server, client)
npm run infra:up                 # MongoDB 7 (replica set rs0) + Redis 7 with persistent volumes
cp server/.env.example server/.env
npm run tenant:create -w server -- --slug school-a --name "Alpha Public School" \
  --admin-name "Alpha Owner" --admin-email owner@alpha.test   # password via TENANT_ADMIN_PASSWORD or prompt
npm run dev:server               # API on http://localhost:5000
npm run dev:client               # UI on http://school-a.localhost:5173 (proxies /api to the API)
curl http://school-a.localhost:5000/api/v1/tenant/context
npm test                         # runs against the Docker MongoDB/Redis
```

Schools are addressed by subdomain: `http://<slug>.localhost:<port>`.
