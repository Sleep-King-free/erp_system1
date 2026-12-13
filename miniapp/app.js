// app.js —— 小程序入口
App({
  onLaunch() {
    // 进来先看有没有 token，没有就直接去登录页
    // （登录页本身不再判断，避免死循环）
    const token = wx.getStorageSync('erp_token');
    if (!token) {
      wx.reLaunch({ url: '/pages/login/login' });
    }
  },

  globalData: {
    // 从登录页传给列表页用，暂时不需要，留个位置
  },
});
