# 开发 B · 灯饰虚拟台账

这是 Sheet 2、3、4 的独立导入演示。所有编号和交易均为虚构，客户 101–103、业务员 11–12 仅用于表间关联，不能当作现有账号 ID。未读取应用配置，未连接业务库，未改动共享模型。页面可离线打开。

## 运行

在仓库根目录使用带 SQLite serialize 支持的 Python 3.11+。只依赖标准库。

```powershell
server\.venv\Scripts\python.exe -B server\tools\sheet_demo\import_demo.py
server\.venv\Scripts\python.exe -B server\tools\sheet_demo\import_demo.py --export
```

第一条只在内存中校验和汇总。第二条在 server/build 下生成新的 sheet-demo-随机编号 目录，内含 index.html 和 demo.sqlite3。每次独立输出，不覆盖历史结果。脚本不自动清理文件。测试可在 server 目录用 Python 的 unittest discover 指定 tests 目录和 test_sheet_demo.py 文件。

## 三张表怎么对应

| 样表 | 一行表示 | 关联规则 |
| --- | --- | --- |
| sheet2.csv | 物料及其供应商 | 物料编号唯一，同一供应商编号须对应同一名称 |
| sheet3.csv | 销售订单的一行明细 | 订单号与行号组合唯一。同单客户、业务员和日期须一致。按行计算再汇总成单 |
| sheet4.csv | 一笔入库或出库 | 按日期升序，同日按文件顺序。入库留空订单号和行号，出库关联订单行，可分批发货 |

CSV 使用 UTF-8，表头和列顺序固定。当前样表按整件计量，正整数数量、正单价、金额以分存储，日期采用 YYYY-MM-DD。当前只模拟采购入库与销售出库，不包含退货、调拨、税费和折扣。出库不可早于下单，不能超过订购量或可用库存。任一行错误都会回滚本批数据。

## 验收与衔接

- 3 家供应商、6 种物料、8 笔订单、10 行订单明细、18 笔库存流水。总金额 5,247.00 元。
- SO001 两行合计 1,200.00 元。SO006 首行分两次出库共 30 只。SO008 订购 12 条线性灯条，已发 6 条，待发 6 条。待发量未从实物库存中扣除。
- stock 视图汇总每种物料的实物结存。fulfillment 视图按订单行展示剩余待发数量。
- 正式 Excel 尚未提供，CSV 表头为暂定格式。接入前需核对外部客户与业务员编号映射、订单唯一键、计量单位和金额口径。虚拟库 orders.code 是外部订单号，amount_cents 是分，不能直接覆盖应用 orders 表。当前演示不写入小程序或后台。请勿把真实业务表放到受 Git 跟踪的样表位置。
