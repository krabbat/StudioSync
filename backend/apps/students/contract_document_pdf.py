"""A4 tuition documents. Signatures are drawn into the same reviewed PDF layout."""
from io import BytesIO
from decimal import Decimal
from pathlib import Path
from xml.sax.saxutils import escape

from django.conf import settings
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, Table, TableStyle

WIDTH, HEIGHT = A4
# Contract letterhead based on the MUSart invoice palette and logo.
MARGIN = 44
BODY_WIDTH = WIDTH - 2 * MARGIN
INK = colors.HexColor("#172237")
SECONDARY = colors.HexColor("#657083")
LINE = colors.HexColor("#DDE4ED")
PALE = colors.HexColor("#F3F6FA")
ACCENT = colors.HexColor("#C60000")
BOX_WIDTH = (BODY_WIDTH - 18) / 2
# Coordinates in PDF points, from bottom left. The client overlays these exact
# rectangles on the last rendered page, using percentages of the A4 dimensions.
SIGNATURE_HEIGHT = 53


def signature_rectangles(y):
    return {
        "teacher": (MARGIN, y, BOX_WIDTH, SIGNATURE_HEIGHT),
        "customer": (MARGIN + BOX_WIDTH + 18, y, BOX_WIDTH, SIGNATURE_HEIGHT),
    }


def signature_boxes(rectangles):
    return {
        name: {"left": x / WIDTH * 100, "top": (HEIGHT - y - h) / HEIGHT * 100,
               "width": w / WIDTH * 100, "height": h / HEIGHT * 100}
        for name, (x, y, w, h) in rectangles.items()
    }


def german_date(value):
    return ".".join(str(value).split("-")[::-1]) if value else "–"


def euro(value):
    return f"{Decimal(value):.2f}".replace(".", ",") + " €"


class ContractLayoutOverflow(ValueError):
    """The full contract cannot fit on two A4 pages without truncation."""


