// "Xloer Deneme": a copy to try changes with beside the installed Xloer, as a
// folder that runs without being installed (dist/deneme/win-unpacked). Under
// this name the app keeps data of its own, started from a copy of the real
// data, and leaves the installed one's updates and start-up entry alone.
import { build, Platform } from 'electron-builder';

const name = 'Xloer Deneme';
await build({
  targets: Platform.WINDOWS.createTarget('dir'),
  publish: 'never',
  config: {
    extraMetadata: { name: 'xloer-deneme', productName: name },
    appId: 'com.mericsdc.xloer.deneme',
    productName: name,
    electronDist: 'node_modules/electron/dist',
    directories: { output: 'dist/deneme' },
    extraResources: [],
    publish: null,
  },
});
