function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character] ?? character));
}

function inline(value: string): string {
  return escapeHtml(value)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\[(.+?)\]\((https?:\/\/[^ )]+)\)/g, '<a href="$2" rel="noopener noreferrer">$1</a>');
}

function tableCells(value: string): string[] {
  return value.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

export function renderMarkdown(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const output: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (line.startsWith('```')) {
      const language = line.slice(3).trim();
      const block: string[] = [];
      index++;
      while (index < lines.length && !lines[index].startsWith('```')) block.push(lines[index++]);
      if (index < lines.length) index++;
      const content = escapeHtml(block.join('\n'));
      output.push(language === 'mermaid'
        ? `<div class="mermaid">${content}</div>`
        : `<pre><code>${content}</code></pre>`);
      continue;
    }
    if (!line.trim()) {
      index++;
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      output.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      index++;
      continue;
    }
    if (/^\s*---+\s*$/.test(line)) {
      output.push('<hr>');
      index++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quote.push(lines[index++].replace(/^>\s?/, ''));
      }
      output.push(`<blockquote>${inline(quote.join('\n'))}</blockquote>`);
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^[-*]\s+/.test(lines[index])) {
        items.push(`<li>${inline(lines[index++].replace(/^[-*]\s+/, ''))}</li>`);
      }
      output.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\d+\.\s+/.test(lines[index])) {
        items.push(`<li>${inline(lines[index++].replace(/^\d+\.\s+/, ''))}</li>`);
      }
      output.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    if (line.includes('|') && index + 1 < lines.length &&
        /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(lines[index + 1])) {
      const headers = tableCells(line).map((cell) => `<th>${inline(cell)}</th>`).join('');
      index += 2;
      const rows: string[] = [];
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) {
        rows.push(`<tr>${tableCells(lines[index++]).map((cell) => `<td>${inline(cell)}</td>`).join('')}</tr>`);
      }
      output.push(`<table><thead><tr>${headers}</tr></thead><tbody>${rows.join('')}</tbody></table>`);
      continue;
    }
    const paragraph = [line];
    index++;
    while (index < lines.length && lines[index].trim() &&
           !/^(#{1,6})\s|^```|^[-*]\s|^\d+\.\s|^>\s?/.test(lines[index])) {
      paragraph.push(lines[index++]);
    }
    output.push(`<p>${inline(paragraph.join('\n'))}</p>`);
  }

  return output.join('');
}