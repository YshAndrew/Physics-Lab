/* Physics-Lab M40：实验报告 Markdown 子集 → 安全语义化 HTML（零依赖，浏览器/Node 共用）。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReportHtml = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function inline(value) {
    let text = escapeHtml(value);
    text = text.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    return text;
  }
  function cells(line) {
    const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return s.split('|').map(c => c.trim());
  }
  function isSeparator(line) {
    return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line || '');
  }
  function renderMarkdown(md) {
    const lines = String(md == null ? '' : md).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    for (let i = 0; i < lines.length;) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }
      const h = line.match(/^(#{1,4})\s+(.+)$/);
      if (h) { const level = h[1].length; out.push('<h' + level + '>' + inline(h[2]) + '</h' + level + '>'); i++; continue; }
      if (line.trim().startsWith('|') && i + 1 < lines.length && isSeparator(lines[i + 1])) {
        const head = cells(line); i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(cells(lines[i])); i++; }
        let table = '<div class="table-wrap"><table><thead><tr>' + head.map(c => '<th scope="col">' + inline(c) + '</th>').join('') + '</tr></thead><tbody>';
        rows.forEach(row => { table += '<tr>' + head.map((_, k) => '<td>' + inline(row[k] == null ? '' : row[k]) + '</td>').join('') + '</tr>'; });
        out.push(table + '</tbody></table></div>'); continue;
      }
      if (/^\s*[-*]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*[-*]\s+/, '')); i++; }
        out.push('<ul>' + items.map(item => '<li>' + inline(item) + '</li>').join('') + '</ul>'); continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*\d+[.)]\s+/, '')); i++; }
        out.push('<ol>' + items.map(item => '<li>' + inline(item) + '</li>').join('') + '</ol>'); continue;
      }
      out.push('<p>' + inline(line.trim()) + '</p>'); i++;
    }
    return out.join('\n');
  }
  function document(md, screenshot, title) {
    const safeTitle = escapeHtml(title || 'Physics-Lab 实验报告');
    const img = typeof screenshot === 'string' && /^data:image\/(?:png|jpeg);base64,[a-z0-9+/=\s]+$/i.test(screenshot) ? screenshot : '';
    return '<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + safeTitle + '</title>' +
      '<style>body{font-family:system-ui,-apple-system,"PingFang SC",sans-serif;max-width:920px;margin:24px auto;padding:0 16px;line-height:1.7;color:#172033}h1{border-bottom:2px solid #3468c0;padding-bottom:.35em}h2{margin-top:1.6em;color:#244f91}p{margin:.45em 0}.table-wrap{overflow-x:auto;margin:12px 0}table{border-collapse:collapse;width:100%;font-size:14px}th,td{border:1px solid #c8d2e1;padding:7px 10px;text-align:right;white-space:nowrap}th:first-child,td:first-child{text-align:left}th{background:#edf3fb}code{background:#f1f4f8;padding:2px 5px;border-radius:4px}.report-image{max-width:100%;height:auto;border:1px solid #ccd5e1;border-radius:8px}@media print{body{margin:0;max-width:none}.table-wrap{overflow:visible}}</style></head><body><main>' +
      renderMarkdown(md) + (img ? '<section><h2>场景截图</h2><img class="report-image" alt="Physics-Lab 当前场景截图" src="' + img + '"></section>' : '') +
      '</main></body></html>';
  }
  return { escapeHtml, renderMarkdown, document };
});
