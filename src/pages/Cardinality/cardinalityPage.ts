import { EmbeddedScene, SceneAppPage, SceneFlexItem, SceneFlexLayout, SceneReactObject } from '@grafana/scenes';
import { CardinalityView } from './CardinalityView';
import { prefixRoute } from '../../utils/utils.routing';
import { ROUTES } from '../../constants';

export const cardinalityPage = new SceneAppPage({
  title: 'Cardinality',
  url: prefixRoute(ROUTES.Cardinality),
  routePath: ROUTES.Cardinality,
  subTitle: 'Which metrics and labels make up your series, and what to drop.',
  getScene: () =>
    new EmbeddedScene({
      body: new SceneFlexLayout({
        children: [new SceneFlexItem({ body: new SceneReactObject({ component: CardinalityView }) })],
      }),
    }),
});
