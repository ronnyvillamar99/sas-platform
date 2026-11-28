import PDFDocument from "pdfkit";
import type { Response } from "express";
import { Invoice } from "../models/Invoice";
import { Client } from "../models/Client";
import { getSettings } from "../models/Setting";

function money(n: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

function fmtDate(d: Date): string {
  return new Date(d).toISOString().slice(0, 10);
}

/**
 * Streams a branded A4 invoice PDF directly to the HTTP response.
 */
export async function streamInvoicePdf(invoiceId: string, res: Response): Promise<void> {
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) throw Object.assign(new Error("Invoice not found"), { status: 404 });
  const client = await Client.findById(invoice.clientId);
  const settings = await getSettings();

  const doc = new PDFDocument({ size: "A4", margin: 50, bufferPages: true });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${invoice.number}.pdf"`
  );
  doc.pipe(res);

  const pageWidth = doc.page.width - 100; // margins 50 each side

  // ── Header ────────────────────────────────────────────────────────────
  doc
    .fontSize(22)
    .font("Helvetica-Bold")
    .fillColor("#0f172a")
    .text(settings.companyName, 50, 50, { width: pageWidth, align: "left" });

  doc
    .fontSize(9)
    .font("Helvetica")
    .fillColor("#475569")
    .text(settings.companyAddress || "", { align: "left" })
    .text(settings.companyRuc ? `RUC: ${settings.companyRuc}` : "", { align: "left" });

  // Invoice badge
  doc
    .fontSize(26)
    .font("Helvetica-Bold")
    .fillColor("#2563eb")
    .text(invoice.number, 50, 50, { width: pageWidth, align: "right" });
  doc
    .fontSize(10)
    .font("Helvetica")
    .fillColor("#64748b")
    .text(`Issue date: ${fmtDate(invoice.issueDate)}`, { align: "right" })
    .text(`Due date: ${fmtDate(invoice.dueDate)}`, { align: "right" })
    .text(`Status: ${invoice.status.toUpperCase()}`, { align: "right" });

  doc.moveTo(50, 140).lineTo(50 + pageWidth, 140).strokeColor("#e2e8f0").lineWidth(1).stroke();

  // ── Bill to ───────────────────────────────────────────────────────────
  let y = 160;
  doc.fontSize(9).font("Helvetica-Bold").fillColor("#94a3b8").text("BILL TO", 50, y);
  y += 16;
  doc.fontSize(12).font("Helvetica-Bold").fillColor("#0f172a").text(client?.businessName ?? "Client", 50, y);
  y += 18;
  doc.fontSize(9).font("Helvetica").fillColor("#475569");
  const clientLines = [
    `RUC/CÉDULA: ${client?.rucOrCedula ?? "-"}`,
    client?.address,
    [client?.postalCode, client?.city].filter(Boolean).join(" "),
    client?.email,
    client?.phone,
  ].filter(Boolean) as string[];
  for (const line of clientLines) {
    doc.text(line, 50, y, { width: pageWidth / 2 });
    y += 14;
  }

  // ── Items table ───────────────────────────────────────────────────────
  y = Math.max(y + 24, 260);
  const cols = { desc: 50, qty: 330, price: 400, amount: 490 };

  doc.rect(50, y, pageWidth, 22).fill("#f1f5f9");
  doc.fillColor("#334155").font("Helvetica-Bold").fontSize(9);
  doc.text("DESCRIPTION", cols.desc + 8, y + 6);
  doc.text("QTY", cols.qty, y + 6, { width: 50, align: "right" });
  doc.text("UNIT PRICE", cols.price, y + 6, { width: 70, align: "right" });
  doc.text("AMOUNT", cols.amount, y + 6, { width: pageWidth - (cols.amount - 50) + 42, align: "right" });
  y += 30;

  doc.font("Helvetica").fontSize(10).fillColor("#0f172a");
  for (const item of invoice.items) {
    if (y > doc.page.height - 180) {
      doc.addPage();
      y = 60;
    }
    doc.text(item.description, cols.desc + 8, y, { width: 260 });
    doc.text(String(item.quantity), cols.qty, y, { width: 50, align: "right" });
    doc.text(money(item.unitPrice, invoice.currency), cols.price, y, { width: 70, align: "right" });
    doc.text(money(item.amount, invoice.currency), cols.amount, y, {
      width: pageWidth - (cols.amount - 50) + 42,
      align: "right",
    });
    y += 22;
    doc.moveTo(50, y - 6).lineTo(50 + pageWidth, y - 6).strokeColor("#f1f5f9").stroke();
  }

  // ── Totals ────────────────────────────────────────────────────────────
  y += 10;
  const totalsX = 330;
  const totalsW = pageWidth - (totalsX - 50) + 50;

  const row = (label: string, value: string, bold = false) => {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 12 : 10);
    doc.fillColor(bold ? "#0f172a" : "#475569").text(label, totalsX, y, { width: totalsW - 100 });
    doc.fillColor(bold ? "#0f172a" : "#0f172a").text(value, totalsX + totalsW - 140, y, {
      width: 140,
      align: "right",
    });
    y += bold ? 26 : 20;
  };

  row("Subtotal", money(invoice.subtotal, invoice.currency));
  row(`Tax (${invoice.taxRate}%)`, money(invoice.tax, invoice.currency));
  doc.moveTo(totalsX, y - 4).lineTo(totalsX + totalsW, y - 4).strokeColor("#cbd5e1").stroke();
  y += 6;
  row("TOTAL", money(invoice.total, invoice.currency), true);

  // ── Footer ────────────────────────────────────────────────────────────
  const footerY = doc.page.height - 90;
  doc
    .fontSize(8)
    .font("Helvetica")
    .fillColor("#94a3b8")
    .text(
      `Period: ${fmtDate(invoice.periodStart)} → ${fmtDate(invoice.periodEnd)} · Plan: ${invoice.planName}`,
      50,
      footerY,
      { width: pageWidth, align: "center" }
    )
    .text("Generated automatically by SAS Platform", 50, footerY + 14, {
      width: pageWidth,
      align: "center",
    });

  doc.end();
}
