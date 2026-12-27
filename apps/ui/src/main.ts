import { provideBrowserGlobalErrorListeners } from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { App } from "./app/app";
import { APP_BRIDGE } from "./app/app-bridge";
import { setFavicon } from "./app/brand";
import { ElectronBridge } from "./app/electron-bridge";

setFavicon();
bootstrapApplication(App, {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: APP_BRIDGE, useFactory: () => ElectronBridge.fromWindow() },
  ],
}).catch((error: unknown) => {
  console.error(error);
});
