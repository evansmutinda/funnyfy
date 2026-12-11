// Expo app configuration
// Version: apps/mobile/version.json (bump via apps/mobile/scripts/bump-version.js or build scripts)
// Note: EXPO_PUBLIC_* environment variables are automatically available in the app
// They are loaded from:
// 1. .env file in this directory (for local development)
// 2. EAS secrets (for EAS builds - set via: eas secret:create)
// 3. System environment variables

const versionInfo = require('./version.json');
const { DARK_BG } = require('./constants/theme');

export default {
  expo: {
    name: 'FunnyFy',
    slug: 'funnyfyapp',
    version: versionInfo.version,
    platforms: ['android', 'ios'],
    orientation: 'portrait',
    icon: './assets/icon.png',
    splash: {
      image: './assets/splash-logo.png',
      resizeMode: 'contain',
      backgroundColor: DARK_BG,
    },
    updates: { fallbackToCacheTimeout: 0 },
    assetBundlePatterns: [
      'assets/**/*',
      '!assets/comparisons/source/**',
      '!assets/style-refs/**',
    ],
    ios: {
      supportsTablet: true,
      buildNumber: String(versionInfo.iosBuildNumber),
      infoPlist: {
        NSCameraUsageDescription: 'FunnyFy needs camera access to take photos for image generation.',
        NSPhotoLibraryUsageDescription: 'FunnyFy needs photo library access to pick photos for image generation.',
        NSPhotoLibraryAddUsageDescription: 'FunnyFy needs permission to save images to your photo library.',
      },
    },
    android: {
      package: 'com.evansks.funnyfyapp',
      versionCode: versionInfo.androidVersionCode,
      allowBackup: false,
      adaptiveIcon: {
        // Android crops the foreground to a circle; art is sized to survive that.
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: DARK_BG,
      },
      // Camera for capture only. Gallery pick uses the Android photo picker (no READ_MEDIA_*).
      permissions: ['CAMERA'],
      // Play Photo/Video policy: never ship broad gallery read. Strip merges from
      // expo-media-library / image-crop-picker / older storage APIs.
      blockedPermissions: [
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_AUDIO',
        'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.RECORD_AUDIO',
        'android.permission.MODIFY_AUDIO_SETTINGS',
      ],
    },
    androidNavigationBar: {
      backgroundColor: DARK_BG,
      barStyle: 'light-content',
    },
    androidStatusBar: {
      // Must match splash.backgroundColor or Expo warns on start.
      // Hex only — the word "transparent" is written into colors.xml and
      // aapt2 fails mergeDebugResources (IllegalStateException).
      backgroundColor: DARK_BG,
      barStyle: 'light-content',
      translucent: true,
    },
    web: { bundler: 'metro' },
    plugins: [
      [
        'expo-build-properties',
        {
          android: {
            compileSdkVersion: 36,
            targetSdkVersion: 36,
            buildToolsVersion: '36.0.0',
            // Play Console: DEX obfuscation was ~3% without R8 (needs ≥25%).
            // SDK 54: enableProguardInReleaseBuilds → enableMinifyInReleaseBuilds
            enableMinifyInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
            // Narrow keeps only — broad -keep packs suppress obfuscation %.
            extraProguardRules: [
              '# Reanimated / RN TurboModules',
              '-keep class com.swmansion.reanimated.** { *; }',
              '-keep class com.facebook.react.turbomodule.** { *; }',
              '# RevenueCat',
              '-keep class com.revenuecat.purchases.** { *; }',
            ].join('\n'),
          },
        },
      ],
      [
        '@sentry/react-native/expo',
        {
          organization: 'funnyfy',
          project: 'react-native',
        },
      ],
      'expo-secure-store',
      './plugins/withReleaseSigning.js',
      './plugins/withDarkNavigationBar.js',
      'expo-font',
      [
        'expo-navigation-bar',
        {
          backgroundColor: DARK_BG,
          barStyle: 'light',
        },
      ],
      [
        'expo-splash-screen',
        {
          backgroundColor: DARK_BG,
          image: './assets/splash-logo.png',
          resizeMode: 'contain',
          // Android 12+ masks the splash icon into a circle; keep it small enough to survive the crop.
          imageWidth: 200,
        },
      ],
      [
        'expo-media-library',
        {
          // Save to device album (write). Broad READ_MEDIA_* is blocked in android.blockedPermissions.
          photosPermission: 'Allow FunnyFy to access your photos.',
          savePhotosPermission: 'Allow FunnyFy to save your images.',
          isAccessMediaLocationEnabled: false,
        },
      ],
    ],
    extra: {
      // Correct EAS project ID provided by `eas build`
      eas: { projectId: '09895e1f-da8e-4d28-88e1-e8ba89949281' },
    },
  },
};
