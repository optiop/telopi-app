# Changelog

## 0.1.0 (2026-12-10)

First version: Telopi inside the customer's Grafana (PLT-199, PLT-319).

- **Home** (the app's default page): an "Ask Telopi" box that matches a question
  to the right place (Explore metrics, logs or traces; the Kubernetes, Machines
  and Uptime dashboards; alerting; a new dashboard; Cardinality; Real User
  Monitoring) and finds dashboards by title. Questions about billing, plan,
  keys, members or connecting sources point to the Telopi panel. Below it:
  cards for daily work, the tenant's dashboards, and a link to the Telopi panel.
  The box matches keywords; it does not call a language model yet.
- **Cardinality**: the tenant's active series, the metrics with the most series
  and their share, the labels behind each metric, and the labels with the most
  distinct values, from Mimir's cardinality API through the Grafana's own Mimir
  data source. "Explore" opens a metric in Explore; "Drop…" opens the Telopi
  panel's Data policy, where owners and admins set drop rules.
