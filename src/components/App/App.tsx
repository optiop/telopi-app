import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { SceneApp, useSceneApp } from '@grafana/scenes';
import { AppRootProps } from '@grafana/data';
import { PluginPropsContext } from '../../utils/utils.plugin';
import { prefixRoute } from '../../utils/utils.routing';
import { OLD_ROUTES, ROUTES } from '../../constants';
import { chatPage } from '../../pages/Chat/chatPage';
import { usagePage } from '../../pages/Usage/usagePage';

function getSceneApp() {
  return new SceneApp({
    pages: [chatPage, usagePage],
    urlSyncOptions: {
      updateUrlOnInit: true,
      createBrowserHistorySteps: true,
    },
  });
}

function AppWithScenes() {
  const scene = useSceneApp(getSceneApp);

  return <scene.Component model={scene} />;
}

/** Old links (Home, Cardinality) and the bare app path go to the pages that replaced them. */
export function AppRoutes() {
  return (
    <Routes>
      {Object.entries(OLD_ROUTES).map(([from, to]) => (
        <Route key={from} path={`${from}/*`} element={<Navigate to={prefixRoute(to)} replace />} />
      ))}
      <Route index element={<Navigate to={prefixRoute(ROUTES.Chat)} replace />} />
      <Route path="*" element={<AppWithScenes />} />
    </Routes>
  );
}

function App(props: AppRootProps) {
  return (
    <PluginPropsContext.Provider value={props}>
      <AppRoutes />
    </PluginPropsContext.Provider>
  );
}

export default App;
