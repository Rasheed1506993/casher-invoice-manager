const PDFDocument = require('pdfkit');
const path = require('path');

const RESOURCES_DIR = path.join(__dirname, '..', 'resources');
const CAIRO_DIR = path.join(RESOURCES_DIR, 'Cairo');
const CAIRO_BOLD = path.join(CAIRO_DIR, 'Cairo-Bold.ttf');
const CAIRO_REGULAR = path.join(CAIRO_DIR, 'Cairo-Regular.ttf');
const CAIRO_SEMIBOLD = path.join(CAIRO_DIR, 'Cairo-SemiBold.ttf');

const branchNames = { 1: 'صالة 1', 2: 'الصالة الشمالية' };

function textWidth(doc, text, fontName, fontSize) {
  doc.font(fontName).fontSize(fontSize);
  return doc.widthOfString(text);
}

function drawCentered(doc, text, y, pageWidth, fontName, fontSize) {
  doc.font(fontName).fontSize(fontSize).fillColor('black');
  const w = doc.widthOfString(text);
  doc.text(text, (pageWidth - w) / 2, y, { lineBreak: false });
}

function drawAt(doc, text, x, y, fontName, fontSize) {
  doc.font(fontName).fontSize(fontSize).fillColor('black');
  doc.text(text, x, y, { lineBreak: false });
}

function formatDate(createdAt) {
  const parts = createdAt.split('T');
  const datePart = parts[0];
  const timePart = parts[1].substring(0, 5);
  const hour = parseInt(timePart.split(':')[0]);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour === 0 ? 12 : (hour > 12 ? hour - 12 : hour);
  const mins = timePart.split(':')[1];
  return `${ampm} ${String(h12).padStart(2, '0')}:${mins} ${datePart}`;
}

