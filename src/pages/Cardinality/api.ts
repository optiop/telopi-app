import { getBackendSrv } from '@grafana/runtime';

/**
 * Mimir's cardinality API, read through this Grafana's own Mimir data source
 * (/api/datasources/proxy/uid/<uid>/...). The data source already sends this
 * tenant's X-Scope-OrgID, so the numbers are this tenant's and nobody else's,
 * and any member who can query the data source can read them.
 * https://grafana.com/docs/mimir/latest/references/http-api/#label-names-cardinality
 */

export interface LabelValueCount {
  label_value: string;
  series_count: number;
}

export interface LabelValuesResponse {
  series_count_total: number;
  labels: Array<{
    label_name: string;
    label_values_count: number;
    series_count: number;
    cardinality: LabelValueCount[];
  }>;
}

export interface LabelNamesResponse {
  label_values_count_total: number;
  label_names_count: number;
  cardinality: Array<{ label_name: string; label_values_count: number }>;
}

function base(datasourceUid: string): string {
  return `/api/datasources/proxy/uid/${encodeURIComponent(datasourceUid)}/api/v1/cardinality`;
}

/** The query string Mimir expects: repeated label_names[] and an optional selector. */
export function query(params: { labelNames?: string[]; selector?: string; limit: number }): string {
  const q = new URLSearchParams();
  for (const name of params.labelNames ?? []) {
    q.append('label_names[]', name);
  }
  if (params.selector) {
    q.set('selector', params.selector);
  }
  q.set('limit', String(params.limit));
  return q.toString();
}

/** The metrics (values of __name__) with the most series, or a label's values within a selector. */
export function topValues(datasourceUid: string, labelName: string, limit: number, selector?: string) {
  return getBackendSrv().get<LabelValuesResponse>(
    `${base(datasourceUid)}/label_values?${query({ labelNames: [labelName], selector, limit })}`,
    undefined,
    undefined,
    { showErrorAlert: false }
  );
}

/** Label names ranked by how many distinct values they have, optionally within a selector. */
export function topLabels(datasourceUid: string, limit: number, selector?: string) {
  return getBackendSrv().get<LabelNamesResponse>(
    `${base(datasourceUid)}/label_names?${query({ selector, limit })}`,
    undefined,
    undefined,
    { showErrorAlert: false }
  );
}

/** A selector for one metric name, quoting it the way PromQL needs. */
export function metricSelector(name: string): string {
  return `{__name__="${name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"}`;
}

export function share(part: number, total: number): number {
  return total > 0 ? part / total : 0;
}
