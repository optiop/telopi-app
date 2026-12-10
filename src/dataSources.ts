import { DataSourceInstanceSettings } from '@grafana/data';
import { getDataSourceSrv } from '@grafana/runtime';

/** Telopi provisions these in every tenant's Grafana; any other of the same type is the fallback. */
const PREFERRED: Record<string, string> = {
  prometheus: 'gaas-mimir',
  loki: 'gaas-loki',
  tempo: 'gaas-tempo',
};

export function findDataSource(type: 'prometheus' | 'loki' | 'tempo'): DataSourceInstanceSettings | undefined {
  const list = getDataSourceSrv().getList({ type });
  return list.find((ds) => ds.uid === PREFERRED[type]) ?? list[0];
}