function generateInvoicePDF(orderData, stream) {
  return new Promise((resolve, reject) => {
    const pageWidth = 280;
    const doc = new PDFDocument({
      size: [pageWidth, 530],
      margins: { top: 8, bottom: 8, left: 8, right: 8 },
      autoFirstPage: true,
    });

    doc.registerFont('Cairo-Bold', CAIRO_BOLD);
    doc.registerFont('Cairo-Regular', CAIRO_REGULAR);
    doc.registerFont('Cairo-SemiBold', CAIRO_SEMIBOLD);

    doc.pipe(stream);

    const cX = pageWidth / 2;
    let y = 8;

    // LOGO
    const logoPath = path.join(RESOURCES_DIR, 'logo.png');
    const logoSize = 48;
    doc.image(logoPath, cX - logoSize / 2, y, { width: logoSize, height: logoSize });
    y += logoSize + 8;

    // فاتورة ضريبية مبسطة
    drawCentered(doc, 'فاتورة ضريبية مبسطة', y, pageWidth, 'Cairo-Bold', 14);
    y += 20;

    // Branch name
    const branchName = branchNames[orderData.salePointId] || 'صالة 1';
    drawCentered(doc, branchName, y, pageWidth, 'Cairo-Bold', 12);
    y += 17;

    // جدة
    drawCentered(doc, 'جدة', y, pageWidth, 'Cairo-Bold', 11);
    y += 14;

    // 0
    drawCentered(doc, '0', y, pageWidth, 'Cairo-Regular', 11);
    y += 15;

    // رقم الفاتورة
    const invAr = 'رقم الفاتورة';
    const invEn = `(${orderData.invoiceNumber})`;
    const arW = textWidth(doc, invAr, 'Cairo-Bold', 10);
    const enW = textWidth(doc, invEn, 'Cairo-Bold', 10);
    const gap = 4;
    const totalW = arW + gap + enW;
    const startX = (pageWidth - totalW) / 2;
    drawAt(doc, invEn, startX, y, 'Cairo-Bold', 10);
    drawAt(doc, invAr, startX + enW + gap, y, 'Cairo-Bold', 10);
    y += 16;

    // CR Num
    drawAt(doc, 'س ت', pageWidth - 8 - textWidth(doc, 'س ت', 'Cairo-Regular', 8), y, 'Cairo-Regular', 8);
    drawCentered(doc, '7037283210', y, pageWidth, 'Cairo-Bold', 9);
    drawAt(doc, 'CR Num', 8, y, 'Cairo-Bold', 8);
    y += 13;

    // Vat Num
    drawAt(doc, 'ر ض', pageWidth - 8 - textWidth(doc, 'ر ض', 'Cairo-Regular', 8), y, 'Cairo-Regular', 8);
    drawCentered(doc, '312708680800003', y, pageWidth, 'Cairo-Bold', 9);
    drawAt(doc, 'Vat Num', 8, y, 'Cairo-Bold', 8);
    y += 13;

    // Date
    const dateStr = formatDate(orderData.createdAt);
    drawAt(doc, ': التاريخ', pageWidth - 8 - textWidth(doc, ': التاريخ', 'Cairo-Regular', 8), y, 'Cairo-Regular', 8);
    drawCentered(doc, dateStr, y, pageWidth, 'Cairo-Bold', 8);
    drawAt(doc, 'Date :', 8, y, 'Cairo-Bold', 8);
    y += 14;

    // Payment method
    const payLabel = orderData.paymentMethod === 'Cash' ? 'نقدي' : 'شبكة';
    const payAr = 'طريقة الدفع : ' + payLabel;
    const payNum = `(${orderData.totalAmount})`;
    const payArW = textWidth(doc, payAr, 'Cairo-Regular', 9);
    const payNumW = textWidth(doc, payNum, 'Cairo-Regular', 9);
    const payTotalW = payArW + 3 + payNumW;
    const payStartX = (pageWidth - payTotalW) / 2;
    drawAt(doc, payNum, payStartX, y, 'Cairo-Regular', 9);
    drawAt(doc, payAr, payStartX + payNumW + 3, y, 'Cairo-Regular', 9);
    y += 14;

    // Cashier
    const cashierAr = 'المحرر : ';
    const cashierEn = 'admin';
    const cashierArW2 = textWidth(doc, cashierAr, 'Cairo-Regular', 9);
    const cashierEnW = textWidth(doc, cashierEn, 'Cairo-Regular', 9);
    const cTotalW = cashierArW2 + cashierEnW;
    const cStartX = (pageWidth - cTotalW) / 2;
    drawAt(doc, cashierEn, cStartX, y, 'Cairo-Regular', 9);
    drawAt(doc, cashierAr, cStartX + cashierEnW, y, 'Cairo-Regular', 9);
    y += 12;

    // Separator
    doc.moveTo(8, y).lineTo(pageWidth - 8, y).strokeColor('black').lineWidth(0.5).stroke();
    y += 6;

    // Table header
    drawAt(doc, 'الإجمالي', 10, y, 'Cairo-Bold', 8);
    drawCentered(doc, 'اسم المنتج', y, pageWidth, 'Cairo-Bold', 8);
    drawAt(doc, 'العدد', pageWidth - 8 - textWidth(doc, 'العدد', 'Cairo-Bold', 8), y, 'Cairo-Bold', 8);
    y += 12;

    drawAt(doc, 'Total', 10, y, 'Cairo-Regular', 7);
    drawCentered(doc, 'Product Name', y, pageWidth, 'Cairo-Regular', 7);
    drawAt(doc, 'Qty', pageWidth - 8 - textWidth(doc, 'Qty', 'Cairo-Regular', 7), y, 'Cairo-Regular', 7);
    y += 11;

    // Product row
    drawAt(doc, String(orderData.totalAmount), 10, y, 'Cairo-Regular', 8);
    drawCentered(doc, 'Small Trolley (30 Miniutes)', y, pageWidth, 'Cairo-Regular', 8);
    drawAt(doc, String(orderData.quantity), pageWidth - 8 - textWidth(doc, String(orderData.quantity), 'Cairo-Regular', 8), y, 'Cairo-Regular', 8);
    y += 12;

    // Separator
    doc.moveTo(8, y).lineTo(pageWidth - 8, y).strokeColor('black').lineWidth(0.5).stroke();
    y += 10;

    // Totals
    const subtotal = (orderData.totalAmount / 1.15).toFixed(2);
    const vat = (orderData.totalAmount - parseFloat(subtotal)).toFixed(2);

    drawAt(doc, 'الإجمالي بدون الضريبة', pageWidth - 10 - textWidth(doc, 'الإجمالي بدون الضريبة', 'Cairo-Bold', 8), y, 'Cairo-Bold', 8);
    drawAt(doc, `ر.س ${subtotal}`, 10, y, 'Cairo-Bold', 8);
    y += 14;

    const vatAr = 'القيمه المضافة';
    const vatEn = '(VAT 15%)';
    const vatArW = textWidth(doc, vatAr, 'Cairo-Bold', 8);
    const vatEnW = textWidth(doc, vatEn, 'Cairo-Bold', 8);
    drawAt(doc, vatAr, pageWidth - 10 - vatArW, y, 'Cairo-Bold', 8);
    drawAt(doc, vatEn, pageWidth - 10 - vatArW - 3 - vatEnW, y, 'Cairo-Bold', 8);
    drawAt(doc, `ر.س ${vat}`, 10, y, 'Cairo-Bold', 8);
    y += 14;

    const totalAr = 'المبلغ الاجمالي';
    const totalEn = '(Total)';
    const totalArW2 = textWidth(doc, totalAr, 'Cairo-Bold', 8);
    const totalEnW2 = textWidth(doc, totalEn, 'Cairo-Bold', 8);
    drawAt(doc, totalAr, pageWidth - 10 - totalArW2, y, 'Cairo-Bold', 8);
    drawAt(doc, totalEn, pageWidth - 10 - totalArW2 - 3 - totalEnW2, y, 'Cairo-Bold', 8);
    drawAt(doc, `ر.س ${orderData.totalAmount}`, 10, y, 'Cairo-Bold', 8);
    y += 18;

    // QR Code
    const qrPath = path.join(RESOURCES_DIR, 'qr_code.png');
    const qrSize = 120;
    doc.image(qrPath, cX - qrSize / 2, y, { width: qrSize, height: qrSize });

    doc.end();

    stream.on('finish', resolve);
    stream.on('error', reject);
  });
}

module.exports = { generateInvoicePDF, formatDate };
