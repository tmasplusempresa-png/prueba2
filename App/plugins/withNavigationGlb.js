const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

/**
 * Copia Navigation.glb a android/app/src/main/assets para Mapbox LocationPuck3D
 * (`asset://Navigation.glb`). Sin esto, require() en Android suele fallar.
 */
function withNavigationGlb(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const src = path.join(
        cfg.modRequest.projectRoot,
        'assets',
        'vehicles',
        'Navigation.glb',
      );
      const destDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'assets',
      );
      if (!fs.existsSync(src)) {
        console.warn('[withNavigationGlb] missing', src);
        return cfg;
      }
      fs.mkdirSync(destDir, { recursive: true });
      fs.copyFileSync(src, path.join(destDir, 'Navigation.glb'));
      return cfg;
    },
  ]);
}

module.exports = withNavigationGlb;
