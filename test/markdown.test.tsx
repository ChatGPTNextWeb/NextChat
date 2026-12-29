/** @jest-environment node */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { remarkPlugins } from "../app/utils/markdown";

function renderMarkdown(source: string) {
  return renderToStaticMarkup(
    <ReactMarkdown remarkPlugins={remarkPlugins}>{source}</ReactMarkdown>,
  );
}

describe("Markdown table line breaks", () => {
  test("renders breaks in headers, body cells and nested emphasis", () => {
    const html = renderMarkdown(
      "| 项目<br>名称 | 说明 |\n| --- | --- |\n| 甲<br/>乙 | **一<BR />二** |",
    );

    expect(html).toMatch(/<th>项目<br\/>\s*名称<\/th>/);
    expect(html).toMatch(/<td>甲<br\/>\s*乙<\/td>/);
    expect(html).toMatch(/<strong>一<br\/>\s*二<\/strong>/);
  });

  test("keeps break-only link labels visible in table cells", () => {
    const html = renderMarkdown(
      "| Links |\n| --- |\n| [<br>](/br) [A<br>B](/ab) |\n| [**<br/>**][ref] |\n\n[ref]: /ref",
    );

    expect(html).toContain('<a href="/br">&lt;br&gt;</a>');
    expect(html).toMatch(/<a href="\/ab">A<br\/>\s*B<\/a>/);
    expect(html).toContain('<a href="/ref"><strong>&lt;br/&gt;</strong></a>');
  });

  test("keeps code, escaped tags and other HTML literal", () => {
    const html = renderMarkdown(
      "| 示例 |\n| --- |\n| `<br>` \\<br> <br class=x> <i>文字</i> |",
    );

    expect(html).not.toContain("<br");
    expect(html).toContain("<code>&lt;br&gt;</code>");
    expect(html).toContain(
      "&lt;br&gt; &lt;br class=x&gt; &lt;i&gt;文字&lt;/i&gt;",
    );
  });

  test("keeps consecutive breaks inside a quoted table local to that cell", () => {
    const html = renderMarkdown(
      "> | 标题 |\n> | --- |\n> | 中文：A<br><br/>乙。 |\n\n正文<br>原样",
    );

    expect(html).toMatch(/中文：A<br\/>\s*<br\/>\s*乙。/);
    expect(html).toContain("正文&lt;br&gt;原样");
  });

  test("preserves the existing paragraph behavior outside tables", () => {
    const html = renderMarkdown("甲<br>乙\n丙");
    expect(html).toMatch(/甲&lt;br&gt;乙<br\/>\s*丙/);
  });
});
