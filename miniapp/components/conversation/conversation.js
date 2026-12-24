const { request } = require('../../utils/request');
const createDetail = require('../../utils/customer-detail');
const { data, onLoad, onUnload, onPullDownRefresh, ...methods } = createDetail(request, wx);

Component({
  properties: { session: Object },
  data,
  lifetimes: {
    attached() {
      const session = this.data.session;
      this.setData({ draft: session.draft, fromFile: session.fromFile });
      onLoad.call(this, { id: session.id, view: 'chat' });
    },
    detached() { onUnload.call(this); },
  },
  methods: {
    ...methods,
    notifyList(change) {
      if (!this.disposed) this.triggerEvent('updated', { id: Number(this.customerId), ...change });
    },
  },
});
