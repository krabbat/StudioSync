"""A4 tuition documents. Signatures are drawn into the same reviewed PDF layout."""
from io import BytesIO
from decimal import Decimal
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph

WIDTH, HEIGHT = A4
MARGIN = 44
BODY_WIDTH = WIDTH - 2 * MARGIN
INK = colors.HexColor("#243447")
SECONDARY = colors.HexColor("#506171")
LINE = colors.HexColor("#bbc4ce")
# Coordinates in PDF points, from bottom left. The client overlays these exact
# rectangles on the last rendered page, using percentages of the A4 dimensions.
SIGNATURES = {
    "customer": (MARGIN, 283, BODY_WIDTH, 94),
    "teacher": (MARGIN, 137, BODY_WIDTH, 94),
}


def signature_boxes():
    return {
        name: {"left": x / WIDTH * 100, "top": (HEIGHT - y - h) / HEIGHT * 100,
               "width": w / WIDTH * 100, "height": h / HEIGHT * 100}
        for name, (x, y, w, h) in SIGNATURES.items()
    }


def german_date(value):
    return ".".join(str(value).split("-")[::-1]) if value else "–"


def euro(value):
    return f"{Decimal(value):.2f}".replace(".", ",") + " EUR"


class Document:
    def __init__(self, snapshot, title):
        self.snapshot = snapshot
        self.buffer = BytesIO()
        self.c = canvas.Canvas(self.buffer, pagesize=A4, pageCompression=1)
        self.c.setTitle(title)
        self.c.setAuthor(snapshot["studio_name"])
        self.title = title
        self.number = 0
        self.page()

    def page(self, title=None):
        if self.number:
            self.footer()
            self.c.showPage()
        self.number += 1
        self.c.setFillColor(INK)
        self.c.setFont("Helvetica-Bold", 13)
        self.c.drawString(MARGIN, HEIGHT - 45, self.snapshot["studio_name"][:75])
        self.c.setStrokeColor(LINE)
        self.c.line(MARGIN, HEIGHT - 57, WIDTH - MARGIN, HEIGHT - 57)
        self.c.setFont("Helvetica-Bold", 19)
        self.c.drawString(MARGIN, HEIGHT - 85, title or self.title)
        self.y = HEIGHT - 107

    def footer(self):
        self.c.setStrokeColor(LINE)
        self.c.line(MARGIN, 47, WIDTH - MARGIN, 47)
        self.c.setFont("Helvetica", 8)
        self.c.setFillColor(SECONDARY)
        self.c.drawString(MARGIN, 33, "Dokument " + self.snapshot["document_id"][:12])
        self.c.drawRightString(WIDTH - MARGIN, 33, "Seite " + str(self.number))

    def add(self, text, *, size=10.5, bold=False, gap=7, markup=False):
        style = ParagraphStyle("contract", fontName="Helvetica-Bold" if bold else "Helvetica",
                               fontSize=size, leading=size * 1.38, textColor=INK,
                               splitLongWords=True)
        value = str(text or "–")
        p = Paragraph(value if markup else escape(value).replace("\n", "<br/>"), style)
        while True:
            _, h = p.wrap(BODY_WIDTH, max(0, self.y - 66))
            if h <= self.y - 66:
                p.drawOn(self.c, MARGIN, self.y - h)
                self.y -= h + gap
                return
            parts = p.split(BODY_WIDTH, max(0, self.y - 66))
            if len(parts) > 1:
                first, p = parts[0], parts[1]
                _, h = first.wrap(BODY_WIDTH, self.y - 66)
                first.drawOn(self.c, MARGIN, self.y - h)
            self.page(self.title + " – Fortsetzung")

    def section(self, text):
        if self.y < 130:
            self.page(self.title + " – Fortsetzung")
        self.y -= 4
        self.add(text, size=12, bold=True, gap=5)

    def row(self, label, value):
        self.add("<b>" + escape(label) + ":</b> " + escape(str(value or "–")).replace("\n", "<br/>"),
                 markup=True, gap=4)

    def finish(self):
        self.footer()
        self.c.save()
        return self.buffer.getvalue()


