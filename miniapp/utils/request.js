// utils/request.js —— 统一网络层
//
// 为什么要有这一层，而不是每个页面自己 wx.request：
//   1. 后端错误统一是 { detail: "..." }，自己解析容易漏，这里一次处理完；
//   2. 401 统一去登录页，不用每页写；
//   3. 超时、加载提示只写一次。
const { API } = require('./config');

const TOKEN_KEY = 'erp_token';
const recentReports = require('./recent-reports');
const followUp = require('./follow-up');

function getToken() {
  return wx.getStorageSync(TOKEN_KEY) || '';
}

function setToken(token) {
  followUp.clear();
  recentReports.clear();
  wx.setStorageSync(TOKEN_KEY, token);
}

function clearToken() {
  followUp.clear();
  recentReports.clear();
  wx.removeStorageSync(TOKEN_KEY);
}

/**
 * 发请求。
 * @param {object} opt
 * @param {string} opt.url      接口路径，如 '/documents'
 * @param {string} [opt.method] GET / POST
 * @param {object} [opt.data]
 * @param {boolean} [opt.auth]   是否需要带 token，默认 true
 * @param {boolean} [opt.quiet] 后台预览失败时由页面统一提示
 * @param {boolean} [opt.loading] 是否显示加载中，默认 false
 */
function request(opt) {
  const { url, method = 'GET', data, auth = true, loading = false, timeout = 30000 } = opt;

  if (loading) {
    wx.showLoading({ title: '请稍等', mask: true });
  }

  const header = {};
  if (auth) {
    const token = getToken();
    if (!token) {
      // 没登录就别发请求了，直接跳登录页，避免一堆 401
      if (loading) wx.hideLoading();
      wx.reLaunch({ url: '/pages/login/login' });
      return Promise.reject(new Error('未登录'));
    }
    header.Authorization = 'Bearer ' + token;
  }

  return new Promise((resolve, reject) => {
    wx.request({
      url: API + url,
      method,
      data,
      header,
      timeout,
      success(res) {
        if (loading) wx.hideLoading();

        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data);
          return;
        }

        // 401：token 过期或无效 → 回登录页
        if (res.statusCode === 401) {
          if (opt.quiet && header.Authorization !== 'Bearer ' + getToken()) { reject(new Error('会话已变更')); return; }
          clearToken();
          wx.reLaunch({ url: '/pages/login/login' });
          reject(new Error('登录已过期，请重新登录'));
          return;
        }

        // FastAPI 的错误体：{ detail: "文字" } 或 { detail: [{msg:...}] }
        let msg = '请求失败（' + res.statusCode + '）';
        const d = res.data && res.data.detail;
        if (typeof d === 'string') {
          msg = d;
        } else if (Array.isArray(d) && d.length) {
          msg = d[0].msg || msg;
        }
        if (!opt.quiet) wx.showToast({ title: msg, icon: 'none', duration: 2500 });
        const error = new Error(msg);
        error.statusCode = res.statusCode;
        reject(error);
      },
      fail(err) {
        if (loading) wx.hideLoading();
        // 这里最常见的原因是：后端没启动，或 config.js 里的 IP 填错了
        const msg = '连不上后端：' + (err.errMsg || '网络错误');
        if (!opt.quiet) wx.showModal({
          title: '网络请求失败',
          content: msg + '\n\n请检查：\n1. 后端是否已启动\n2. utils/config.js 里的 IP 是否是你电脑的局域网 IP',
          showCancel: false,
        });
        reject(new Error(msg));
      },
    });
  });
}

/**
 * 上传图片。和 request 分开写，因为 wx.uploadFile 的参数格式不同，
 * 且不能直接传 header 里的 JSON（要用 formData）。
 */
function uploadFile(opt) {
  const { url, filePath, name = 'file' } = opt;

  wx.showLoading({ title: '识别中', mask: true });

  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: API + url,
      filePath,
      name,
      timeout: 60000, // 视觉模型识别慢，给 60 秒
      header: {
        Authorization: 'Bearer ' + getToken(),
      },
      success(res) {
        wx.hideLoading();
        let body = res.data;
        try {
          body = JSON.parse(res.data);
        } catch (e) {
          // 保持原样
        }

        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(body);
          return;
        }

        let msg = (body && body.detail) || '识别失败（' + res.statusCode + '）';
        wx.showToast({ title: String(msg), icon: 'none', duration: 2500 });
        reject(new Error(msg));
      },
      fail(err) {
        wx.hideLoading();
        wx.showModal({
          title: '上传失败',
          content: (err.errMsg || '') + '\n\n请检查后端是否启动、IP 是否正确',
          showCancel: false,
        });
        reject(err);
      },
    });
  });
}

module.exports = {
  request,
  uploadFile,
  getToken,
  setToken,
  clearToken,
};
