// pages/login/login.js
const { BASE_URL, API_PREFIX } = require('../../utils/config');
const { setToken } = require('../../utils/request');

Page({
  data: {
    username: 'sales1',
    password: '123456',
    loading: false,
    tip: '',
  },

  onLoad() {
    // 显示后端地址，联调时一眼能看出 IP 有没有配对
    this.setData({ tip: BASE_URL });
  },

  onUsername(e) {
    this.setData({ username: e.detail.value });
  },

  onPassword(e) {
    this.setData({ password: e.detail.value });
  },

  doLogin() {
    const { username, password, loading } = this.data;
    if (loading) return;
    if (!username || !password) {
      wx.showToast({ title: '账号密码都要填', icon: 'none' });
      return;
    }

    this.setData({ loading: true });

    // ⚠ 后端 /auth/login 用的是 OAuth2PasswordRequestForm，
    // 接收的是 application/x-www-form-urlencoded 表单，不是 JSON。
    // 发 JSON 会直接 422，这是最容易卡住的地方。
    wx.request({
      url: BASE_URL + API_PREFIX + '/auth/login',
      method: 'POST',
      header: { 'content-type': 'application/x-www-form-urlencoded' },
      data: {
        username,
        password,
        grant_type: 'password',
      },
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data.access_token) {
          setToken(res.data.access_token);
          wx.reLaunch({ url: '/pages/list/list' });
        } else {
          const msg = (res.data && res.data.detail) || '登录失败（' + res.statusCode + '）';
          wx.showToast({ title: String(msg), icon: 'none' });
        }
      },
      fail: (err) => {
        wx.showModal({
          title: '连不上后端',
          content:
            (err.errMsg || '') +
            '\n\n当前地址：' +
            BASE_URL +
            '\n\n请检查：\n1. 后端是否已启动（uvicorn）\n2. 手机和电脑是否同一个 WiFi\n3. utils/config.js 里的 IP 是不是你电脑的',
          showCancel: false,
        });
      },
      complete: () => {
        this.setData({ loading: false });
      },
    });
  },
});
