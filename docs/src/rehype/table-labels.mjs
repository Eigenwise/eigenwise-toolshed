// On a phone a table with three or four columns cannot fit, so each row is shown as a small block
// (see theme.css). For that block to still say which value is which, every cell carries the name of
// its column as data-label, copied from the header row. Tables without a header row are left alone.
const elements = (node, name) => (node.children ?? []).filter((child) => child.type === 'element' && child.tagName === name);

const textOf = (node) => (node.type === 'text' ? node.value : (node.children ?? []).map(textOf).join(''));

const rowsOf = (table) => [...elements(table, 'thead'), ...elements(table, 'tbody')].flatMap((section) => elements(section, 'tr'));

const labelTable = (table) => {
  const [head] = elements(table, 'thead');
  const headerRow = head ? elements(head, 'tr')[0] : undefined;
  if (!headerRow) return;
  const labels = elements(headerRow, 'th').map((cell) => textOf(cell).trim());
  table.properties = { ...table.properties, dataStacks: labels.length > 2 ? 'yes' : 'no' };
  for (const row of rowsOf(table)) {
    elements(row, 'td').forEach((cell, index) => {
      cell.properties = { ...cell.properties, dataLabel: labels[index] ?? '' };
    });
  }
};

const visit = (node) => {
  if (node.type === 'element' && node.tagName === 'table') labelTable(node);
  for (const child of node.children ?? []) visit(child);
};

export default function rehypeTableLabels() {
  return (tree) => visit(tree);
}
