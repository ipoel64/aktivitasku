module.exports = ({ config }) => {
  const isProd = process.env.EAS_BUILD_PROFILE === 'production';
  const plugins = (config.plugins || []).map((plugin) => {
    if (Array.isArray(plugin) && plugin[0] === 'expo-build-properties') {
      const androidCfg = { ...(plugin[1]?.android || {}) };
      androidCfg.reactNativeArchitectures = isProd
        ? 'armeabi-v7a,arm64-v8a'
        : 'armeabi-v7a,arm64-v8a,x86_64';
      return [
        'expo-build-properties',
        {
          ...(plugin[1] || {}),
          android: androidCfg,
        },
      ];
    }
    return plugin;
  });

  return {
    ...config,
    version: '1.2.0',
    plugins,
  };
};
