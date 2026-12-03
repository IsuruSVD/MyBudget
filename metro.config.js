const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

const defaultResolveRequest = config.resolver.resolveRequest;

// victory-native@43.1.1 depends on react-native-skia@>=2.15.5 while Expo SDK 58
// bundles @shopify/react-native-skia@2.14.0; redirect all react-native-skia
// imports to @shopify/react-native-skia so SkiaPictureView registers only once.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const rewrittenModule =
    moduleName === 'react-native-skia'
      ? '@shopify/react-native-skia'
      : moduleName.startsWith('react-native-skia/')
        ? `@shopify/react-native-skia/${moduleName.slice('react-native-skia/'.length)}`
        : moduleName;

  if (defaultResolveRequest) {
    return defaultResolveRequest(context, rewrittenModule, platform);
  }
  return context.resolveRequest(context, rewrittenModule, platform);
};

module.exports = config;
