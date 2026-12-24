const { request } = require('../../utils/request');
const createDetail = require('../../utils/customer-detail');

Page(createDetail(request, wx));
