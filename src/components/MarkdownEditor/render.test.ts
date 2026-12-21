import { describe, expect, it } from 'vitest';
import { markdownToHtml, renderNoteMarkdown } from '@/utils/markdown';

describe('Markdown reading view', () => {
  it.each(['**', '****', '\\*\\*', '\\*\\*\\*\\*'])(
    'keeps %s around a colored phrase bold next to Chinese text',
    (marker) => {
      const slash = marker.startsWith('\\') ? '\\' : '';
      const text =
        '函数式接口中方法的返回值和方法的参数  与  内部调用方法的返回值和方法的参数相同';
      const wrapped = `${marker}${slash}<font style="color:#DF2A3F;">${text}${slash}</font>${marker}`;
      const html = renderNoteMarkdown(`并且${wrapped}时）\n下一行`, '', '');
      expect(html).toContain(
        `并且<strong><font data-md-color="#DF2A3F">${text}</font></strong>时）<br>下一行`
      );
    }
  );

  it('unwraps imported inline code colors without interpreting HTML code samples', () => {
    const font =
      '<font style="color:rgb(15, 17, 21);background-color:rgb(235, 238, 242);">';
    const html = renderNoteMarkdown(
      '当你输入 `' +
        font +
        'www.baidu.com</font>` 时\n\n```html\n' +
        font +
        '示例</font>\n```',
      '',
      ''
    );
    expect(html).toMatch(/当你输入 <code[^>]*>www\.baidu\.com<\/code> 时/);
    expect(html).toContain('示例&lt;/font&gt;');
  });

  it('keeps only the supported inline text colors alongside Markdown formatting', () => {
    const html = renderNoteMarkdown(
      '- **<font style="color:rgb(15, 17, 21);">正文</font>**' +
        '<font style="position:fixed;color:#DF2A3F;" onclick="go()">红色</font>' +
        "<span style='color:blue'>**蓝色**</span>",
      '',
      ''
    );
    expect(html).toContain(
      '<strong><font data-md-color="rgb(15, 17, 21)">正文</font></strong>'
    );
    expect(html).toContain('<font data-md-color="#DF2A3F">红色</font>');
    expect(html).toContain(
      '<span data-md-color="blue"><strong>蓝色</strong></span>'
    );
    expect(html).not.toMatch(/position|onclick/);
  });

  it('does not turn code, escaped tags or arbitrary CSS into text colors', () => {
    const html = renderNoteMarkdown(
      [
        '`<font color="red">代码</font>`',
        '\\<font color="red">转义\\</font>',
        '<span style="background-color:red">背景</span>',
        '<font style="color:var(--custom)">变量</font>',
        '<span style="color:url(bad)">无效</span>'
      ].join('\n\n'),
      '',
      ''
    );
    expect(html).not.toContain('data-md-color');
    expect(html).toContain('&lt;font');
  });

  it('keeps colored paragraphs separate from adjacent bold list labels', () => {
    const html = renderNoteMarkdown(
      '- **<font color="red">标题</font>**<font color="blue">内容</font>\n\n' +
        '**<font color="red">后文</font>**\n\n<span style="color:blue">**标签**</span>',
      '',
      ''
    );
    expect(html).toContain('</li>\n</ul>\n<p><strong>');
    expect(html).toContain('</strong></p>\n<p><span');
  });

  it('renders navigable wiki links without changing the legacy importer', () => {
    const source = '[[Java]] and `[[literal]]`\n\n```\n[[code]]\n```';
    const html = renderNoteMarkdown(source, '', '');
    expect(html).toContain('data-note-name="Java"');
    expect(html).not.toContain('data-note-name="literal"');
    expect(html).not.toContain('data-note-name="code"');
    expect(markdownToHtml('[[Java]]')).not.toContain('data-note-name');
    expect(markdownToHtml('[[Java]]')).toContain('[[Java]]');
  });

  it('escapes wiki link titles and leaves escaped markers as text', () => {
    const html = renderNoteMarkdown('[[A" & <B>]] \\[[plain]]', '', '');
    expect(html).toContain('data-note-name="A&quot; &amp; &lt;B&gt;"');
    expect(html).not.toContain('data-note-name="plain"');
    expect(html).not.toContain('<B>');
  });

  it('renders only non-empty wiki links inside bold text', () => {
    const source = '**加粗 [[集合]]、[[]]、[[　 ]]**';
    const html = renderNoteMarkdown(source, '', '');
    expect(html).toContain('<strong>加粗 <a');
    expect(html).toContain(
      'data-note-name="集合">集合</a>、[[]]、[[　 ]]</strong>'
    );
  });

  it('renders one disabled checkbox per loose task item', () => {
    const html = renderNoteMarkdown('- [ ] one\n\n- [x] two', '', '');
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html.match(/type="checkbox" disabled/g)).toHaveLength(2);
    expect(html).toContain('checked');
  });
});
