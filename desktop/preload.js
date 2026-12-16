const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('outreachForgeDesktop', {
  isDesktop: true,
  platform: process.platform
});
