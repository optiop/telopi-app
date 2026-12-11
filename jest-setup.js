// Jest setup provided by Grafana scaffolding
import './.config/jest-setup';

// jsdom has no setImmediate, so React's scheduler falls back to a MessageChannel whose open
// port keeps Jest from exiting after the run. Give it Node's setImmediate (captured before any
// test installs fake timers) so rendering tests leave nothing open.
if (typeof global.setImmediate !== 'function') {
  const { setImmediate, clearImmediate } = require('timers');
  global.setImmediate = setImmediate;
  global.clearImmediate = clearImmediate;
}
