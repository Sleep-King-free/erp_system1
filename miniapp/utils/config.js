// utils/config.js —— 全局配置
//
// 【只改这里一处，全项目生效】
// 后端地址不能写 127.0.0.1：小程序运行在开发者工具/手机里，
// 127.0.0.1 指向的是它自己，不是你的电脑。
// 必须填你电脑在局域网里的 IP，查法：Windows 命令行执行 ipconfig，
// 找「IPv4 地址」，形如 192.168.1.5，后面接 :8000
//
// 例：http://192.168.1.5:8000
const BASE_URL = 'http://192.168.1.5:8000';

// 接口前缀（后端路由统一挂在 /api/v1 下）
const API_PREFIX = '/api/v1';

module.exports = {
  BASE_URL,
  API_PREFIX,
  API: BASE_URL + API_PREFIX,
};