class Document:
    def __init__(self, snapshot, title, *, metrics=(9.4, 12, 2.5), spacing=(0, 0)):
        self.snapshot = snapshot
        self.buffer = BytesIO()
        self.c = canvas.Canvas(self.buffer, pagesize=A4, pageCompression=1)
        self.c.setTitle(title)
        self.c.setAuthor(snapshot["studio_name"])
        self.title = title
        self.compact = title == "Unterrichtsvertrag"
        self.number = 0
        self.body_size, self.body_leading, self.row_padding = metrics
        self.spacing = spacing
        self.page()

    @property
    def extra(self):
        return self.spacing[self.number - 1] if self.compact else 0

    def flow_page(self):
        if self.compact:
            raise ContractLayoutOverflow()
        self.page(self.title + " – Fortsetzung")

    def page(self, title=None):
        if self.number:
            self.footer()
            self.c.showPage()
        self.number += 1
        c = self.c
        logo = Path(settings.BASE_DIR) / "assets" / "branding" / "musart-logo.png"
        c.setFillColor(INK)
        c.rect(23, HEIGHT - 26, WIDTH - 46, 5, fill=1, stroke=0)
        c.setFillColor(ACCENT)
        c.rect(23, HEIGHT - 34, WIDTH - 46, 3, fill=1, stroke=0)
        first = self.number == 1
        bottom = HEIGHT - (156 if first else 105)
        c.setFillColor(INK)
        c.rect(23, bottom, WIDTH - 46, HEIGHT - 34 - bottom, fill=1, stroke=0)

        def brand(x, y, w, h):
            c.setFillColor(colors.white)
            c.roundRect(x, y, w, h, 3, fill=1, stroke=0)
            if logo.is_file():
                c.drawImage(str(logo), x + 7, y + 5, w - 14, h - 10,
                            preserveAspectRatio=True, anchor="c", mask="auto")
            else:
                c.setFillColor(INK)
                c.setFont("Helvetica-Bold", 18)
                c.drawCentredString(x + w / 2, y + h / 2 - 6, "MUSart")

        if first:
            brand(WIDTH - MARGIN - 205, HEIGHT - 125, 205, 64)
            c.setFillColor(colors.white)
            if self.title == "Unterrichtsvertrag":
                c.setFont("Helvetica", 20)
                c.drawString(MARGIN, HEIGHT - 79, "Vertrag über")
                c.setFont("Helvetica-Bold", 24)
                c.drawString(MARGIN, HEIGHT - 107, "Musikunterricht")
                c.setFont("Helvetica", 10)
                c.drawString(MARGIN, HEIGHT - 130, "Regelmäßiger Unterricht")
            else:
                c.setFont("Helvetica-Bold", 20)
                c.drawString(MARGIN, HEIGHT - 94, self.title)
            contact = " · ".join(filter(None, [self.snapshot["provider_email"], self.snapshot["provider_phone"], self.snapshot.get("website")]))
            style = ParagraphStyle("contact", fontName="Helvetica", fontSize=9, leading=12, textColor=INK)
            para = Paragraph(escape(contact), style)
            _, h = para.wrap(BODY_WIDTH, HEIGHT)
            para.drawOn(c, MARGIN, bottom - 12 - h)
            rule_y = bottom - 21 - h
            c.setStrokeColor(LINE)
            c.line(MARGIN, rule_y, WIDTH - MARGIN, rule_y)
            self.y = rule_y - 19
        else:
            brand(MARGIN, HEIGHT - 88, 151, 38)
            c.setFillColor(colors.white)
            c.setFont("Helvetica-Bold", 16)
            short_title = title or self.title
            if short_title.endswith(" – Fortsetzung"):
                short_title = self.title
            c.drawRightString(WIDTH - MARGIN, HEIGHT - 67, short_title)
            c.setFont("Helvetica", 9)
            c.drawRightString(WIDTH - MARGIN, HEIGHT - 84, "MUSart – Musikunterricht Sartori")
            self.y = bottom - 24

    def footer(self):
        c = self.c
        c.setStrokeColor(LINE)
        c.setLineWidth(.5)
        c.line(MARGIN, 49, WIDTH - MARGIN, 49)
        style = ParagraphStyle("footer", fontName="Helvetica", fontSize=8, leading=10, textColor=SECONDARY)
        para = Paragraph(escape(self.snapshot["provider_name"] + " · " + self.snapshot["provider_address"]), style)
        _, h = para.wrap(BODY_WIDTH - 60, 30)
        para.drawOn(c, MARGIN, 43 - h)
        c.setFont("Helvetica", 8)
        c.setFillColor(SECONDARY)
        c.drawRightString(WIDTH - MARGIN, 33, "Seite " + str(self.number))
        c.drawString(MARGIN, 19, "Dokument " + self.snapshot["document_id"][:12])
        c.setFillColor(ACCENT)
        c.rect(23, 9, (WIDTH - 46) * .68, 4, fill=1, stroke=0)
        c.setFillColor(INK)
        c.rect(23 + (WIDTH - 46) * .68, 9, (WIDTH - 46) * .32, 4, fill=1, stroke=0)

    def add(self, text, *, size=9.4, bold=False, gap=5, markup=False):
        leading = (self.body_leading if self.compact else 14) if size == 9.4 else size * 1.33
        if self.compact and size == 9.4:
            size = self.body_size
        style = ParagraphStyle("contract", fontName="Helvetica-Bold" if bold else "Helvetica",
                               fontSize=size, leading=leading, textColor=INK,
                               splitLongWords=True)
        value = str(text or "–")
        p = Paragraph(value if markup else escape(value).replace("\n", "<br/>"), style)
        while True:
            _, h = p.wrap(BODY_WIDTH, max(0, self.y - 66))
            if h <= self.y - 66:
                p.drawOn(self.c, MARGIN, self.y - h)
                self.y -= h + gap + self.extra
                return
            if self.compact:
                raise ContractLayoutOverflow()
            parts = p.split(BODY_WIDTH, max(0, self.y - 66))
            if len(parts) > 1:
                first, p = parts[0], parts[1]
                _, h = first.wrap(BODY_WIDTH, self.y - 66)
                first.drawOn(self.c, MARGIN, self.y - h)
            self.flow_page()

    def section(self, text):
        if self.y < 145:
            self.flow_page()
        self.y -= (5 + self.extra / 2) if self.compact else 10
        prefix, separator, label = text.partition(". ")
        numbered = bool(separator and prefix.isdigit())
        self.c.setFillColor(ACCENT)
        self.c.roundRect(MARGIN, self.y - 17, 20, 20, 3, fill=1, stroke=0)
        self.c.setFillColor(colors.white)
        self.c.setFont("Helvetica-Bold", 10)
        self.c.drawCentredString(MARGIN + 10, self.y - 10, prefix if numbered else "›")
        style = ParagraphStyle("section", fontName="Helvetica-Bold", fontSize=12, leading=15, textColor=INK)
        para = Paragraph(escape(label if numbered else text), style)
        _, h = para.wrap(BODY_WIDTH - 30, HEIGHT)
        para.drawOn(self.c, MARGIN + 30, self.y - h)
        self.c.setStrokeColor(LINE)
        self.c.line(MARGIN + 30, self.y - h - 4, WIDTH - MARGIN, self.y - h - 4)
        self.y -= max(20, h + 4) + (4 + self.extra / 2 if self.compact else 7)

    def row_table(self, label, value):
        body = ParagraphStyle("table-value", fontName="Helvetica", fontSize=self.body_size if self.compact else 9.4,
                              leading=self.body_leading if self.compact else 13, textColor=INK, splitLongWords=True)
        bold = ParagraphStyle("table-label", parent=body, fontName="Helvetica-Bold")
        table = Table([[Paragraph(escape(label), bold),
                        Paragraph(escape(str(value or "–")).replace("\n", "<br/>"), body)]],
                      colWidths=[155, BODY_WIDTH - 155])
        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (0, 0), PALE),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("BOX", (0, 0), (-1, -1), .55, LINE),
            ("INNERGRID", (0, 0), (-1, -1), .45, LINE),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ("TOPPADDING", (0, 0), (-1, -1), self.row_padding + self.extra / 2 if self.compact else 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), self.row_padding + self.extra / 2 if self.compact else 4),
        ]))
        return table

    def row(self, label, value):
        table = self.row_table(label, value)
        _, h = table.wrap(BODY_WIDTH, HEIGHT)
        if h > self.y - 66:
            self.flow_page()
        if h > self.y - 66:
            self.add(label + ": " + str(value or "–"))
            return
        table.drawOn(self.c, MARGIN, self.y - h)
        self.y -= h

    def paragraph_height(self, text, bold=False):
        style = ParagraphStyle("measure", fontName="Helvetica-Bold" if bold else "Helvetica", fontSize=9.4, leading=12 if self.compact else 14)
        return Paragraph(escape(text).replace("\n", "<br/>"), style).wrap(BODY_WIDTH, HEIGHT)[1] + 5

    def finish(self):
        self.footer()
        self.c.save()
        return self.buffer.getvalue()


