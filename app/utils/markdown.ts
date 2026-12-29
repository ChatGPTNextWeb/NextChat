import RemarkBreaks, { type Root } from "remark-breaks";
import RemarkGfm from "remark-gfm";
import RemarkMath from "remark-math";

function remarkTableBreaks() {
  function walk(parent: Pick<Root, "children">, inCell: boolean) {
    parent.children.forEach((node, index) => {
      if (
        inCell &&
        node.type === "html" &&
        /^<br[ \t]*\/?>$/i.test(node.value)
      ) {
        parent.children[index] = { type: "break", position: node.position };
      } else if ("children" in node) {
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
