// utils/config.js —— 全局配置
//
// 【只改这里一处，全项目生效】
// 当前在本机开发者工具模拟器中连接本机后端。
// 手机真机测试时需改为手机可访问的电脑地址，并调整后端监听地址。
const BASE_URL = 'http://127.0.0.1:8000';

// 接口前缀（后端路由统一挂在 /api/v1 下）
const API_PREFIX = '/api/v1';

module.exports = {
  BASE_URL,
  API_PREFIX,
  API: BASE_URL + API_PREFIX,
};