def contract_pdf(s, signatures=None):
    doc = Document(s, "Unterrichtsvertrag")
    modes = {"new": "Neuabschluss", "documentation": "Schriftliche Dokumentation eines bestehenden Vertrags",
             "amendment": "Schriftliche Anpassung eines bestehenden Vertrags"}
    doc.add(modes[s["mode"]], bold=True, size=11)
    doc.section("1. Vertragspartner")
    doc.row("Musiklehrer", s["provider_name"] + " · " + s["provider_address"])
    doc.row("Kontakt", " · ".join(filter(None, [s["provider_phone"], s["provider_email"]])))
    doc.row("Vertragspartner", s["signer"]["name"] + " · " + s["signer"]["address"])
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
    doc.add("44 Unterrichtseinheiten pro vollständigem Kalenderjahr; bei unterjährigem Beginn oder Ende anteiliger Anspruch gemäß den vereinbarten AGB. Die schriftliche Dokumentation verändert den ursprünglichen Beginn nicht.")
    doc.section("3. Vergütung und Zahlung")
    doc.row("Monatliches Unterrichtsentgelt", euro(s["monthly"]))
    doc.row("Monatliche Fahrtkostenpauschale", euro(s["travel_monthly"]))
    if s["travel_enabled"]:
        doc.row("Fahrtstrecke / Kilometerpreis", s["travel_km"] + " km einfach / " + euro(s["travel_rate"]) + " je km (Hin- und Rückfahrt)")
        doc.add("Die Fahrtkosten werden nach den vereinbarten AGB bzw. individuellen Vereinbarungen abgerechnet und abgeglichen.")
    doc.row("Monatlicher Gesamtbetrag", euro(s["total"]))
    doc.row("Zahlungsweise", s["payment"])
    doc.add("Monatsbeiträge im Voraus bis zum 7. Kalendertag, sofern individuell nichts Abweichendes vereinbart ist.")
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
    if s["mode"] == "documentation":
        doc.add("Die beigefügte AGB-Fassung wird nur insoweit als Vertragsgrundlage bestätigt, wie sie bereits wirksam vereinbart wurde. Neue Bedingungen werden durch die bloße schriftliche Dokumentation nicht rückwirkend eingeführt.")
    else:
        doc.add("Die bezeichnete AGB-Fassung ist Bestandteil dieser Vereinbarung.")
    doc.add("Individuelle Vereinbarungen haben Vorrang. Die Widerrufsunterlagen sind gesondert beigefügt. Anliegen und Beschwerden können an die oben angegebenen Kontaktdaten gerichtet werden.")
    # Dedicated signature page: identical preview/final rectangles even for a
    # long individual agreement or differently sized address lines.
    doc.page("Vertragsabschluss")
    doc.add("Die Parteien bestätigen die vorstehenden Angaben und Vereinbarungen. Die Vertragsunterlagen, die bezeichneten AGB sowie die erforderlichen Verbraucher- und Widerrufsinformationen wurden vor der Unterzeichnung zur Verfügung gestellt.")
    if s["mode"] == "documentation":
        doc.add("Diese Urkunde dokumentiert den bestehenden Vertrag. Sie begründet allein durch die schriftliche Bestätigung keinen neuen Vertragsbeginn und verkürzt keine bestehenden Rechte.")
    if s["early_start"]:
        doc.add("Ausdrückliches Verlangen des Verbrauchers: Ich verlange, dass der Musikunterricht vor Ablauf der Widerrufsfrist beginnt. Mir ist bekannt, dass bei einem Widerruf unter den gesetzlichen Voraussetzungen Wertersatz für bereits erbrachte Leistungen anfallen kann und das Widerrufsrecht bei vollständiger Vertragserfüllung unter den gesetzlichen Voraussetzungen erlischt.")
    doc.add("Der Vertragspartner " + ("stimmt der Bereitstellung der Vertragsausfertigung und ihrer Anlagen auf einem dauerhaften elektronischen Datenträger zu." if s["digital"] else "erhält die Vertragsausfertigung und ihre Anlagen auf Papier."))
    doc.row("Ort und Datum der Unterzeichnung", s["place"] + ", " + german_date(s["signature_date"]))
    if doc.y < 398:
        raise ValueError("Unterschriftsseite zu lang")
    for role, name in (("customer", s["signer"]["name"]), ("teacher", s["teacher_name"])):
        x, y, w, h = SIGNATURES[role]
        doc.c.setFillColor(INK)
        doc.c.setFont("Helvetica-Bold", 10)
        label = "Vertragspartner" if role == "customer" else "Musiklehrer"
        doc.c.drawString(x, y + h + 13, label + ": " + name[:80])
        doc.c.setStrokeColor(LINE)
        doc.c.rect(x, y, w, h)
        if signatures:
            doc.c.drawImage(ImageReader(BytesIO(signatures[role])), x + 1, y + 1, w - 2, h - 2,
                            preserveAspectRatio=True, anchor="c", mask="auto")
    return doc.finish()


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
