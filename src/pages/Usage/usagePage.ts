import { EmbeddedScene, SceneAppPage, SceneFlexItem, SceneFlexLayout, SceneReactObject } from '@grafana/scenes';
import { UsageView } from './UsageView';
import { prefixRoute } from '../../utils/utils.routing';
import { ROUTES } from '../../constants';

export const usagePage = new SceneAppPage({
  title: 'Usage',
  url: prefixRoute(ROUTES.Usage),
  routePath: ROUTES.Usage,
  subTitle: 'Which data costs you the most, and what you could stop sending.',
  getScene: () =>
    new EmbeddedScene({
      body: new SceneFlexLayout({
        children: [new SceneFlexItem({ body: new SceneReactObject({ component: UsageView }) })],
      }),
    }),
});
