const config = {
  appId: 'studio.cinastar.app',
  appName: 'CinaStar',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // When running against a remote production domain, set url: 'https://cinastar.studio'
    cleartext: false,
  },
  android: {
    backgroundColor: '#09090B',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#09090B',
      showSpinner: false,
    },
  },
};

export default config;
