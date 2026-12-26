App({
  globalData: {
    // 体验版使用已备案并配置证书的正式域名，HTTP 和 WebSocket 分别使用 HTTPS/WSS。
    apiBaseUrl: "https://baleine.top",
    wsBaseUrl: "wss://baleine.top",
    wechatTemplateId: "pvxrk8OchFTF2QdzUMCdKdaJyNy68gskw1KIus81tIE",
    displayName: ""
  },
  onLaunch() {
    const savedName = wx.getStorageSync("office_display_name");
    if (savedName) this.globalData.displayName = savedName;
  }
});
