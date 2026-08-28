/**
 * 极简 Markdown 渲染器（GFM 子集），零依赖。
 * 支持：标题、水平线、引用、有序/无序（可嵌套）列表、表格、围栏代码块、段落，
 * 以及行内的粗体、斜体、删除线、行内代码、链接与自动链接。
 */
(function (global) {
  'use strict';

  function escapeHtml(text) {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderInline(text) {
    var codes = [];
    var out = escapeHtml(text);

    // 先把行内代码抽走，避免其中的符号被后续规则误伤。
    out = out.replace(/`([^`]+)`/g, function (_, code) {
      codes.push(code);
      return '\u0000' + (codes.length - 1) + '\u0000';
    });

    out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, function (_, alt, src) {
      return '<img src="' + src + '" alt="' + alt + '" loading="lazy">';
    });
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, label, href) {
      var external = /^https?:/i.test(href);
      return (
        '<a href="' + href + '"' +
        (external ? ' target="_blank" rel="noopener noreferrer"' : '') +
        '>' + label + '</a>'
      );
    });
    // 自动链接：<https://example.com> 在转义后形如 &lt;https://example.com&gt;
    out = out.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, function (_, href) {
      return '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + href + '</a>';
    });

    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');

    return out.replace(/\u0000(\d+)\u0000/g, function (_, index) {
      return '<code>' + codes[Number(index)] + '</code>';
    });
  }

  var LIST_ITEM = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/;

  function isBlockStart(line) {
    return (
      line.trim() === '' ||
      /^#{1,6}\s/.test(line) ||
      /^\s*>/.test(line) ||
      /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line) ||
      /^\s*```/.test(line) ||
      LIST_ITEM.test(line) ||
      /^\s*\|/.test(line)
    );
  }

  function isTableDelimiter(line) {
    return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
  }

  function splitRow(line) {
    return line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map(function (cell) { return cell.trim(); });
  }

  /** 按缩进把连续的列表行折叠成一棵树，再递归渲染为嵌套列表。 */
  function renderList(lines) {
    var root = { indent: -1, children: [] };
    var stack = [root];

    lines.forEach(function (line) {
      var match = LIST_ITEM.exec(line);
      if (!match) {
        // 列表项的续行，并入上一项。
        var current = stack[stack.length - 1];
        if (current !== root) current.text += '\n' + line.trim();
        return;
      }
      var indent = match[1].replace(/\t/g, '  ').length;
      var node = {
        indent: indent,
        ordered: !match[2],
        text: match[4],
        children: []
      };
      while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
        stack.pop();
      }
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    });

    return renderNodes(root.children);
  }

  function renderNodes(nodes) {
    if (!nodes.length) return '';
    var tag = nodes[0].ordered ? 'ol' : 'ul';
    return '<' + tag + '>' + nodes.map(function (node) {
      return '<li>' + renderInline(node.text).replace(/\n/g, '<br>') +
        renderNodes(node.children) + '</li>';
    }).join('') + '</' + tag + '>';
  }

  function render(markdown) {
    var lines = String(markdown == null ? '' : markdown)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .split('\n');
    var html = '';
    var i = 0;

    while (i < lines.length) {
      var line = lines[i];

      if (line.trim() === '') { i++; continue; }

      // 围栏代码块
      var fence = /^\s*```(.*)$/.exec(line);
      if (fence) {
        var code = [];
        i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) {
          code.push(lines[i]);
          i++;
        }
        i++;
        var lang = fence[1].trim();
        html += '<pre><code' + (lang ? ' class="language-' + escapeHtml(lang) + '"' : '') +
          '>' + escapeHtml(code.join('\n')) + '</code></pre>';
        continue;
      }

      // 水平线
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        html += '<hr>';
        i++;
        continue;
      }

      // 标题
      var heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (heading) {
        var level = heading[1].length;
        html += '<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>';
        i++;
        continue;
      }

      // 表格
      if (/^\s*\|/.test(line) && i + 1 < lines.length && isTableDelimiter(lines[i + 1])) {
        var head = splitRow(line);
        i += 2;
        var body = '';
        while (i < lines.length && /^\s*\|/.test(lines[i])) {
          body += '<tr>' + splitRow(lines[i]).map(function (cell) {
            return '<td>' + renderInline(cell) + '</td>';
          }).join('') + '</tr>';
          i++;
        }
        html += '<div class="md-table-wrap"><table><thead><tr>' +
          head.map(function (cell) { return '<th>' + renderInline(cell) + '</th>'; }).join('') +
          '</tr></thead><tbody>' + body + '</tbody></table></div>';
        continue;
      }

      // 引用
      if (/^\s*>/.test(line)) {
        var quote = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) {
          quote.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        html += '<blockquote>' + render(quote.join('\n')) + '</blockquote>';
        continue;
      }

      // 列表
      if (LIST_ITEM.test(line)) {
        var items = [];
        while (i < lines.length && lines[i].trim() !== '' &&
          (LIST_ITEM.test(lines[i]) || /^\s{2,}\S/.test(lines[i]))) {
          items.push(lines[i]);
          i++;
        }
        html += renderList(items);
        continue;
      }

      // 段落
      var paragraph = [];
      while (i < lines.length && !isBlockStart(lines[i])) {
        paragraph.push(lines[i].trim());
        i++;
      }
      if (paragraph.length) {
        html += '<p>' + renderInline(paragraph.join('\n')).replace(/\n/g, '<br>') + '</p>';
      }
    }

    return html;
  }

  global.MiniMarkdown = { render: render, escapeHtml: escapeHtml };
})(window);