def _render_contract_pdf(s, signatures=None, *, metrics, spacing, payment_on_second):
    doc = Document(s, "Unterrichtsvertrag", metrics=metrics, spacing=spacing)

    def next_sheet():
        if doc.number != 1 or doc.y < 65:
            raise ContractLayoutOverflow()
        bottom = doc.y
        doc.page()
        return bottom
    modes = {"new": "Neuabschluss", "documentation": "Schriftliche Dokumentation eines bestehenden Vertrags",
             "amendment": "Schriftliche Anpassung eines bestehenden Vertrags"}
    doc.add(modes[s["mode"]], bold=True, size=11)
    doc.section("1. Vertragspartner")
    doc.row("Musiklehrer", s["provider_name"] + " · " + s["studio_name"])
    doc.row("Geschäftsanschrift", s["provider_address"])
    doc.row("Kontakt", " · ".join(filter(None, [s["provider_phone"], s["provider_email"]])))
    doc.row("Vertragspartner", s["signer"]["name"])
    doc.row("Anschrift", s["signer"]["address"])
    if s["signer"]["email"] or s["signer"]["phone"]:
        doc.row("Kontakt des Vertragspartners", " · ".join(filter(None, [s["signer"]["email"], s["signer"]["phone"]])))
    doc.row("Schüler", s["student_name"])
    if s["birth_date"]:
        doc.row("Geburtsdatum", german_date(s["birth_date"]))
    if s["signer"]["kind"] == "guardian":
        doc.row("Vertretung", "Vertragsschluss als gesetzlicher Vertreter des Schülers")
    doc.section("2. Unterricht")
    doc.row("Unterrichtsfach", s["subject"])
    doc.row("Unterrichtsort", s["student_address"])
    doc.row("Unterrichtsdauer", str(s["minutes"]) + " Minuten je Unterrichtseinheit")
    doc.row("Unterrichtsform", s["lesson_form"])
    doc.row("Unterrichtstermin", s["schedule"])
    doc.row("Ursprünglicher Vertragsbeginn", german_date(s["start"]))
    if s["mode"] == "amendment":
        doc.add("Die hier neu vereinbarten Bedingungen gelten ab dem angegebenen Vertragsanpassungsdatum; der ursprüngliche Vertragsbeginn bleibt bestehen.")
    if s["adjustment"]:
        doc.row("Datum der Vertragsanpassung", german_date(s["adjustment"]))
    if s["end"]:
        doc.row("Hinterlegtes Vertragsende", german_date(s["end"]))
    doc.row("Jahreskontingent", "44 Unterrichtseinheiten pro vollständigem Kalenderjahr")
    doc.y -= 7
    doc.add("Bei unterjährigem Beginn oder Ende anteiliger Anspruch gemäß den vereinbarten AGB. Die schriftliche Dokumentation verändert den ursprünglichen Beginn nicht.")
    payment_rows = [
        ("Monatliches Unterrichtsentgelt", euro(s["monthly"])),
        ("Monatliche Fahrtkostenpauschale", euro(s["travel_monthly"])),
    ]
    if s["travel_enabled"]:
        payment_rows.append(("Fahrtstrecke / Kilometerpreis", s["travel_km"] + " km einfach / " + euro(s["travel_rate"]) + " je km (Hin- und Rückfahrt)"))
    payment_rows += [("Monatlicher Gesamtbetrag", euro(s["total"])), ("Zahlungsweise", s["payment"])]
    payment_notes = []
    if s["travel_enabled"]:
        payment_notes.append("Die Fahrtkosten werden nach den vereinbarten AGB bzw. individuellen Vereinbarungen abgerechnet und abgeglichen.")
    payment_notes.append("Monatsbeiträge im Voraus bis zum 7. Kalendertag, sofern individuell nichts Abweichendes vereinbart ist.")
    # Keep whole sections on a sheet; ordinarily compensation starts page two.
    # A payment block on page one is an alternative for unusually long section 4–6.
    page1_bottom = next_sheet() if payment_on_second else None
    doc.section("3. Vergütung und Zahlung")
    for label, value in payment_rows:
        doc.row(label, value)
    doc.y -= 7
    for text in payment_notes:
        doc.add(text)
    if not payment_on_second:
        page1_bottom = next_sheet()
    doc.section("4. Laufzeit, Kündigung und individuelle Vereinbarungen")
    doc.add("Unbefristeter Vertrag ohne Mindestvertragslaufzeit, ordentliche Kündigung gemäß den vereinbarten AGB mit einer Frist von drei Monaten zum Kalendermonatsende. Gesetzliche Kündigungsrechte bleiben unberührt.")
    if s["special"]:
        doc.add(s["special"])
    else:
        doc.add("Keine weiteren individuellen Vereinbarungen hinterlegt.")
    doc.section("5. Vertragsgrundlagen")
    doc.row("AGB-Fassung", s["terms_version"])
    if s["agb_url"]:
        doc.row("AGB online", s["agb_url"])
    if s["website"]:
        doc.row("Datenschutzinformationen", s["website"].rstrip("/") + "/datenschutz")
    doc.y -= 7
    if s["mode"] == "documentation":
        doc.add("Die beigefügte AGB-Fassung wird nur insoweit als Vertragsgrundlage bestätigt, wie sie bereits wirksam vereinbart wurde. Neue Bedingungen werden durch die bloße schriftliche Dokumentation nicht rückwirkend eingeführt.")
    else:
        doc.add("Die bezeichnete AGB-Fassung ist Bestandteil dieser Vereinbarung.")
    doc.add("Individuelle Vereinbarungen haben Vorrang. Die Widerrufsunterlagen sind gesondert beigefügt. Anliegen und Beschwerden können an die oben angegebenen Kontaktdaten gerichtet werden.")
    confirmations = ["Die Parteien bestätigen die vorstehenden Angaben und Vereinbarungen. Die Vertragsunterlagen, die bezeichneten AGB sowie die erforderlichen Verbraucher- und Widerrufsinformationen wurden vor der Unterzeichnung zur Verfügung gestellt."]
    if s["mode"] == "documentation":
        confirmations.append("Diese Urkunde dokumentiert den bestehenden Vertrag. Sie begründet allein durch die schriftliche Bestätigung keinen neuen Vertragsbeginn und verkürzt keine bestehenden Rechte.")
    if s["early_start"]:
        confirmations.append("Ausdrückliches Verlangen des Verbrauchers: Ich verlange, dass der Musikunterricht vor Ablauf der Widerrufsfrist beginnt. Mir ist bekannt, dass bei einem Widerruf unter den gesetzlichen Voraussetzungen Wertersatz für bereits erbrachte Leistungen anfallen kann und das Widerrufsrecht bei vollständiger Vertragserfüllung unter den gesetzlichen Voraussetzungen erlischt.")
    confirmations.append("Der Vertragspartner " + ("stimmt der Bereitstellung der Vertragsausfertigung und ihrer Anlagen auf einem dauerhaften elektronischen Datenträger zu." if s["digital"] else "erhält die Vertragsausfertigung und ihre Anlagen auf Papier."))
    date_line = "Ort und Datum der Unterzeichnung: " + s["place"] + ", " + german_date(s["signature_date"])
    # Measure the actual final block, rather than reserving a fixed lower
    # half-page. The signature rectangles follow the text on the last page.
    name_style = ParagraphStyle("signer-name", fontName="Helvetica", fontSize=9, leading=11, textColor=SECONDARY)
    name_height = max(Paragraph(escape(name), name_style).wrap(BOX_WIDTH, HEIGHT)[1]
                      for name in (s["teacher_name"], s["signer"]["name"]))
    doc.section("6. Vertragsabschluss")
    for text in confirmations:
        doc.add(text)
    doc.add(date_line, bold=True)
    rectangles = signature_rectangles(doc.y - 27 - SIGNATURE_HEIGHT)
    page2_bottom = rectangles["teacher"][1] - name_height - 5
    if doc.number != 2 or page2_bottom < 65:
        raise ContractLayoutOverflow()
    for role, name in (("teacher", s["teacher_name"]), ("customer", s["signer"]["name"])):
        x, y, w, h = rectangles[role]
        doc.c.setFillColor(INK)
        doc.c.setFont("Helvetica-Bold", 10)
        label = "Vertragspartner" if role == "customer" else "Musiklehrer"
        doc.c.drawString(x, y + h + 9, label)
        doc.c.setStrokeColor(LINE)
        doc.c.roundRect(x, y, w, h, 3)
        name_paragraph = Paragraph(escape(name), name_style)
        _, nh = name_paragraph.wrap(w, 45)
        name_paragraph.drawOn(doc.c, x, y - nh - 5)
        if signatures:
            doc.c.drawImage(ImageReader(BytesIO(signatures[role])), x + 1, y + 1, w - 2, h - 2,
                            preserveAspectRatio=True, anchor="c", mask="auto")
    result = doc.finish()
    return result, signature_boxes(rectangles), (page1_bottom, page2_bottom)


