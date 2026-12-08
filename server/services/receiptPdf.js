/**
 * Dependency-free PDF receipt renderer.
 *
 * Produces a valid PDF 1.4 file sized for an 80 mm thermal roll, using the
 * standard Helvetica fonts (no embedded font files). Text is ASCII-folded so
 * the byte offsets in the cross-reference table stay exact.
 */

const PAGE_WIDTH = 226.77; // 80 mm in points
const MARGIN = 12;
const LINE_GAP = 1.25;

function escapeText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function estimateWidth(text, size) {
  return String(text).length * size * 0.5;
}

function wrapText(text, size, maxWidth) {
  const clean = String(text ?? '');
  const maxChars = Math.max(8, Math.floor(maxWidth / (size * 0.5)));
  if (clean.length <= maxChars) return [clean];

  const words = clean.split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
    } else {
      if (current) lines.push(current);
      if (word.length > maxChars) {
        let rest = word;
        while (rest.length > maxChars) {
          lines.push(rest.slice(0, maxChars));
          rest = rest.slice(maxChars);
        }
        current = rest;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function money(amount, currency = 'KES') {
  const value = Number(amount) || 0;
  return `${currency} ${value.toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDate(value) {
  const date = new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Africa/Nairobi',
  });
}

/** Builds the printable line list from the receipt JSON. */
function buildLines(receipt) {
  const lines = [];
  const add = (text, options = {}) =>
    lines.push({ text, size: 9, bold: false, align: 'left', gap: 1, ...options });
  const separator = () => add('-'.repeat(44), { size: 8, gap: 0.6 });

  const business = receipt.business || {};
  const sale = receipt.sale || {};
  const totals = receipt.totals || {};
  const currency = business.currency || 'KES';

  add(business.name || 'MyBiz', { size: 13, bold: true, align: 'center', gap: 1.4 });
  if (business.address) add(business.address, { size: 8, align: 'center' });
  if (business.phone) add(`Tel ${business.phone}`, { size: 8, align: 'center' });
  if (business.kraPin) add(`PIN ${business.kraPin}`, { size: 8, align: 'center' });

  if (business.receiptHeader) {
    lines.push({ text: business.receiptHeader, size: 8, align: 'center', gap: 1.2 });
  }

  add('', { size: 5, gap: 0.4 });
  add('SALES RECEIPT', { size: 10, bold: true, align: 'center' });
  add(`Receipt ${sale.receiptNumber || ''}`, { size: 8, align: 'center' });
  add(`Sale ${sale.saleNumber || ''}`, { size: 8, align: 'center' });
  separator();

  add(`Date: ${formatDate(sale.createdAt)}`, { size: 8 });
  add(`Cashier: ${sale.cashierName || ''}`, { size: 8 });
  if (receipt.location?.name) add(`Branch: ${receipt.location.name}`, { size: 8 });
  add(`Customer: ${sale.customerName || 'Walk-in customer'}`, { size: 8 });
  separator();

  (receipt.items || []).forEach((item) => {
    const nameLines = wrapText(item.name, 8.5, PAGE_WIDTH - MARGIN * 2);
    nameLines.forEach((line, index) => {
      add(line, { size: 8.5, bold: index === 0 ? false : false });
    });
    if (item.variationName) add(`  ${item.variationName}`, { size: 7.5 });

    const quantity = Number(item.quantity) || 0;
    const unit = money(item.unitPrice, currency);
    add(`  ${quantity} x ${unit}`, { size: 8 });
    add(money(item.lineTotal, currency), { size: 8.5, align: 'right' });
    if (Number(item.discountAmount) > 0) {
      add(`  Discount -${money(item.discountAmount, currency)}`, { size: 7.5 });
    }
  });

  separator();
  add('Subtotal', { size: 8.5 });
  add(money(totals.subtotal, currency), { size: 8.5, align: 'right' });
  if (Number(totals.discountAmount) > 0) {
    add('Discount', { size: 8.5 });
    add(`-${money(totals.discountAmount, currency)}`, { size: 8.5, align: 'right' });
  }
  if (Number(totals.taxAmount) > 0) {
    add(`${business.taxLabel || 'VAT'} (${Number(totals.taxRate) || 0}%)`, { size: 8.5 });
    add(money(totals.taxAmount, currency), { size: 8.5, align: 'right' });
  }

  add('TOTAL', { size: 11, bold: true });
  add(money(totals.totalAmount, currency), { size: 11, bold: true, align: 'right' });
  add('Paid', { size: 8.5 });
  add(money(totals.paidAmount, currency), { size: 8.5, align: 'right' });
  if (Number(totals.changeAmount) > 0) {
    add('Change', { size: 8.5 });
    add(money(totals.changeAmount, currency), { size: 8.5, align: 'right' });
  }

  separator();
  (receipt.payments || []).forEach((payment) => {
    add(`${String(payment.method || '').toUpperCase()} (${payment.status})`, { size: 8 });
    add(money(payment.amount, currency), { size: 8, align: 'right' });
    if (payment.reference) add(`  Ref ${payment.reference}`, { size: 7.5 });
  });

  if (Array.isArray(receipt.refunds) && receipt.refunds.length > 0) {
    separator();
    add('REFUNDS', { size: 8.5, bold: true });
    receipt.refunds.forEach((refund) => {
      add(`${formatDate(refund.createdAt)} ${refund.method || 'cash'}`, { size: 7.5 });
      add(`-${money(refund.amount, currency)}`, { size: 8, align: 'right' });
    });
  }

  separator();
  if (business.receiptFooter) {
    wrapText(business.receiptFooter, 8, PAGE_WIDTH - MARGIN * 2).forEach((line) =>
      add(line, { size: 8, align: 'center' })
    );
  }
  add('Powered by MyBiz', { size: 7, align: 'center' });

  return lines;
}

function renderPdf(lines) {
  const lineHeight = (line) => line.size * LINE_GAP + 2;
  const totalTextHeight = lines.reduce((sum, line) => sum + lineHeight(line), 0);
  const pageHeight = Math.min(14000, Math.max(300, totalTextHeight + 50));

  const commands = [];
  let cursorY = pageHeight - 24;

  lines.forEach((line) => {
    cursorY -= lineHeight(line) - 2;
    if (line.text !== '') {
      const font = line.bold ? 'F2' : 'F1';
      const width = estimateWidth(line.text, line.size);
      let x = MARGIN;
      if (line.align === 'right') x = PAGE_WIDTH - MARGIN - width;
      if (line.align === 'center') x = Math.max(MARGIN, (PAGE_WIDTH - width) / 2);
      commands.push(
        `BT /${font} ${line.size} Tf 1 0 0 1 ${x.toFixed(2)} ${cursorY.toFixed(2)} Tm (${escapeText(line.text)}) Tj ET`
      );
    }
    cursorY -= 2;
  });

  const content = commands.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${pageHeight.toFixed(2)}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets[index + 1] = Buffer.byteLength(pdf, 'latin1');
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  const count = objects.length + 1;
  pdf += `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let i = 1; i < count; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
}

function buildReceiptPdf(receipt) {
  return renderPdf(buildLines(receipt));
}

module.exports = { buildReceiptPdf, buildLines, formatDate, money };
