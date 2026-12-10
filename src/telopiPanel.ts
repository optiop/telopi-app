/**
 * The Telopi panel (the customer portal) keeps everything that is not daily work:
 * billing, plan, keys, members, security and connecting new sources. A tenant's
 * Grafana is <tenant>.grafana.telopi.com (prod) or <tenant>.grafana.stage.telopi.com
 * and play.stage.telopi.com (stage), so the panel's address follows the host.
 */
export type PanelSection = '' | 'billing' | 'settings' | 'keys' | 'security' | 'connect' | 'data-policy' | 'usage';

export function telopiPanelBase(hostname: string = window.location.hostname): string {
  if (hostname === 'stage.telopi.com' || hostname.endsWith('.stage.telopi.com')) {
    return 'https://stage.telopi.com/app';
  }
  return 'https://telopi.com/app';
}

export function telopiPanelUrl(section: PanelSection = '', hostname?: string): string {
  const base = telopiPanelBase(hostname);
  return section ? `${base}/${section}` : base;
}