def contract_pdf(s, signatures=None, *, include_boxes=False):
    """Use exactly two pages, preserving all text and the reviewed signature coordinates.

    Start with readable typography and whole sections. Fit the whitespace on
    each page independently, not by stretching text or reserving a blank block.
    The same deterministic layout is used for preview and the signed original.
    """
    for metrics in ((10.5, 14, 4), (10.2, 13.4, 3.5), (9.8, 12.7, 3), (9.4, 12, 2.5)):
        for payment_on_second in (True, False):
            spacing = [0.0, 0.0]
            options = {"metrics": metrics, "payment_on_second": payment_on_second}
            try:
                _render_contract_pdf(s, spacing=spacing, **options)
            except ContractLayoutOverflow:
                continue
            # Distribute the available vertical space among paragraphs,
            # section headings and table padding, independently on both pages.
            for page in range(2):
                low, high = 0.0, 9.0
                for _ in range(7):
                    middle = (low + high) / 2
                    trial = spacing.copy()
                    trial[page] = middle
                    try:
                        _, _, bottoms = _render_contract_pdf(s, spacing=trial, **options)
                        fits = bottoms[page] >= 82
                    except ContractLayoutOverflow:
                        fits = False
                    if fits:
                        low = middle
                    else:
                        high = middle
                spacing[page] = low
            result, boxes, _ = _render_contract_pdf(s, signatures, spacing=spacing, **options)
            return (result, boxes) if include_boxes else result
    raise ContractLayoutOverflow()


