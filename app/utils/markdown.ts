import RemarkBreaks, { type Root } from "remark-breaks";
import RemarkGfm from "remark-gfm";
import RemarkMath from "remark-math";

function remarkTableBreaks() {
  const breakTag = /^<br[ \t]*\/?>$/i;

  // Replacing the entire label with breaks would leave no visible link text.
  function onlyBreaks(node: Root["children"][number]): boolean {
    if (node.type === "text") return !node.value.trim();
    if (node.type === "html") return breakTag.test(node.value);
    return "children" in node && node.children.every(onlyBreaks);
  }

  function walk(parent: Pick<Root, "children">, inCell: boolean) {
    parent.children.forEach((node, index) => {
      if (inCell && node.type === "html" && breakTag.test(node.value)) {
        parent.children[index] = { type: "break", position: node.position };
      } else if ("children" in node) {
        if (
          inCell &&
          (node.type === "link" || node.type === "linkReference") &&
          onlyBreaks(node)
        ) {
          return;
        }
        walk(node, inCell || node.type === "tableCell");
      }
    });
  }

  return (tree: Root) => walk(tree, false);
}

export const remarkPlugins = [
  RemarkMath,
  RemarkGfm,
  RemarkBreaks,
  remarkTableBreaks,
];
