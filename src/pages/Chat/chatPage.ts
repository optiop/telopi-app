import { EmbeddedScene, SceneAppPage, SceneReactObject } from '@grafana/scenes';
import { PageLayoutType } from '@grafana/data';
import { ChatView } from './ChatView';
import { prefixRoute } from '../../utils/utils.routing';
import { ROUTES } from '../../constants';

/** Only the chat: no page title or cards, so it fills the page like Claude's chat does. */
export const chatPage = new SceneAppPage({
  title: 'Chat',
  url: prefixRoute(ROUTES.Chat),
  routePath: ROUTES.Chat,
  layout: PageLayoutType.Custom,
  getScene: () => new EmbeddedScene({ body: new SceneReactObject({ component: ChatView }) }),
});
