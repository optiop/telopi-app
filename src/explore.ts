/** A link to Explore with one data source and an optional query. */
export function exploreUrl(datasourceUid: string, expr = '', from = 'now-1h'): string {
  const panes = {
    a: {
      datasource: datasourceUid,
      queries: [{ refId: 'A', datasource: { uid: datasourceUid }, expr }],
      range: { from, to: 'now' },
    },
  };
  return `/explore?schemaVersion=1&panes=${encodeURIComponent(JSON.stringify(panes))}`;
}
