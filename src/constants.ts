import pluginJson from './plugin.json';

export const PLUGIN_BASE_URL = `/a/${pluginJson.id}`;

export enum ROUTES {
  Home = 'home',
  Cardinality = 'cardinality',
}

/** The Real User Monitoring app (optiop/telopi-rum), linked to when it is installed. */
export const RUM_APP_ID = 'optiop-telopirum-app';
