const demo = require('../../utils/demo-ledger');

Page({
  data: {
    tabs: ['物料', '订单', '流水'], tab: 0, keyword: '', rows: [], expanded: '',
    orderCount: demo.orders.length, total: demo.total,
    pending: demo.orders.filter(o => o.pending).length,
  },
  onLoad() { this.filter(); },
  changeTab(e) { this.show(Number(e.currentTarget.dataset.tab), ''); },
  search(e) { this.show(this.data.tab, e.detail.value); },
  clear() { this.show(this.data.tab, ''); },
  show(tab, keyword) {
    this.setData({ tab, keyword, expanded: '' });
    this.filter();
  },
  filter() {
    const { tab, keyword } = this.data;
    const query = keyword.trim().toLowerCase();
    const rows = [demo.materials, demo.orders, demo.movements][tab].filter(row => {
      const fields = [row.code, row.product_name, row.spec, row.supplier, row.material,
        row.order_no, row.day, row.order_date];
      if (row.lines) {
        fields.push(row.pending ? '待发货' : '已发完');
        for (const line of row.lines) fields.push(line.material, line.product_name, line.supplier, line.spec);
      }
      return fields.some(value => value && value.toLowerCase().includes(query));
    });
    this.setData({ rows });
  },
  toggle(e) {
    const code = e.currentTarget.dataset.code;
    this.setData({ expanded: this.data.expanded === code ? '' : code });
  },
  movements(e) { this.show(2, e.currentTarget.dataset.code); },
});
