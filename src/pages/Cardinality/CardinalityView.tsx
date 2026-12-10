import React, { useEffect, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2, locationUtil } from '@grafana/data';
import {
  Alert,
  Button,
  IconButton,
  LinkButton,
  LoadingPlaceholder,
  RadioButtonGroup,
  Stack,
  Text,
  useStyles2,
} from '@grafana/ui';
import { LabelNamesResponse, LabelValuesResponse, metricSelector, share, topLabels, topValues } from './api';
import { findDataSource } from '../../dataSources';
import { exploreUrl } from '../../explore';
import { telopiPanelUrl } from '../../telopiPanel';

const LIMITS = [10, 20, 50].map((n) => ({ label: `Top ${n}`, value: n }));

const fmt = (n: number) => n.toLocaleString();
const pct = (x: number) => `${(x * 100).toFixed(x < 0.01 ? 2 : 1)}%`;

function errorText(e: unknown): string {
  const err = e as { status?: number; data?: { message?: string; error?: string } };
  const detail = err?.data?.message ?? err?.data?.error;
  return `${err?.status ? `HTTP ${err.status}: ` : ''}${detail ?? 'Mimir did not answer.'}`;
}

function Bar({ value }: { value: number }) {
  const s = useStyles2(getStyles);
  return (
    <div className={s.bar} title={pct(value)}>
      <div className={s.barFill} style={{ width: `${Math.max(value * 100, 0.5)}%` }} />
    </div>
  );
}

