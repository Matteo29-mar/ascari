import PDFDocument = require("pdfkit");
import {
  INSPECTION_PHOTO_TYPES,
  getImageBufferFromUrl,
  getInspectionPhotoBuffer,
  type InspectionPhotoType,
} from "./inspectionPhotos";

const CATEGORY_LABELS: Record<string, string> = {
  BODYWORK: "Carrozzeria",
  INTERIOR: "Interni",
  ENGINE: "Motore",
  MECHANICS: "Meccanica",
  TIRES: "Pneumatici",
  ELECTRONICS: "Elettronica",
  TEST_DRIVE: "Test drive",
};

const SCORE_LABELS: Record<number, string> = {
  1: "Da buttare",
  2: "Danneggiato",
  3: "Normale",
  4: "Buone condizioni",
  5: "Come nuovo",
};

const PHOTO_LABELS: Record<InspectionPhotoType, string> = {
  front: "Anteriore",
  left: "Lato sinistro",
  right: "Lato destro",
  rear: "Posteriore",
  interior: "Interni",
  engine: "Motore",
};

function canEmbedImage(buffer: Buffer | null) {
  if (!buffer || buffer.length < 8) return false;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
  const isPng = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return isJpeg || isPng;
}

export async function buildPdfBuffer(report: any): Promise<Buffer> {
  if (report.externalPdf?.content) return Buffer.from(report.externalPdf.content);
  const inspectionRequestId = Number(report.inspectionRequestId || report.inspectionRequest?.id || 0);
  const coverUrl = report.car?.coverUrl || report.car?.photos?.find?.((item: any) => typeof item === "string" && item);

  const [coverBuffer, photoPairs] = await Promise.all([
    getImageBufferFromUrl(coverUrl),
    Promise.all(
      INSPECTION_PHOTO_TYPES.map(async (type) => [type, await getInspectionPhotoBuffer(inspectionRequestId, type)] as const)
    ),
  ]);

  const inspectionPhotos = photoPairs.filter(([, buffer]) => canEmbedImage(buffer));

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 45, size: "A4" });
    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const line = (label: string, value?: string | number | null) => {
      doc.font("Helvetica-Bold").text(`${label}: `, { continued: true });
      doc.font("Helvetica").text(value != null && value !== "" ? String(value) : "-");
    };

    doc.fontSize(20).font("Helvetica-Bold").text("ASCARI - Report Perizia", {
      align: "center",
    });
    doc.moveDown(0.7);

    if (canEmbedImage(coverBuffer)) {
      try {
        const x = 90;
        const width = doc.page.width - 180;
        doc.image(coverBuffer as Buffer, x, doc.y, { fit: [width, 210], align: "center", valign: "center" });
        doc.y += 220;
      } catch (error) {
        console.warn("Foto anteprima auto non inserita nel PDF:", error);
      }
    }

    doc.fontSize(11);
    line("ID Report", report.id);
    line(
      "Data creazione",
      report.createdAt ? new Date(report.createdAt).toLocaleString("it-IT") : "-"
    );
    line(
      "Data perizia",
      report.inspectionDate ? new Date(report.inspectionDate).toLocaleString("it-IT") : "-"
    );
    line("Periziatore", report.inspectorUser?.name || report.inspectorUser?.email || "-");
    line(
      "Auto",
      `${report.car?.make ?? "-"} ${report.car?.model ?? "-"} (${report.car?.year ?? "-"})`
    );
    line("Titolo", report.title);
    line("Targa", report.plate);
    line("VIN", report.vin);
    line("KM", report.km);
    line("Luogo", report.location);
    line("Esito generale", report.overallStatus);
    line(
      "Valore stimato",
      report.estimatedValue != null ? `${report.estimatedValue} €` : "-"
    );

    doc.moveDown();

    const ratings = Array.isArray(report.ratings) ? report.ratings : [];
    if (ratings.length > 0) {
      doc.fontSize(15).font("Helvetica-Bold").text("Valutazione visuale 1-5");
      doc
        .fontSize(9.5)
        .font("Helvetica")
        .text("Scala: 1 Da buttare · 2 Danneggiato · 3 Normale · 4 Buone condizioni · 5 Come nuovo");
      doc.moveDown(0.4);

      const categories = Object.keys(CATEGORY_LABELS);
      for (const category of categories) {
        const items = ratings.filter((rating: any) => rating.category === category);
        if (!items.length) continue;

        if (doc.y > doc.page.height - 160) doc.addPage();

        const average =
          Math.round(
            (items.reduce((sum: number, item: any) => sum + Number(item.score || 0), 0) /
              items.length) *
              10
          ) / 10;

        doc.fontSize(13).font("Helvetica-Bold").text(
          `${CATEGORY_LABELS[category]} - media ${average}/5`
        );
        doc.moveDown(0.2);

        for (const item of items) {
          const score = Number(item.score || 0);
          doc
            .fontSize(10.5)
            .font("Helvetica-Bold")
            .text(`${item.pointLabel}: ${score}/5`, { continued: true });
          doc.font("Helvetica").text(` - ${SCORE_LABELS[score] || ""}`);
          if (item.note?.trim()) {
            doc.font("Helvetica-Oblique").text(`Nota: ${item.note.trim()}`);
          }
          doc.moveDown(0.2);
        }
        doc.moveDown(0.5);
      }
    } else {
      const section = (title: string, value?: string | null) => {
        if (doc.y > doc.page.height - 130) doc.addPage();
        doc.fontSize(13).font("Helvetica-Bold").text(title);
        doc.moveDown(0.2);
        doc.fontSize(11).font("Helvetica").text(value?.trim() ? value : "-");
        doc.moveDown();
      };

      section("Carrozzeria", report.bodyworkNotes);
      section("Interni", report.interiorNotes);
      section("Motore", report.engineNotes);
      section("Meccanica", report.mechanicsNotes);
      section("Pneumatici", report.tiresNotes);
      section("Elettronica", report.electronicsNotes);
      section("Test drive", report.testDriveNotes);
      section("Difetti riscontrati", report.defectsFound);
    }

    if (doc.y > doc.page.height - 180) doc.addPage();
    doc.moveDown();
    doc.fontSize(13).font("Helvetica-Bold").text("Parere finale");
    doc.moveDown(0.2);
    doc.fontSize(11).font("Helvetica").text(report.finalOpinion?.trim() || "-");

    if (report.valuationOpinion?.trim()) {
      doc.moveDown();
      doc.fontSize(13).font("Helvetica-Bold").text("Parere sulla valutazione dell'auto");
      doc.moveDown(0.2);
      doc.fontSize(11).font("Helvetica").text(report.valuationOpinion.trim());
    }

    if (inspectionPhotos.length > 0) {
      doc.addPage();
      doc.fontSize(17).font("Helvetica-Bold").text("Documentazione fotografica", { align: "center" });
      doc.moveDown(0.8);

      const gap = 18;
      const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const cellWidth = (usableWidth - gap) / 2;
      const imageHeight = 170;
      let col = 0;
      let rowY = doc.y;

      for (const [type, buffer] of inspectionPhotos) {
        if (col === 0 && rowY + imageHeight + 45 > doc.page.height - doc.page.margins.bottom) {
          doc.addPage();
          rowY = doc.y;
        }

        const x = doc.page.margins.left + col * (cellWidth + gap);
        doc.fontSize(11).font("Helvetica-Bold").text(PHOTO_LABELS[type], x, rowY, { width: cellWidth });
        try {
          doc.image(buffer as Buffer, x, rowY + 18, { fit: [cellWidth, imageHeight], align: "center", valign: "center" });
        } catch (error) {
          console.warn(`Foto ${type} non inserita nel PDF:`, error);
        }

        if (col === 1) {
          col = 0;
          rowY += imageHeight + 58;
        } else {
          col = 1;
        }
      }
    }

    doc.end();
  });
}
