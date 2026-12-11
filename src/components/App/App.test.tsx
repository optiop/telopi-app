import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AppRoutes } from './App';

// The real pages would load all of Grafana; only the redirects are under test here.
jest.mock('@grafana/scenes', () => ({
  SceneApp: jest.fn(),
  useSceneApp: () => ({ Component: () => <div>scenes</div> }),
}));
jest.mock('../../pages/Chat/chatPage', () => ({ chatPage: {} }));
jest.mock('../../pages/Usage/usagePage', () => ({ usagePage: {} }));

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function at(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/a/optiop-telopi-app/*" element={<AppRoutes />} />
      </Routes>
      <Where />
    </MemoryRouter>
  );
  return screen.getByTestId('where').textContent;
}

describe('AppRoutes', () => {
  it.each([
    ['/a/optiop-telopi-app/home', '/a/optiop-telopi-app/chat'],
    ['/a/optiop-telopi-app/cardinality', '/a/optiop-telopi-app/usage'],
    ['/a/optiop-telopi-app', '/a/optiop-telopi-app/chat'],
    ['/a/optiop-telopi-app/usage', '/a/optiop-telopi-app/usage'],
  ])('sends %s to %s', (from, to) => {
    expect(at(from)).toBe(to);
  });
});