/** The labels behind one metric's series, loaded when its row is opened. */
function MetricLabels({ uid, metric, series }: { uid: string; metric: string; series: number }) {
  const s = useStyles2(getStyles);
  const [data, setData] = useState<LabelNamesResponse>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let live = true;
    topLabels(uid, 10, metricSelector(metric)).then(
      (d) => live && setData(d),
      (e) => live && setError(errorText(e))
    );
    return () => {
      live = false;
    };
  }, [uid, metric]);
  if (error) {
    return (
      <Alert severity="warning" title="Could not load its labels">
        {error}
      </Alert>
    );
  }
  if (!data) {
    return <LoadingPlaceholder text="Loading its labels…" />;
  }
  const labels = data.cardinality.filter((l) => l.label_name !== '__name__');
  return (
    <div className={s.detail}>
      <Text variant="bodySmall" color="secondary">
        {fmt(series)} series. The labels with the most distinct values multiply them; dropping or aggregating one of
        these is usually the cheapest fix.
      </Text>
      <table className={s.table}>
        <thead>
          <tr>
            <th>Label</th>
            <th className={s.num}>Distinct values</th>
          </tr>
        </thead>
        <tbody>
          {labels.map((l) => (
            <tr key={l.label_name}>
              <td className={s.mono}>{l.label_name}</td>
              <td className={s.num}>{fmt(l.label_values_count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CardinalityView() {
  const s = useStyles2(getStyles);
  const ds = findDataSource('prometheus');
  const [limit, setLimit] = useState(20);
  const [metrics, setMetrics] = useState<LabelValuesResponse>();
  const [labels, setLabels] = useState<LabelNamesResponse>();
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState<string>();
  const [loading, setLoading] = useState(true);

  const [reload, setReload] = useState(0);
  const uid = ds?.uid;

  useEffect(() => {
    if (!uid) {
      return;
    }
    let live = true;
    Promise.all([topValues(uid, '__name__', limit), topLabels(uid, limit)])
      .then(([m, l]) => {
        if (live) {
          setMetrics(m);
          setLabels(l);
          setError(undefined);
        }
      })
      .catch((e) => {
        if (live) {
          setMetrics(undefined);
          setLabels(undefined);
          setError(errorText(e));
        }
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [uid, limit, reload]);

  const load = () => {
    setLoading(true);
    setReload((n) => n + 1);
  };

  if (!ds) {
    return <Alert title="No metrics data source">This Grafana has no Prometheus or Mimir data source to read.</Alert>;
  }

  const total = metrics?.series_count_total ?? 0;
  const names = metrics?.labels[0];

  return (
    <div className={s.page}>
      <Stack justifyContent="space-between" alignItems="center" wrap="wrap">
        <Text color="secondary">
          Active series in {ds.name}, for this Grafana only. Every series is billed and stored, so the biggest metrics
          below are where savings are.
        </Text>
        <Stack gap={1}>
          <RadioButtonGroup
            options={LIMITS}
            value={limit}
            onChange={(n) => {
              setLoading(true);
              setLimit(n);
            }}
            size="sm"
          />
          <IconButton name="sync" tooltip="Reload" onClick={load} />
        </Stack>
      </Stack>

      {error && (
        <Alert severity="error" title="Mimir's cardinality API did not answer">
          {error}
        </Alert>
      )}

      {loading && !metrics && <LoadingPlaceholder text="Counting your series…" />}

      {metrics && labels && (
        <>
          <div className={s.stats}>
            <div className={s.stat}>
              <div className={s.statValue}>{fmt(total)}</div>
              <div className={s.statLabel}>active series</div>
            </div>
            <div className={s.stat}>
              <div className={s.statValue}>{fmt(names?.label_values_count ?? 0)}</div>
              <div className={s.statLabel}>metric names</div>
            </div>
            <div className={s.stat}>
              <div className={s.statValue}>{fmt(labels.label_names_count)}</div>
              <div className={s.statLabel}>label names</div>
            </div>
            <div className={s.stat}>
              <div className={s.statValue}>
                {pct(share(names?.cardinality.slice(0, 10).reduce((a, c) => a + c.series_count, 0) ?? 0, total))}
              </div>
              <div className={s.statLabel}>of series in the top 10 metrics</div>
            </div>
          </div>

          <section>
            <Text element="h2" variant="h4">
              Metrics with the most series
            </Text>
            <table className={s.table}>
              <thead>
                <tr>
                  <th className={s.rank}>#</th>
                  <th>Metric</th>
                  <th className={s.num}>Series</th>
                  <th className={s.shareCol}>Share</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(names?.cardinality ?? []).map((m, i) => {
                  const isOpen = open === m.label_value;
                  return (
                    <React.Fragment key={m.label_value}>
                      <tr className={s.row}>
                        <td className={s.rank}>{i + 1}</td>
                        <td className={s.mono}>
                          <IconButton
                            name={isOpen ? 'angle-down' : 'angle-right'}
                            aria-label={isOpen ? 'Hide labels' : 'Show labels'}
                            onClick={() => setOpen(isOpen ? undefined : m.label_value)}
                          />
                          {m.label_value}
                        </td>
                        <td className={s.num}>{fmt(m.series_count)}</td>
                        <td className={s.shareCol}>
                          <Stack alignItems="center" gap={1}>
                            <Bar value={share(m.series_count, total)} />
                            <span className={s.muted}>{pct(share(m.series_count, total))}</span>
                          </Stack>
                        </td>
                        <td className={s.actions}>
                          <LinkButton
                            size="sm"
                            variant="secondary"
                            fill="text"
                            icon="compass"
                            href={locationUtil.assureBaseUrl(exploreUrl(ds.uid, m.label_value))}
                          >
                            Explore
                          </LinkButton>
                          <LinkButton
                            size="sm"
                            variant="secondary"
                            fill="text"
                            icon="trash-alt"
                            href={telopiPanelUrl('data-policy')}
                            target="_blank"
                            tooltip="Drop rules are set in the Telopi panel's Data policy, by owners and admins"
                          >
                            Drop…
                          </LinkButton>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td />
                          <td colSpan={4}>
                            <MetricLabels uid={ds.uid} metric={m.label_value} series={m.series_count} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </section>

          <section>
            <Text element="h2" variant="h4">
              Labels with the most distinct values
            </Text>
            <Text variant="bodySmall" color="secondary">
              A label with many values (IDs, paths, pod names) multiplies every metric that carries it.
            </Text>
            <table className={s.table}>
              <thead>
                <tr>
                  <th className={s.rank}>#</th>
                  <th>Label</th>
                  <th className={s.num}>Distinct values</th>
                  <th className={s.shareCol}>Share of all values</th>
                </tr>
              </thead>
              <tbody>
                {labels.cardinality.map((l, i) => (
                  <tr key={l.label_name} className={s.row}>
                    <td className={s.rank}>{i + 1}</td>
                    <td className={s.mono}>{l.label_name}</td>
                    <td className={s.num}>{fmt(l.label_values_count)}</td>
                    <td className={s.shareCol}>
                      <Stack alignItems="center" gap={1}>
                        <Bar value={share(l.label_values_count, labels.label_values_count_total)} />
                        <span className={s.muted}>
                          {pct(share(l.label_values_count, labels.label_values_count_total))}
                        </span>
                      </Stack>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <Stack justifyContent="flex-end">
            <Button
              variant="secondary"
              fill="text"
              icon="external-link-alt"
              onClick={() => window.open(telopiPanelUrl('usage'), '_blank')}
            >
              Usage and billing in the Telopi panel
            </Button>
          </Stack>
        </>
      )}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  page: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(3), maxWidth: 1200 }),
  stats: css({ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: theme.spacing(2) }),
  stat: css({
    padding: theme.spacing(2),
    borderRadius: theme.shape.radius.default,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
  }),
  statValue: css({ fontSize: theme.typography.h2.fontSize, fontWeight: theme.typography.fontWeightMedium }),
  statLabel: css({ color: theme.colors.text.secondary }),
  table: css({
    width: '100%',
    marginTop: theme.spacing(1.5),
    borderCollapse: 'collapse',
    'th, td': {
      padding: theme.spacing(0.75, 1),
      borderBottom: `1px solid ${theme.colors.border.weak}`,
      textAlign: 'left',
    },
    th: { color: theme.colors.text.secondary, fontWeight: theme.typography.fontWeightMedium },
  }),
  row: css({ '&:hover': { background: theme.colors.action.hover } }),
  rank: css({ width: 40, color: theme.colors.text.secondary }),
  num: css({ textAlign: 'right !important' as 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }),
  shareCol: css({ width: 260 }),
  mono: css({ fontFamily: theme.typography.fontFamilyMonospace, wordBreak: 'break-all' }),
  muted: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    whiteSpace: 'nowrap',
  }),
  actions: css({ whiteSpace: 'nowrap', textAlign: 'right !important' as 'right' }),
  bar: css({
    flex: 1,
    height: 8,
    minWidth: 120,
    borderRadius: theme.shape.radius.pill,
    background: theme.colors.background.canvas,
  }),
  barFill: css({ height: '100%', borderRadius: theme.shape.radius.pill, background: theme.colors.primary.main }),
  detail: css({ padding: theme.spacing(1, 0, 2), maxWidth: 560 }),
});
