"""单据识别服务：调视觉大模型，把单据图片转成结构化字段。

边界（与答辩项目「单据录入系统」保持一致）：
    本服务只负责「图 -> 字段」，读不到就留空，绝不编造。
    能不能入账由上层业务规则判断，不在这里做任何业务判断。

未抽取的字段：单据编号 / 规格 / 单位 / 备注。
    这四列在 documents、document_items 表里都有，但本版 Prompt 不要求模型读，
    原因是当前 Prompt 是用 05 号询价函、06 号空白模板实测过的版本，
    加字段需要重新测准确率，留到后续版本再加。
"""
import base64
import json
import re
from decimal import Decimal

from app.core.config import settings

# 与答辩项目实测通过的 Prompt 一致，改动后必须重新测 05 / 06 两张图
PROMPT = """你是一个单据识别助手。请从这张图片中提取以下字段，只输出 JSON，不要任何解释文字，不要 markdown 代码块标记。

{
  "单据类型": "",
  "日期": "",
  "对方单位": "",
  "金额合计": "",
  "明细": [
    {"品名": "", "数量": "", "单价": "", "金额": ""}
  ]
}

规则：
1. 找不到的字段填空字符串，绝对不要编造。
2. 金额只保留数字，不要带货币符号。
3. 明细有几行就输出几行；如果图片不是单据，明细返回空数组。
4. 单据类型从「采购清单、询价函、发票、送货单、快递面单、其他」里选一个最贴近的。"""


class OcrError(Exception):
    """识别失败：配置缺失、网络异常，或模型返回的不是合法 JSON。"""


def _parse_json(content: str) -> dict:
    """从模型返回内容中解析 JSON，兼容 markdown 代码块包裹。"""
    content = content.strip()
    if content.startswith("```"):
        content = content.strip("`")
        if content.lower().startswith("json"):
            content = content[4:]
        content = content.strip()
    return json.loads(content, parse_float=Decimal)


def _clean_text(value) -> str:
    """空值统一成空字符串，其余转成去空白的字符串。"""
    if value is None:
        return ""
    return str(value).strip()


def _clean_number(value) -> str:
    """金额/数量清洗：去掉千分位逗号与货币符号，保留数字本身。

    不清洗成 float，是因为模型可能返回空串或「无」，转数字会直接抛异常；
    真正的数值校验放到入账环节做。
    """
    if value is None:
        return ""
    text = str(value).strip()
    if not text:
        return ""
    # 仅剥离明确的货币标记和完整的千分位。保留 "1,2" 等疑似误读供人工纠正。
    match = re.fullmatch(
        r"[¥￥$]?\s*([+-]?(?:[0-9]{1,3}(?:[,，][0-9]{3})+|[0-9]+)(?:\.[0-9]+)?)\s*元?",
        text,
    )
    return match[1].replace(",", "").replace("，", "") if match else text


def _normalize(raw: dict) -> dict:
    """把模型返回的中文键结构，映射成与 documents 表一致的英文键结构。"""
    if not isinstance(raw, dict):
        raise OcrError("模型返回的单据格式异常")
    rows = raw.get("明细")
    if rows is None or rows == "":
        rows = []
    if not isinstance(rows, list):
        raise OcrError("模型返回的明细不是列表，请重新识别或手动填写")
    items = []
    for index, row in enumerate(rows, 1):
        if not isinstance(row, dict):
            raise OcrError(f"第 {index} 行明细格式异常，请重新识别或手动填写")
        items.append(
            {
                "product_name": _clean_text(row.get("品名")),
                "quantity": _clean_number(row.get("数量")),
                "unit_price": _clean_number(row.get("单价")),
                "amount": _clean_number(row.get("金额")),
            }
        )

    return {
        "document_type": _clean_text(raw.get("单据类型")),
        "document_date": _clean_text(raw.get("日期")),
        "partner_name": _clean_text(raw.get("对方单位")),
        "total_amount": _clean_number(raw.get("金额合计")),
        "items": items,
    }


def recognize_document(image_bytes: bytes, mime: str) -> dict:
    """调视觉模型识别一张单据图，返回统一口径的 dict。

    参数：
        image_bytes: 图片二进制内容
        mime: 图片真实类型，如 image/jpeg、image/png

    返回：
        {
            "document_type": str, "document_date": str,
            "partner_name": str, "total_amount": str,
            "items": [{"product_name": str, "quantity": str,
                       "unit_price": str, "amount": str}, ...]
        }

    失败抛 OcrError，由接口层转成 HTTP 错误。
    """
    import httpx  # 延迟导入，避免未安装 httpx 时影响应用启动

    if not settings.AI_API_KEY:
        raise OcrError("未配置 AI_API_KEY，请在 server/.env 中填写")

    image_b64 = base64.b64encode(image_bytes).decode("utf-8")
    payload = {
        "model": settings.AI_MODEL,
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:{mime};base64,{image_b64}"},
                    },
                    {"type": "text", "text": PROMPT},
                ],
            }
        ],
        # 识别不需要创意，温度压低让输出稳定
        "temperature": 0.1,
        # 强制输出合法 JSON，否则模型可能先来一句「好的，以下是提取结果」
        "response_format": {"type": "json_object"},
    }
    headers = {
        "Authorization": f"Bearer {settings.AI_API_KEY}",
        "Content-Type": "application/json",
    }

    try:
        with httpx.Client(timeout=60.0) as client:
            resp = client.post(settings.AI_BASE_URL, json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
    except httpx.HTTPStatusError as exc:
        raise OcrError(f"模型接口返回 {exc.response.status_code}，请稍后重试") from exc
    except httpx.ConnectError as exc:
        # 证书校验失败几乎都是本机代理/抓包工具拦了 HTTPS，把原因直接写在报错里，省得只看到 ConnectError
        if "CERTIFICATE_VERIFY_FAILED" in str(exc):
            raise OcrError(
                "SSL 证书校验失败：本机有代理或抓包工具在拦截 HTTPS，"
                "请关闭代理后重试，或把该代理的根证书加入信任"
            ) from exc
        raise OcrError("连接模型接口失败，请稍后重试") from exc
    except httpx.TimeoutException as exc:
        raise OcrError("调用模型接口超时（60 秒），请稍后重试或压缩图片") from exc
    except Exception as exc:  # 其余网络异常
        raise OcrError(f"调用模型接口失败：{type(exc).__name__}") from exc

    try:
        content = data["choices"][0]["message"]["content"]
        if not isinstance(content, str):
            raise OcrError("模型返回内容不是文本")
        raw = _parse_json(content)
    except (KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
        raise OcrError("模型返回内容不是合法 JSON") from exc

    return _normalize(raw)
