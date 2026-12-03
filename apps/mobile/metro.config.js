const { getSentryExpoConfig } = require("@sentry/react-native/metro");

const config = getSentryExpoConfig(__dirname);

// Expo's bundled Metro 0.83.3 still sets this. Metro 0.83.8 removed it.
if (config.watcher) {
  config.watcher = { ...config.watcher };
  delete config.watcher.unstable_workerThreads;
}

module.exports = config;
