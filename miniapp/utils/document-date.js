// 只转换明确的年月日；不猜测缺失信息，也不让非法日期自动滚动到下个月。
function normalizeDocumentDate(value) {
  if (value == null || String(value).trim() === '') return '';
  const text = String(value).trim();
  const match = text.match(/^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/) ||
    text.match(/^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/);
  if (!match) return null;
  const chinese = text.indexOf('年') !== -1;
  const year = Number(match[1]);
  const month = Number(match[chinese ? 2 : 3]);
  const day = Number(match[chinese ? 3 : 4]);
  if (year < 1 || month < 1 || month > 12) return null;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > days[month - 1]) return null;
  return match[1] + '-' + ('0' + month).slice(-2) + '-' + ('0' + day).slice(-2);
}

module.exports = { normalizeDocumentDate };
