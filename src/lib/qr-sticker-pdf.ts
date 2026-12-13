import jsPDF from "jspdf";
import QRCode from "qrcode";

export interface StickerCustomer {
  id: string;
  name: string;
  customerId: string;
  mobile?: string;
  area?: string;
}

const PAY_BASE_URL = "https://cablekhata.navanidhi.org/pay";
const BUSINESS_NAME = "SONY CABLE & DTH SERVICE";
const HELPLINE = "9010737882";

/**
 * Generates an A4 printable PDF containing 8 TV QR stickers per page (2 cols x 4 rows).
 * Each sticker encodes the customer's permanent online payment link (`https://cablekhata.navanidhi.org/pay?id=<docId>`).
 */
export async function generateTvQrStickersPdf(customers: StickerCustomer[]) {
  if (!customers || customers.length === 0) return;

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 10;
  const marginY = 10;
  const gapX = 6;
  const gapY = 6;

  const cols = 2;
  const rows = 4;
  const cardW = (pageWidth - marginX * 2 - gapX * (cols - 1)) / cols; // ~92mm
  const cardH = (pageHeight - marginY * 2 - gapY * (rows - 1)) / rows; // ~64.75mm
  const perPage = cols * rows;

  for (let i = 0; i < customers.length; i++) {
    if (i > 0 && i % perPage === 0) {
      doc.addPage();
    }

    const indexOnPage = i % perPage;
    const col = indexOnPage % cols;
    const row = Math.floor(indexOnPage / cols);
    const x = marginX + col * (cardW + gapX);
    const y = marginY + row * (cardH + gapY);

    const cust = customers[i];
    const payUrl = `${PAY_BASE_URL}?id=${encodeURIComponent(cust.id)}`;
    const qrDataUrl = await QRCode.toDataURL(payUrl, {
      width: 260,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0F172A", light: "#FFFFFF" },
    });

    // Outer dashed cut border
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.35);
    doc.setLineDashPattern([2, 1.5], 0);
    doc.roundedRect(x, y, cardW, cardH, 3, 3);
    doc.setLineDashPattern([], 0);

    // Top orange brand header
    const headerH = 10;
    doc.setFillColor(234, 88, 12);
    doc.roundedRect(x, y, cardW, headerH, 3, 3, "F");
    doc.rect(x, y + headerH - 3, cardW, 3, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text(BUSINESS_NAME, x + cardW / 2, y + 6.4, { align: "center" });

    // QR Code on the right side
    const qrSize = 36;
    const qrX = x + cardW - qrSize - 4;
    const qrY = y + headerH + 4;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(qrX - 1.5, qrY - 1.5, qrSize + 3, qrSize + 3, 2, 2);
    doc.addImage(qrDataUrl, "PNG", qrX, qrY, qrSize, qrSize);

    // Text details on the left side
    const textX = x + 4.5;
    const maxTextW = cardW - qrSize - 11;

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    const nameLines = doc.splitTextToSize((cust.name || "Customer").toUpperCase(), maxTextW);
    doc.text(nameLines.slice(0, 2), textX, y + headerH + 7);

    const afterNameY = y + headerH + 7 + (Math.min(nameLines.length, 2) * 4.2);

    // Customer ID Badge
    doc.setFillColor(255, 247, 237);
    doc.setDrawColor(254, 215, 170);
    doc.roundedRect(textX, afterNameY, Math.min(maxTextW, 42), 7.5, 1.5, 1.5, "FD");
    doc.setTextColor(194, 65, 12);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(`ID: ${cust.customerId || cust.id}`, textX + 2.5, afterNameY + 5.2);

    // Mobile / Area
    doc.setTextColor(71, 85, 105);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    let infoY = afterNameY + 12;
    if (cust.mobile) {
      doc.text(`Mob: ${cust.mobile}`, textX, infoY);
      infoY += 4;
    }
    if (cust.area) {
      const areaLines = doc.splitTextToSize(`Area: ${cust.area}`, maxTextW);
      doc.text(areaLines[0], textX, infoY);
    }

    // Bottom scan instruction bar
    const footerY = y + cardH - 9.5;
    doc.setFillColor(248, 250, 252);
    doc.rect(x + 0.5, footerY, cardW - 1, 9, "F");
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.text("Scan with Phone Camera / Google Lens to View Due & Pay", x + cardW / 2, footerY + 3.6, {
      align: "center",
    });
    doc.setTextColor(100, 116, 139);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.text(`PhonePe • GPay • Paytm • UPI   |   Helpline: ${HELPLINE}`, x + cardW / 2, footerY + 7.2, {
      align: "center",
    });
  }

  const fileName =
    customers.length === 1
      ? `TV_QR_Sticker_${(customers[0].customerId || customers[0].name).replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`
      : `SonyCable_TV_QR_Stickers_${customers.length}.pdf`;
  doc.save(fileName);
}
