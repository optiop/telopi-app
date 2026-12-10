# Telopi app for Grafana

Telopi's app for each customer's Grafana: the daily work happens in Grafana, and
billing, plan, keys, members and connecting sources stay in the Telopi panel
(`telopi.com/app`, `stage.telopi.com/app` on stage).

It is a [Grafana Scenes](https://grafana.com/developers/scenes) app plugin,
`optiop-telopi-app`, with two pages:

- **Home**, the default page: "Ask Telopi" takes a question to the right place
  (Explore, a dashboard, alerting, an app, or the Telopi panel), then cards for
  daily work and the tenant's dashboards. `src/pages/Home/assistant.ts` holds
  the rules; it matches keywords and never calls a model.
- **Cardinality**: the tenant's metrics and labels by active series, read from
  Mimir's cardinality API through the Grafana's Mimir data source
  (`/api/datasources/proxy/uid/<uid>/api/v1/cardinality/...`). The data source
  sends the tenant's `X-Scope-OrgID`, so a Grafana sees only its own tenant.
  Mimir must have `cardinality_analysis_enabled` for the tenant. Drop rules are
  set in the Telopi panel's Data policy.

The Telopi panel's address follows the Grafana's host (`src/telopiPanel.ts`):
a host under `stage.telopi.com` links to stage, anything else to prod.

## Develop

```bash
npm ci
npm run dev        # rebuilds into dist/ on change
npm run server     # Grafana (Telopi's image), Mimir, Loki and Tempo on localhost:3000
npm run typecheck && npm run lint && npm run test:ci
```

## Release

Bump `version` in `package.json`, add its section to `CHANGELOG.md`, merge, then
push the tag `vX.Y.Z`. The *Release* workflow builds the plugin and publishes
`optiop-telopi-app-X.Y.Z.zip` with its SHA-256 as the GitHub release. Telopi's
tenant Grafanas install it from there, pinned by version (optiop/gaas,
`grafana.plugins` in a tenant's values; the Hetzner README, "Grafana plugins").
The repository is public because Grafana's installer cannot send a token.
