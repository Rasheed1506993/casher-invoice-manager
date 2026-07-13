const express = require('express');
const path = require('path');
const fs = require('fs');
const initSqlJs = require('sql.js');
const { generateInvoicePDF } = require('./lib/invoice-generator');

const app = express();
const PORT = 3000;

const DATABASES_DIR = path.join(__dirname, 'databases');
const RESOURCES_DIR = path.join(__dirname, 'resources');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let SQL;

// Initialize sql.js
async function initDB() {
  SQL = await initSqlJs();
}

// Helper: open a database file
function openDB(filename) {
  const dbPath = path.join(DATABASES_DIR, filename);
  if (!fs.existsSync(dbPath)) throw new Error('Database not found');
  const buffer = fs.readFileSync(dbPath);
  return new SQL.Database(buffer);
}

// ============ API ROUTES ============

// GET /api/databases - List all .db files
app.get('/api/databases', (req, res) => {
  try {
    if (!fs.existsSync(DATABASES_DIR)) {
      fs.mkdirSync(DATABASES_DIR, { recursive: true });
    }
    const files = fs.readdirSync(DATABASES_DIR)
      .filter(f => f.endsWith('.db'))
      .map(f => {
        const stat = fs.statSync(path.join(DATABASES_DIR, f));
        return {
          filename: f,
          name: f.replace('.db', '').replace(/_/g, ' '),
          size: stat.size,
          sizeFormatted: (stat.size / (1024 * 1024)).toFixed(1) + ' MB',
          modified: stat.mtime,
        };
      });
    res.json(files);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/databases/:filename/stats - Database statistics
app.get('/api/databases/:filename/stats', (req, res) => {
  let db;
  try {
    db = openDB(req.params.filename);

    // Total orders and sales
    const totals = db.exec("SELECT COUNT(*) as cnt, SUM(json_extract(payment_methods, '$[0].amount')) as total FROM orders")[0];
    const totalOrders = totals.values[0][0];
    const totalSales = totals.values[0][1] || 0;

    // Monthly breakdown
    const monthsResult = db.exec(`
      SELECT SUBSTR(createdAt, 1, 7) AS month,
             COUNT(*) AS orderCount,
             SUM(json_extract(payment_methods, '$[0].amount')) AS totalSales
      FROM orders GROUP BY month ORDER BY month
    `);
    const months = monthsResult.length ? monthsResult[0].values.map(r => ({
      month: r[0],
      orderCount: r[1],
      totalSales: r[2] || 0,
    })) : [];

    // Branch breakdown
    const branchResult = db.exec(`
      SELECT o.salepoint_id, sp.title, COUNT(*) AS orderCount,
             SUM(json_extract(o.payment_methods, '$[0].amount')) AS totalSales
      FROM orders o
      LEFT JOIN sale_points sp ON o.salepoint_id = sp.id
      GROUP BY o.salepoint_id
    `);
    const branches = branchResult.length ? branchResult[0].values.map(r => ({
      id: r[0],
      name: r[1] || 'غير محدد',
      orderCount: r[2],
      totalSales: r[3] || 0,
    })) : [];

    // Sale points list
    const spResult = db.exec("SELECT id, title FROM sale_points");
    const salePoints = spResult.length ? spResult[0].values.map(r => ({ id: r[0], name: r[1] })) : [];

    db.close();
    res.json({ totalOrders, totalSales, months, branches, salePoints });
  } catch (err) {
    if (db) db.close();
    res.status(500).json({ error: err.message });
  }
});

// GET /api/databases/:filename/sessions - List sessions
app.get('/api/databases/:filename/sessions', (req, res) => {
  let db;
  try {
    db = openDB(req.params.filename);
    const { month, branch } = req.query;

    let where = [];
    if (month) where.push(`SUBSTR(s.start_date, 1, 7) = '${month}'`);
    if (branch) where.push(`s.sale_point_id = ${parseInt(branch)}`);

    const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const result = db.exec(`
      SELECT s.id, s.start_date, s.end_date, s.sale_point_id,
             sp.title as branch_name,
             COUNT(o.id) AS order_count,
             COALESCE(SUM(json_extract(o.payment_methods, '$[0].amount')), 0) AS total_sales
      FROM sessions s
      LEFT JOIN sale_points sp ON s.sale_point_id = sp.id
      LEFT JOIN orders o ON o.session_id = s.id
      ${whereClause}
      GROUP BY s.id
      ORDER BY s.start_date DESC
    `);

    const sessions = result.length ? result[0].values.map(r => ({
      id: r[0],
      startDate: r[1],
      endDate: r[2],
      salePointId: r[3],
      branchName: r[4] || 'غير محدد',
      orderCount: r[5],
      totalSales: r[6],
    })) : [];

    db.close();
    res.json(sessions);
  } catch (err) {
    if (db) db.close();
    res.status(500).json({ error: err.message });
  }
});

// GET /api/databases/:filename/orders - List orders with filters
app.get('/api/databases/:filename/orders', (req, res) => {
  let db;
  try {
    db = openDB(req.params.filename);
    const { session_id, month, branch, page = 1, limit = 50 } = req.query;

    let where = [];
    if (session_id) where.push(`o.session_id = ${parseInt(session_id)}`);
    if (month) where.push(`SUBSTR(o.createdAt, 1, 7) = '${month}'`);
    if (branch) where.push(`o.salepoint_id = ${parseInt(branch)}`);

    const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const offset = (parseInt(page) - 1) * parseInt(limit);

    // Count total
    const countResult = db.exec(`SELECT COUNT(*) FROM orders o ${whereClause}`);
    const totalCount = countResult.length ? countResult[0].values[0][0] : 0;

    const result = db.exec(`
      SELECT o.id, o.session_id, o.salepoint_id, o.number, o.createdAt,
             json_extract(o.products, '$[0].quantity') as qty,
             json_extract(o.payment_methods, '$[0].title_en') as pay_type,
             json_extract(o.payment_methods, '$[0].amount') as amount
      FROM orders o
      ${whereClause}
      ORDER BY o.createdAt DESC
      LIMIT ${parseInt(limit)} OFFSET ${offset}
    `);

    const orders = result.length ? result[0].values.map(r => ({
      id: r[0],
      sessionId: r[1],
      salePointId: r[2],
      number: r[3],
      createdAt: r[4],
      quantity: r[5],
      paymentMethod: r[6],
      totalAmount: r[7],
    })) : [];

    db.close();
    res.json({
      orders,
      total: totalCount,
      page: parseInt(page),
      limit: parseInt(limit),
      totalPages: Math.ceil(totalCount / parseInt(limit)),
    });
  } catch (err) {
    if (db) db.close();
    res.status(500).json({ error: err.message });
  }
});

// GET /api/databases/:filename/invoice/:orderId - Generate single invoice PDF
app.get('/api/databases/:filename/invoice/:orderId', (req, res) => {
  let db;
  try {
    db = openDB(req.params.filename);
    const orderId = parseInt(req.params.orderId);

    const result = db.exec(`
      SELECT id, salepoint_id, number, createdAt,
             json_extract(products, '$[0].quantity') as qty,
             json_extract(payment_methods, '$[0].title_en') as pay_type,
             json_extract(payment_methods, '$[0].amount') as amount
      FROM orders WHERE id = ${orderId}
    `);

    if (!result.length || !result[0].values.length) {
      db.close();
      return res.status(404).json({ error: 'Order not found' });
    }

    const r = result[0].values[0];
    const month = r[3].substring(5, 7);
    const orderData = {
      invoiceNumber: `INV-${parseInt(month)}-${r[0]}`,
      salePointId: r[1],
      quantity: r[4],
      paymentMethod: r[5],
      totalAmount: r[6],
      createdAt: r[3],
    };

    db.close();

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice_${orderData.invoiceNumber}.pdf"`);
    generateInvoicePDF(orderData, res);
  } catch (err) {
    if (db) db.close();
    res.status(500).json({ error: err.message });
  }
});

// POST /api/databases/:filename/invoices/bulk - Generate bulk invoices
app.post('/api/databases/:filename/invoices/bulk', (req, res) => {
  let db;
  try {
    db = openDB(req.params.filename);
    const { month, branch, count = 10 } = req.body;

    let where = [];
    if (month) where.push(`SUBSTR(createdAt, 1, 7) = '${month}'`);
    if (branch) where.push(`salepoint_id = ${parseInt(branch)}`);
    const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const result = db.exec(`
      SELECT id, salepoint_id, number, createdAt,
             json_extract(products, '$[0].quantity') as qty,
             json_extract(payment_methods, '$[0].title_en') as pay_type,
             json_extract(payment_methods, '$[0].amount') as amount
      FROM orders ${whereClause}
      ORDER BY RANDOM()
      LIMIT ${parseInt(count)}
    `);

    const orders = result.length ? result[0].values : [];
    db.close();

    if (orders.length === 0) {
      return res.status(404).json({ error: 'No orders found' });
    }

    // Generate a merged PDF with all invoices
    const PDFDocument = require('pdfkit');
    const pageWidth = 280;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoices_bulk_${month || 'all'}_${count}.pdf"`);

    // We'll generate them sequentially into temp files then merge
    // For simplicity, generate each as a separate page in one PDF
    const doc = new PDFDocument({
      size: [pageWidth, 530],
      margins: { top: 8, bottom: 8, left: 8, right: 8 },
      autoFirstPage: false,
    });

    const CAIRO_BOLD = path.join(RESOURCES_DIR, 'Cairo', 'Cairo-Bold.ttf');
    const CAIRO_REGULAR = path.join(RESOURCES_DIR, 'Cairo', 'Cairo-Regular.ttf');
    const CAIRO_SEMIBOLD = path.join(RESOURCES_DIR, 'Cairo', 'Cairo-SemiBold.ttf');

    doc.registerFont('Cairo-Bold', CAIRO_BOLD);
    doc.registerFont('Cairo-Regular', CAIRO_REGULAR);
    doc.registerFont('Cairo-SemiBold', CAIRO_SEMIBOLD);

    doc.pipe(res);

    const branchNames = { 1: 'صالة 1', 2: 'الصالة الشمالية' };

    function tw(text, fontName, fontSize) {
      doc.font(fontName).fontSize(fontSize);
      return doc.widthOfString(text);
    }
    function dc(text, y, fontName, fontSize) {
      doc.font(fontName).fontSize(fontSize).fillColor('black');
      const w = doc.widthOfString(text);
      doc.text(text, (pageWidth - w) / 2, y, { lineBreak: false });
    }
    function da(text, x, y, fontName, fontSize) {
      doc.font(fontName).fontSize(fontSize).fillColor('black');
      doc.text(text, x, y, { lineBreak: false });
    }

    for (let i = 0; i < orders.length; i++) {
      const r = orders[i];
      const mo = r[3].substring(5, 7);
      const orderData = {
        invoiceNumber: `INV-${parseInt(mo)}-${r[0]}`,
        salePointId: r[1],
        quantity: r[4],
        paymentMethod: r[5],
        totalAmount: r[6],
        createdAt: r[3],
      };

      doc.addPage();
      let y = 8;
      const cX = pageWidth / 2;

      // Logo
      doc.image(path.join(RESOURCES_DIR, 'logo.png'), cX - 24, y, { width: 48, height: 48 });
      y += 56;

      dc('فاتورة ضريبية مبسطة', y, 'Cairo-Bold', 14); y += 20;
      dc(branchNames[orderData.salePointId] || 'صالة 1', y, 'Cairo-Bold', 12); y += 17;
      dc('جدة', y, 'Cairo-Bold', 11); y += 14;
      dc('0', y, 'Cairo-Regular', 11); y += 15;

      // Invoice number
      const invAr = 'رقم الفاتورة';
      const invEn = `(${orderData.invoiceNumber})`;
      const arW2 = tw(invAr, 'Cairo-Bold', 10);
      const enW2 = tw(invEn, 'Cairo-Bold', 10);
      const sX = (pageWidth - arW2 - 4 - enW2) / 2;
      da(invEn, sX, y, 'Cairo-Bold', 10);
      da(invAr, sX + enW2 + 4, y, 'Cairo-Bold', 10);
      y += 16;

      // CR, VAT, Date
      da('س ت', pageWidth - 8 - tw('س ت', 'Cairo-Regular', 8), y, 'Cairo-Regular', 8);
      dc('7037283210', y, 'Cairo-Bold', 9);
      da('CR Num', 8, y, 'Cairo-Bold', 8); y += 13;

      da('ر ض', pageWidth - 8 - tw('ر ض', 'Cairo-Regular', 8), y, 'Cairo-Regular', 8);
      dc('312708680800003', y, 'Cairo-Bold', 9);
      da('Vat Num', 8, y, 'Cairo-Bold', 8); y += 13;

      const parts = orderData.createdAt.split('T');
      const tp = parts[1].substring(0, 5);
      const hr = parseInt(tp.split(':')[0]);
      const dateStr = `${hr >= 12 ? 'PM' : 'AM'} ${String(hr === 0 ? 12 : hr > 12 ? hr - 12 : hr).padStart(2, '0')}:${tp.split(':')[1]} ${parts[0]}`;
      da(': التاريخ', pageWidth - 8 - tw(': التاريخ', 'Cairo-Regular', 8), y, 'Cairo-Regular', 8);
      dc(dateStr, y, 'Cairo-Bold', 8);
      da('Date :', 8, y, 'Cairo-Bold', 8); y += 14;

      // Payment
      const pLabel = orderData.paymentMethod === 'Cash' ? 'نقدي' : 'شبكة';
      const pAr = 'طريقة الدفع : ' + pLabel;
      const pNum = `(${orderData.totalAmount})`;
      const pArW = tw(pAr, 'Cairo-Regular', 9);
      const pNumW = tw(pNum, 'Cairo-Regular', 9);
      const pSX = (pageWidth - pArW - 3 - pNumW) / 2;
      da(pNum, pSX, y, 'Cairo-Regular', 9);
      da(pAr, pSX + pNumW + 3, y, 'Cairo-Regular', 9); y += 14;

      const cAr = 'المحرر : ';
      const cEn = 'admin';
      const cAW = tw(cAr, 'Cairo-Regular', 9);
      const cEW = tw(cEn, 'Cairo-Regular', 9);
      const cSX = (pageWidth - cAW - cEW) / 2;
      da(cEn, cSX, y, 'Cairo-Regular', 9);
      da(cAr, cSX + cEW, y, 'Cairo-Regular', 9); y += 12;

      doc.moveTo(8, y).lineTo(pageWidth - 8, y).strokeColor('black').lineWidth(0.5).stroke(); y += 6;

      // Table
      da('الإجمالي', 10, y, 'Cairo-Bold', 8);
      dc('اسم المنتج', y, 'Cairo-Bold', 8);
      da('العدد', pageWidth - 8 - tw('العدد', 'Cairo-Bold', 8), y, 'Cairo-Bold', 8); y += 12;
      da('Total', 10, y, 'Cairo-Regular', 7);
      dc('Product Name', y, 'Cairo-Regular', 7);
      da('Qty', pageWidth - 8 - tw('Qty', 'Cairo-Regular', 7), y, 'Cairo-Regular', 7); y += 11;
      da(String(orderData.totalAmount), 10, y, 'Cairo-Regular', 8);
      dc('Small Trolley (30 Miniutes)', y, 'Cairo-Regular', 8);
      da(String(orderData.quantity), pageWidth - 8 - tw(String(orderData.quantity), 'Cairo-Regular', 8), y, 'Cairo-Regular', 8); y += 12;

      doc.moveTo(8, y).lineTo(pageWidth - 8, y).strokeColor('black').lineWidth(0.5).stroke(); y += 10;

      // Totals
      const sub = (orderData.totalAmount / 1.15).toFixed(2);
      const vt = (orderData.totalAmount - parseFloat(sub)).toFixed(2);
      da('الإجمالي بدون الضريبة', pageWidth - 10 - tw('الإجمالي بدون الضريبة', 'Cairo-Bold', 8), y, 'Cairo-Bold', 8);
      da(`ر.س ${sub}`, 10, y, 'Cairo-Bold', 8); y += 14;

      const vAr = 'القيمه المضافة'; const vEn = '(VAT 15%)';
      da(vAr, pageWidth - 10 - tw(vAr, 'Cairo-Bold', 8), y, 'Cairo-Bold', 8);
      da(vEn, pageWidth - 10 - tw(vAr, 'Cairo-Bold', 8) - 3 - tw(vEn, 'Cairo-Bold', 8), y, 'Cairo-Bold', 8);
      da(`ر.س ${vt}`, 10, y, 'Cairo-Bold', 8); y += 14;

      const tAr = 'المبلغ الاجمالي'; const tEn = '(Total)';
      da(tAr, pageWidth - 10 - tw(tAr, 'Cairo-Bold', 8), y, 'Cairo-Bold', 8);
      da(tEn, pageWidth - 10 - tw(tAr, 'Cairo-Bold', 8) - 3 - tw(tEn, 'Cairo-Bold', 8), y, 'Cairo-Bold', 8);
      da(`ر.س ${orderData.totalAmount}`, 10, y, 'Cairo-Bold', 8); y += 18;

      doc.image(path.join(RESOURCES_DIR, 'qr_code.png'), cX - 60, y, { width: 120, height: 120 });
    }

    doc.end();
  } catch (err) {
    if (db) db.close();
    res.status(500).json({ error: err.message });
  }
});

// Start server
initDB().then(() => {
  app.listen(PORT, () => {
    console.log(`\n  ✅ Server running at http://localhost:${PORT}`);
    console.log(`  📁 Databases directory: ${DATABASES_DIR}`);
    console.log(`  📄 Place your .db files in the databases/ folder\n`);
  });
}).catch(err => {
  console.error('Failed to initialize SQL.js:', err);
  process.exit(1);
});
