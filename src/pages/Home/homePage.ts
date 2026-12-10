import { EmbeddedScene, SceneAppPage, SceneFlexItem, SceneFlexLayout, SceneReactObject } from '@grafana/scenes';
import { HomeView } from './HomeView';
import { prefixRoute } from '../../utils/utils.routing';
import { ROUTES } from '../../constants';

export const homePage = new SceneAppPage({
  title: 'Telopi',
  url: prefixRoute(ROUTES.Home),
  routePath: ROUTES.Home,
  subTitle: 'Your daily work in one place. Billing, plan and keys stay in the Telopi panel.',
  getScene: () =>
    new EmbeddedScene({
      body: new SceneFlexLayout({
        children: [new SceneFlexItem({ body: new SceneReactObject({ component: HomeView }) })],
      }),
    }),
});
