import pluginJson from './plugin.json';

export const PLUGIN_BASE_URL = `/a/${pluginJson.id}`;

export enum ROUTES {
  Chat = 'chat',
  Usage = 'usage',
}

/** Paths of earlier versions, sent on to the page that replaced them. */
export const OLD_ROUTES: Record<string, ROUTES> = {
  home: ROUTES.Chat,
  cardinality: ROUTES.Usage,
};

/** The Real User Monitoring app (optiop/telopi-rum), linked to when it is installed. */
export const RUM_APP_ID = 'optiop-telopirum-app';