def withdrawal_pdf(s):
    """Statutory service-contract template (Art. 246a EGBGB, Annexes 1 and 2)."""
    doc = Document(s, "Widerrufsbelehrung")
    doc.section("Widerrufsrecht")
    doc.add("Sie haben das Recht, binnen vierzehn Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen.")
    doc.add("Die Widerrufsfrist beträgt vierzehn Tage ab dem Tag des Vertragsabschlusses.")
    contact = ", ".join(filter(None, [s["provider_name"], s["provider_address"], s["provider_phone"], s["provider_email"]]))
    doc.add("Um Ihr Widerrufsrecht auszuüben, müssen Sie uns (" + contact + ") mittels einer eindeutigen Erklärung (z. B. ein mit der Post versandter Brief oder eine E-Mail) über Ihren Entschluss, diesen Vertrag zu widerrufen, informieren. Sie können dafür das beigefügte Muster-Widerrufsformular verwenden, das jedoch nicht vorgeschrieben ist.")
    doc.add("Zur Wahrung der Widerrufsfrist reicht es aus, dass Sie die Mitteilung über die Ausübung des Widerrufsrechts vor Ablauf der Widerrufsfrist absenden.")
    doc.section("Folgen des Widerrufs")
    doc.add("Wenn Sie diesen Vertrag widerrufen, haben wir Ihnen alle Zahlungen, die wir von Ihnen erhalten haben, einschließlich der Lieferkosten (mit Ausnahme der zusätzlichen Kosten, die sich daraus ergeben, dass Sie eine andere Art der Lieferung als die von uns angebotene, günstigste Standardlieferung gewählt haben), unverzüglich und spätestens binnen vierzehn Tagen ab dem Tag zurückzuzahlen, an dem die Mitteilung über Ihren Widerruf dieses Vertrags bei uns eingegangen ist.")
    doc.add("Für diese Rückzahlung verwenden wir dasselbe Zahlungsmittel, das Sie bei der ursprünglichen Transaktion eingesetzt haben, es sei denn, mit Ihnen wurde ausdrücklich etwas anderes vereinbart; in keinem Fall werden Ihnen wegen dieser Rückzahlung Entgelte berechnet.")
    doc.add("Haben Sie verlangt, dass die Dienstleistungen während der Widerrufsfrist beginnen sollen, so haben Sie uns einen angemessenen Betrag zu zahlen, der dem Anteil der bis zu dem Zeitpunkt, zu dem Sie uns von der Ausübung des Widerrufsrechts hinsichtlich dieses Vertrags unterrichten, bereits erbrachten Dienstleistungen im Vergleich zum Gesamtumfang der im Vertrag vorgesehenen Dienstleistungen entspricht.")
    if s["mode"] == "documentation":
        doc.section("Hinweis zur schriftlichen Dokumentation")
        doc.add("Für einen bereits bestehenden Vertrag richtet sich der Beginn der Widerrufsfrist nach dem tatsächlichen Vertragsschluss und den gesetzlichen Voraussetzungen. Allein die nachträgliche Niederschrift legt keinen neuen Fristbeginn fest. Bestehende Widerrufsrechte bleiben unberührt.")
    doc.page("Muster-Widerrufsformular")
    doc.add("Wenn Sie den Vertrag widerrufen wollen, dann füllen Sie bitte dieses Formular aus und senden Sie es zurück.")
    doc.row("An", ", ".join([s["provider_name"], s["provider_address"], s["provider_email"]]))
    doc.add("Hiermit widerrufe(n) ich/wir (*) den von mir/uns (*) abgeschlossenen Vertrag über die Erbringung der folgenden Dienstleistung (*)")
    for label in ["Dienstleistung", "Bestellt am (*) / erhalten am (*)", "Name des/der Verbraucher(s)",
                  "Anschrift des/der Verbraucher(s)", "Unterschrift (nur bei Mitteilung auf Papier)", "Datum"]:
        doc.y -= 9
        doc.add(label, bold=True, gap=10)
        doc.c.setStrokeColor(LINE)
        doc.c.line(MARGIN, doc.y, WIDTH - MARGIN, doc.y)
        doc.y -= 12
    doc.add("(*) Unzutreffendes streichen.", size=9)
    return doc.finish()
