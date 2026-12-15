"""One-time, explicitly invoked replacement of the current MUSart AGB.
Run through Django manage.py shell, not as a migration or at startup.
The source is the approved Obsidian V4, verbatim.
"""
import hashlib
import re
import subprocess
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

from django.conf import settings
from django.db import transaction
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether,
)
from apps.core.models import Studio, StudioContractTerms

STUDIO_ID = "e9f169a2-f9d9-408a-8648-eb6075fc729c"
VERSION = "V4 – 16.12.2026"
SOURCE_SHA256 = "87a448ca1bca79e32932ac815b8f0bf6668ecad25befb209a4b8e0ebfee70831"
SOURCE = "---\nErstellt: 2026-12-16 00:02\nModifiziert: 2026-12-16 00:02\n---\n\n## Allgemeine Geschäftsbedingungen\n\n**MUSart – Musikunterricht Sartori**\n\n**Fassung V4 – Stand: 16.12.2026**\n\n### § 1 – Geltungsbereich und Vertragspartner\n\nDiese Allgemeinen Geschäftsbedingungen gelten für den Musikunterricht von MUSart – Musikunterricht Sartori, nachfolgend „Musiklehrer“ genannt. Sie regeln die vertraglichen Beziehungen zwischen dem Musiklehrer und dem jeweiligen Vertragspartner für regelmäßigen Musikunterricht, flexible buchbare Einzelstunden und Probeunterricht.\n\nBei minderjährigen Schülern wird der Unterrichtsvertrag durch einen gesetzlichen Vertreter abgeschlossen. Dieser übernimmt die vertraglichen Zahlungsverpflichtungen. Individuell getroffene Vereinbarungen haben Vorrang vor diesen Allgemeinen Geschäftsbedingungen.\n\n### § 2 – Anmeldung und Vertragsabschluss\n\nDie Anmeldung zum Musikunterricht erfolgt nach persönlicher Absprache. Anfragen über die Website, telefonisch oder per E-Mail stellen zunächst keine verbindliche Unterrichtsbuchung dar. Der regelmäßige Unterricht beginnt zum im individuellen Unterrichtsvertrag vereinbarten Unterrichtsbeginn.\n\nIm Unterrichtsvertrag werden insbesondere das Unterrichtsfach, die Dauer der Unterrichtseinheiten, der regelmäßige Unterrichtstermin, der Unterrichtsort, der Monatsbeitrag und der Unterrichtsbeginn festgelegt. Der Vertragsabschluss kann auch elektronisch erfolgen. Beide Vertragsparteien erhalten eine Ausfertigung des vereinbarten Vertrags.\n\n### § 3 – Unterrichtsform und Unterrichtsort\n\nMUSart bietet individuellen Musikunterricht für Kinder, Jugendliche und Erwachsene an. Der Unterricht findet grundsätzlich beim Schüler zu Hause am vereinbarten Unterrichtsort statt. Für den Unterricht sollten ein geeignetes Instrument sowie eine möglichst störungsfreie Umgebung zur Verfügung stehen. Besondere Anforderungen werden individuell besprochen.\n\nÄnderungen des Unterrichtsortes oder des regelmäßig vereinbarten Unterrichtstermins erfolgen nach gegenseitiger Absprache. Online-Unterricht kann im Einzelfall einvernehmlich also Alternative vereinbart werden.\n\n### § 4 – Unterrichtsumfang und Unterrichtsjahr\n\nBeim regelmäßigen Musikunterricht wird ein fester wöchentlicher Unterrichtstermin vereinbart, der ausschließlich für den jeweiligen Schüler reserviert bleibt. Der vertraglich vereinbarte Unterrichtsumfang beträgt **44 Unterrichtseinheiten pro Kalenderjahr (1. January bis 31. Dezember)**. Eine Unterrichtseinheit dauert entsprechend der Vereinbarung 30, 45 oder 60 Minuten.\n\nDas Unterrichtsjahr entspricht dem Kalenderjahr und stellt keine Mindestvertragslaufzeit dar. Die Anzahl der Unterrichtseinheiten kann in einzelnen Kalendermonaten unterschiedlich ausfallen. Die gleichbleibenden Monatsbeiträge berücksichtigen diese Schwankungen bereits.\n\n**Bei einem Unterrichtsbeginn oder Vertragsende innerhalb des Kalenderjahres wird der Unterrichtsanspruch anteilig berechnet.** Grundlage hierfür sind 44 Unterrichtseinheiten, verteilt auf zwölf Kalendermonate. Bei angebrochenen Kalendermonaten erfolgt die Berechnung anteilig anhand der Anzahl der Vertragstage im Verhältnis zur Gesamtzahl der Kalendertage des jeweiligen Monats. Das Gesamtergebnis wird kaufmännisch auf volle Unterrichtseinheiten gerundet. Bruchteile under 0,5 werden abgerundet, Bruchteile ab 0,5 werden aufgerundet.\n\nZum End jedes Kalenderjahres erfolgt ein Abgleich des vereinbarten Unterrichtsumfangs mit den tatsächlich erteilten und nach diesen AGB anrechenbaren Unterrichtseinheiten. Nicht erfüllte Unterrichtsansprüche werden durch Ersatzunterricht oder eine entsprechende Gutschrift beziehungsweise Erstattung ausgeglichen.\n\n### § 5 – Schulferien, Feiertage und unterrichtsfreie Zeiten\n\nDer Musikunterricht findet grundsätzlich ganzjährig statt, auch während der Schulferien des Landes Brandenburg und an gesetzlichen Feiertagen. Ausgenommen sind in der Regel die Weihnachts-, Osterund Pfingstfeiertage sowie individuell angekündigte unterrichtsfreie Zeiten des Musiklehrers. Weitere unterrichtsfreie Zeiten werden möglichst frühzeitig bekannt gegeben und bei der Jahresplanung berücksichtigt.\n\nUnabhängig von Ferien, Feiertagen und geplanten Unterrichtspausen bleibt der vereinbarte Unterrichtsumfang von 44 Unterrichtseinheiten pro vollständigem Kalenderjahr bestehen. Unterrichtsfreie Zeiten werden bei der Jahresplanung berücksichtigt. Die Berechnung des anteiligen Unterrichtsanspruchs richtet sich nach § 4 dieser Allgemeinen Geschäftsbedingungen.\n\n### § 6 – Fehlzeiten und Unterrichtsausfall durch den Schüler\n\nDer regelmäßig vereinbarte Unterrichtstermin wird ausschließlich für den jeweiligen Schüler reserviert. Eine kurzfristige anderweitige Vergabe dieses Termins ist in der Regel nicht möglich. Kann der Schüler den vereinbarten Unterricht aus persönlichen Gründen, insbesondere wegen Krankheit, Urlaub oder anderer Verpflichtungen, nicht wahrnehmen, bleibt die Verpflichtung zur Zahlung des monatlichen Unterrichtsbeitrags grundsätzlich bestehen.\n\nDie vom Musiklehrer ordnungsgemäß angebotene Unterrichtseinheit wird in diesem Fall auf das vereinbarte Jahreskontingent angerechnet, soweit die gesetzlichen Voraussetzungen für den Vergütungsanspruch vorliegen. Ein Anspruch auf Nachholung der versäumten Unterrichtseinheit besteht grundsätzlich nicht. Ersparte Aufwendungen und Einnahmen aus einer anderweitigen Verwendung der frei gewordenen Unterrichtszeit werden nach den gesetzlichen Bestimmungen angerechnet.\n\nSchüler beziehungsweise deren Erziehungsberechtigte werden gebeten, eine Verhinderung möglichst frühzeitig mitzuteilen. Sofern es die Unterrichtsplanung ermöglicht, können freiwillig Ersatztermine vereinbart werden. Hieraus entsteht kein grundsätzlicher Anspruch auf weitere Nachholstunden.\n\n#### Krankheit und Infektionsschutz\n\nSchüler beziehungsweise deren Erziehungsberechtigte sind verpflichtet, den Musiklehrer bei einer akuten Erkrankung, insbesondere bei einer bestehenden oder vermuteten Ansteckungsgefahr, unverzüglich und vor Beginn des Unterrichts über die krankheitsbedingte Verhinderung zu informieren.\n\nDa der Musiklehrer im Rahmen des Hausunterrichts täglich verschiedene Haushalte aufsucht, dient diese Mitteilung sowohl dem Schutz seiner Gesundheit als auch der Vermeidung einer Weiterverbreitung von Infektionen auf andere Schüler und deren Familien.\n\nBei bestehender Ansteckungsgefahr findet kein Präsenzunterricht statt. Die Angabe einer konkreten medizinischen Diagnose ist nicht erforderlich. Die bestehenden Regelungen zur Vergütung und Anrechnung ausgefallener Unterrichtseinheiten bleiben unberührt.\n\n#### Längerfristige Erkrankung des Schülers\n\nAuch bei längerer krankheitsbedingter Verhinderung bleibt der vereinbarte Unterrichtsplatz grundsätzlich reserviert und die Zahlungspflicht bestehen, soweit dies gesetzlich zulässig ist. Bei längerfristigen, nachgewiesenen Erkrankungen können die Vertragsparteien im gegenseitigen Einvernehmen eine vorübergehende Unterrichtspause, eine Beitragsermäßigung oder eine andere individuelle Lösung vereinbaren. Ein automatischer Anspruch auf eine solche Sondervereinbarung entsteht dadurch nicht. Gesetzliche Rechte bleiben unberührt.\n\n### § 7 – Unterrichtsausfall durch den Musiklehrer\n\nKann der Musiklehrer einen vereinbarten Unterrichtstermin wegen Krankheit oder aus anderen Gründen nicht wahrnehmen, wird die ausgefallene Unterrichtseinheit nicht auf das vereinbarte Jahreskontingent angerechnet. Der ausgefallene Unterricht wird nach Möglichkeit zu einem gemeinsam vereinbarten Ersatztermin nachgeholt. Kann der Unterricht nicht nachgeholt werden, erfolgt eine entsprechende Gutschrift oder anteilige Erstattung des Unterrichtsentgelts.\n\nBei einer längerfristigen Erkrankung des Musiklehrers werden die Vertragsparteien über die voraussichtliche Unterrichtspause informiert. Für Unterrichtsleistungen, die endgültig nicht erbracht oder nachgeholt werden können, besteht keine Zahlungspflicht. Bereits geleistete Zahlungen werden entsprechend berücksichtigt. Gesetzliche Rechte bleiben unberührt.\n\n### § 8 – Unterrichtsentgelte und Zahlungsbedingungen\n\nFür den regelmäßigen Einzelunterricht gelten folgende monatliche Unterrichtsbeiträge:\n\n| Unterrichtsdauer | Monatsbeitrag |\n| ---------------- | ------------- |\n| 30 Minuten       | **95 €**      |\n| 45 Minuten       | **135 €**     |\n| 60 Minuten       | **175 €**     |\n\nDie Beiträge beruhen auf 44 Unterrichtseinheiten pro vollständigem Kalenderjahr und werden in zwölf gleichbleibenden monatlichen Beiträgen entrichtet. Der monatliche Unterrichtsbeitrag ist jeweils im Voraus für den laufenden Kalendermonat, spätestens jedoch bis zum **7. Kalendertag des Monats**, zu zahlen.\n\nDie Zahlung kann nach Vereinbarung per Banküberweisung, PayPal, Wero oder in bar erfolgen. Bei Barzahlung erfolgt die Übergabe möglichst während eines Unterrichtstermins zu Monatsbeginn. Individuelle Abweichungen von der Zahlungsfrist können vereinbart werden.\n\nDie Höhe des Monatsbeitrags bleibt unabhängig davon gleich, ob in einem Kalendermonat drei, vier oder fünf Unterrichtstermine stattfinden. Individuell vereinbarte Ermäßigungen werden gesondert festgehalten. Änderungen bestehender Unterrichtsentgelte bedürfen einer wirksamen vertraglichen Vereinbarung.\n\nGruppenunterricht\n\nBei gemeinsam stattfindendem Gruppenunterricht mit zwei bis drei Teilnehmern beträgt der monatliche Unterrichtsbeitrag 75,00 € pro Person bei einer Unterrichtsdauer von 45 Minuten und einem Jahreskontingent von 44 gemeinsamen Unterrichtseinheiten. Die übrigen Bestimmungen für den regelmäßigen Unterricht gelten entsprechend. Dieser Tarif gilt ausschließlich für gemeinsam stattfindenden Unterricht und nicht für getrennt erteilte Einzelstunden.\n\n### § 9 – Vertragslaufzeit und Kündigung\n\nDer regelmäßige Unterrichtsvertrag wird auf unbestimmte Zeit geschlossen. Eine Mindestvertragslaufzeit besteht nicht. **Beide Vertragsparteien können den Unterrichtsvertrag mit einer First von drei Monaten zum End eines Kalendermonats ordentlich kündigen.**\n\nDie Kündigung kann in Textform, beispielsweise per E-Mail oder über eine hierfür bereitgestellte Kündigungsmöglichkeit auf der Website, erfolgen. Maßgeblich für die Einhaltung der Kündigungsfrist ist der Zugang der Kündigung. Der Eingang einer Kündigung und das daraus folgende Vertragsende werden dem Vertragspartner bestätigt.\n\nBis zum Vertragsende bleiben die vereinbarten Unterrichtsund Zahlungspflichten bestehen. Das Recht zur außerordentlichen Kündigung aus wichtigem Grund sowie sonstige zwingende gesetzliche Kündigungsrechte bleiben unberührt. Eine vorzeitige Vertragsbeendigung im gegenseitigen Einvernehmen ist jederzeit möglich.\n\n### § 10 – Abrechnung bei Vertragsbeendigung\n\nBei Beendigung des Unterrichtsvertrags wird der bis zum Vertragsende geschuldete Unterrichtsumfang für das betreffende Kalenderjahr gemäß § 4 dieser Allgemeinen Geschäftsbedingungen anteilig ermittelt. Bereits erteilte sowie nach diesen AGB berechtigt angerechnete Unterrichtseinheiten werden berücksichtigt. Die vereinbarten monatlichen Unterrichtsbeiträge sind bis zum Vertragsende zu entrichten.\n\nHat der Musiklehrer den anteilig geschuldeten Unterrichtsumfang nicht vollständig erfüllt, werden die fehlenden Unterrichtseinheiten nach Vereinbarung nachgeholt oder anteilig erstattet. Die anteilige Erstattung richtet sich nach dem vereinbarten Jahresentgelt und dem Jahresumfang von 44 Unterrichtseinheiten. Eine zusätzliche Berechnung von Unterrichtseinheiten, die über den zeitanteilig geschuldeten Umfang hinaus bereits erteilt wurden, erfolgt nicht. Bereits geleistete Zahlungen und bestehende Guthaben werden bei der Schlussabrechnung berücksichtigt.\n\nSofern Anfahrtskosten vereinbart wurden, erfolgt bei Vertragsbeendigung ein abschließender Abgleich zwischen den bereits berechneten Fahrtkostenpauschalen und den tatsächlich angefallenen, abrechenbaren Fahrtkosten. Bereits vorgenommene Fahrtkostenausgleiche werden berücksichtigt. Ein verbleibendes Guthaben wird erstattet oder mit offenen Forderungen verrechnet. Eine verbleibende Nachzahlung wird in der Schlussrechnung gesondert ausgewiesen.\n\n### § 11 – Flexible buchbare Einzelstunden\n\nNeben dem regelmäßigen Musikunterricht können einzelne Unterrichtstermine ohne laufenden Unterrichtsvertrag gebucht werden. Die Terminvereinbarung erfolgt individuell nach Verfügbarkeit. Ein Anspruch auf einen dauerhaft reservierten Unterrichtstermin besteht dabei nicht.\n\nFür flexible buchbare Einzelstunden gelten folgende Entgelte:\n\n| Unterrichtsdauer | Preis je Termin |\n| ---------------- | --------------- |\n| 30 Minuten       | **35 €**        |\n| 45 Minuten       | **50 €**        |\n| 60 Minuten       | **65 €**        |\n\n#### Terminabsagen\n\nVereinbarte Einzelstunden können bis spätestens **72 Stunden vor dem vereinbarten Unterrichtsbeginn** kostenfrei abgesagt werden. Bei einer späteren Absage oder bei Nichterscheinen des Schülers bleibt der vereinbarte Vergütungsanspruch grundsätzlich bestehen, soweit die gesetzlichen Voraussetzungen hierfür vorliegen. Ersparte Aufwendungen und Einnahmen aus einer anderweitigen Verwendung der Unterrichtszeit werden nach den gesetzlichen Bestimmungen angerechnet.\n\nKann der Musiklehrer den Termin nicht wahrnehmen, wird ein Ersatztermin angeboten oder ein bereits gezahltes Entgelt vollständig erstattet. Die Bezahlung erfolgt je gebuchter Unterrichtseinheit nach individueller Vereinbarung.\n\n### § 12 – Probeunterricht\n\nMUSart bietet einen einmaligen Probeunterricht von 30 Minuten zum Preis von **20 €** an. Der Probeunterricht dient dem gegenseitigen Kennenlernen, dem Ausprobieren des Instruments sowie der Besprechung der musikalischen Interessen und Unterrichtsmöglichkeiten. Die Teilnahme am Probeunterricht verpflichtet nicht zum Abschluss eines regelmäßigen Unterrichtsvertrags.\n\nWird im Anschluss ein Vertrag über regelmäßigen Musikunterricht abgeschlossen, werden die für den Probeunterricht gezahlten **20 € vollständig auf den ersten Monatsbeitrag angerechnet.** Die Terminvereinbarung erfolgt nach Verfügbarkeit.\n\n### § 13 – Anfahrtskosten und Unterrichtsmaterial\n\n#### Anfahrtskosten\n\nInnerhalb von Zeuthen fallen keine zusätzlichen Anfahrtskosten an. Für Unterricht an Orten außerhalb Zeuthens werden Fahrtkosten in Höhe von **0,30 € pro gefahrenem Kilometer** berechnet. Grundlage der Berechnung ist die vereinbarte einfache Fahrtstrecke zum Unterrichtsort, die für die Hinund Rückfahrt doppelt berücksichtigt wird. Die maßgebliche Fahrtstrecke und die daraus entstehenden Kosten werden vor Vertragsabschluss individuell vereinbart.\n\n**Monatliche Fahrtkostenpauschale**\n\nBeim regelmäßigen Musikunterricht werden die Fahrtkosten in Form einer gleichbleibenden monatlichen Pauschale berechnet. Grundlage hierfür sind die vereinbarten Kosten einer Hinund Rückfahrt, multipliziert mit 44 Unterrichtseinheiten und verteilt auf zwölf Kalendermonate. Die Fahrtkostenpauschale wird zusätzlich zum monatlichen Unterrichtsbeitrag berechnet und in der Abrechnung gesondert ausgewiesen.\n\n**Gemeinsamer Unterrichtsort**\n\nWerden mehrere Schüler im Rahmen desselben Unterrichtsbesuchs am gleichen Unterrichtsort unterrichtet, werden die Fahrtkosten nur einmal berechnet. Die Zuordnung der Fahrtkosten zu einem Vertragspartner erfolgt nach vorheriger Vereinbarung.\n\n**Jährlicher Fahrtkostenausgleich**\n\nZum End eines Kalenderjahres werden die berechneten Fahrtkostenpauschalen mit den tatsächlich angefallenen, abrechenbaren Fahrtkosten abgeglichen. Nicht erfolgte Fahrten werden nicht berechnet. Bereits vorgenommene Fahrtkostenausgleiche werden berücksichtigt.\n\nEin sich daraus ergebendes Guthaben oder eine Nachzahlung wird im January des folgenden Kalenderjahres gesondert abgerechnet. Bei einer Vertragsbeendigung innerhalb des Kalenderjahres erfolgt der Ausgleich im Rahmen der Schlussabrechnung gemäß § 10.\n\nBei flexible buchbaren Einzelstunden werden die tatsächlich anfallenden Fahrtkosten zusätzlich zum vereinbarten Unterrichtsentgelt berechnet.\n\n#### Unterrichtsmaterial\n\nLehrbücher, Noten und weiteres benötigtes Unterrichtsmaterial sind grundsätzlich nicht im Unterrichtsentgelt enthalten, sofern nichts anderes vereinbart wurde. Notwendige Anschaffungen werden zuvor gemeinsam besprochen.\n\n### § 14 – Unterricht mit minderjährigen Schülern\n\nBei minderjährigen Schülern sorgen die gesetzlichen Vertreter dafür, dass der Schüler zum vereinbarten Unterrichtsbeginn am Unterrichtsort anwesend und auf den Unterricht vorbereitet ist. Die Aufsicht durch den Musiklehrer beschränkt sich auf den Verantwortungsbereich, der sich aus der vereinbarten Unterrichtstätigkeit ergibt. Außerhalb der Unterrichtszeit liegt die Aufsicht bei den gesetzlichen Vertretern. Bei jüngeren Kindern oder besonderen Betreuungsbedürfnissen werden die erforderlichen Rahmenbedingungen vor Unterrichtsbeginn gemeinsam vereinbart.\n\n### § 15 – Haftung\n\nDer Musiklehrer haftet uneingeschränkt bei vorsätzlich oder grob fahrlässig verursachten Schäden. Bei einfacher Fahrlässigkeit haftet der Musiklehrer uneingeschränkt für Schäden aus der Verletzung des Lebens, des Körpers oder der Gesundheit. Bei der einfach fahrlässigen Verletzung wesentlicher Vertragspflichten ist die Haftung auf den vertragstypischen, vorhersehbaren Schaden begrenzt. Die Haftung nach zwingenden gesetzlichen Vorschriften bleibt unberührt.\n\n### § 16 – Datenschutz und Vertragsunterlagen\n\nPersonenbezogene Daten werden ausschließlich im Rahmen der geltenden Datenschutzvorschriften verarbeitet. Die Verarbeitung erfolgt insbesondere zur Organisation und Durchführung des Unterrichts, zur Kommunikation, Vertragsverwaltung und Abrechnung. Weitere Informationen zur Verarbeitung personenbezogener Daten enthält die Datenschutzerklärung auf musart.de.\n\nDer Unterrichtsvertrag kann elektronisch abgeschlossen und unterzeichnet werden. Die Vertragsparteien erhalten die vollständigen Vertragsunterlagen in der vereinbarten Form. Bei einem außerhalb von Geschäftsräumen geschlossenen Vertrag oder einem Fernabsatzvertrag werden die gesetzlich erforderlichen Informationen und, soweit ein Widerrufsrecht besteht, eine gesonderte Widerrufsbelehrung sowie ein Muster-Widerrufsformular bereitgestellt. Ein ausdrückliches Verlangen, mit dem Unterricht bereits vor Ablauf einer bestehenden Widerrufsfrist zu beginnen, wird gegebenenfalls gesondert dokumentiert.\n\n### § 17 – Schlussbestimmungen\n\nÄnderungen und Ergänzungen des Unterrichtsvertrags können einvernehmlich in Textform dokumentiert werden. Individuelle Vereinbarungen bleiben hiervon unberührt. Sollte eine Bestimmung dieser Allgemeinen Geschäftsbedingungen unwirksam sein oder werden, gelten an ihrer Stelle die gesetzlichen Vorschriften. Die Wirksamkeit der übrigen Bestimmungen bleibt unberührt. Es gilt deutsches Recht under Beachtung zwingender gesetzlicher Verbraucherschutzvorschriften."

INK = colors.HexColor("#172237")
RED = colors.HexColor("#C60000")
LINE = colors.HexColor("#DDE4ED")
MUTED = colors.HexColor("#657083")
WIDTH, HEIGHT = A4
MARGIN = 46

def markup(value):
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escape(value))

def plain(value):
    return re.sub(r"\s+", " ", value.replace("**", "")).strip()

def render_pdf(source):
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=A4, leftMargin=MARGIN, rightMargin=MARGIN,
        topMargin=94, bottomMargin=53, title="MUSart – Allgemeine Geschäftsbedingungen V4",
        author="MUSart – Musikunterricht Sartori",
    )
    body = ParagraphStyle("AGBBody", fontName="Helvetica", fontSize=10.4,
                          leading=13.1, textColor=INK, spaceAfter=5,
                          allowWidows=0, allowOrphans=0, alignment=TA_LEFT)
    heading = ParagraphStyle("AGBSection", parent=body, fontName="Helvetica-Bold",
                             fontSize=12, leading=15, spaceBefore=8, spaceAfter=5,
                             keepWithNext=False)
    sub = ParagraphStyle("AGBSub", parent=body, fontName="Helvetica-Bold",
                         fontSize=10.8, leading=14, spaceBefore=6, spaceAfter=5,
                         keepWithNext=False)
    title = ParagraphStyle("AGBTitle", parent=heading, fontSize=20, leading=24,
                           spaceBefore=0, spaceAfter=8)
    table_body = ParagraphStyle("AGBTable", parent=body, spaceAfter=0)
    table_head = ParagraphStyle("AGBTableHead", parent=table_body, fontName="Helvetica-Bold")
    story = []
    expected = []
    pending = []

    def add_group(*items):
        story.append(KeepTogether([*pending, *items]))
        pending.clear()

    # Remove only Obsidian metadata. All visible text is reproduced unchanged.
    text = re.sub(r"\A---\n.*?\n---\n", "", source, count=1, flags=re.S)
    blocks = re.split(r"\n\s*\n", text.strip())
    for block in blocks:
        if block.startswith("|"):
            rows = []
            for line in block.splitlines():
                cells = [cell.strip() for cell in line.strip("|").split("|")]
                if all(re.fullmatch(r":?-+:?", cell) for cell in cells):
                    continue
                rows.append([Paragraph(markup(cell), table_head if not rows else table_body) for cell in cells])
                expected.append(plain(" ".join(cells)))
            if not rows or any(len(row) != 2 for row in rows):
                raise ValueError("Unexpected AGB table structure")
            table = Table(rows, colWidths=[(doc.width - 12) * .58, (doc.width - 12) * .42],
                          repeatRows=1, hAlign="LEFT")
            table.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F3F6FA")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("GRID", (0, 0), (-1, -1), .5, LINE),
                ("LEFTPADDING", (0, 0), (-1, -1), 9),
                ("RIGHTPADDING", (0, 0), (-1, -1), 9),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]))
            add_group(table, Spacer(1, 8))
        elif block.startswith("## "):
            value = block[3:]
            pending.append(Paragraph(markup(value), title))
            expected.append(plain(value))
        elif block.startswith("### "):
            value = block[4:]
            pending.append(Paragraph(markup(value), heading))
            expected.append(plain(value))
        elif block.startswith("#### "):
            value = block[5:]
            pending.append(Paragraph(markup(value), sub))
            expected.append(plain(value))
        elif (re.fullmatch(r"\*\*[^\n]+\*\*", block) and not block.startswith("**MUSart")
              and not block.startswith("**Fassung")) or block == "Gruppenunterricht":
            pending.append(Paragraph(markup(block), sub))
            expected.append(plain(block))
        else:
            add_group(Paragraph(markup(block), body))
            expected.append(plain(block))
    if pending:
        add_group()

    logo = Path(settings.BASE_DIR) / "assets" / "branding" / "musart-logo.png"
    if not logo.is_file():
        raise FileNotFoundError("Existing MUSart branding file not found; no replacement performed.")

    def page(canvas, document):
        canvas.saveState()
        canvas.setFillColor(INK)
        canvas.rect(23, HEIGHT - 25, WIDTH - 46, 5, fill=1, stroke=0)
        canvas.setFillColor(RED)
        canvas.rect(23, HEIGHT - 32, WIDTH - 46, 3, fill=1, stroke=0)
        canvas.drawImage(str(logo), MARGIN, HEIGHT - 82, width=158, height=39,
                         preserveAspectRatio=True, anchor="w", mask="auto")
        canvas.setFillColor(MUTED)
        canvas.setFont("Helvetica", 9)
        canvas.drawRightString(WIDTH - MARGIN, HEIGHT - 60, VERSION)
        canvas.setStrokeColor(LINE)
        canvas.line(MARGIN, HEIGHT - 87, WIDTH - MARGIN, HEIGHT - 87)
        canvas.line(MARGIN, 44, WIDTH - MARGIN, 44)
        canvas.drawString(MARGIN, 29, "MUSart – Musikunterricht Sartori  ·  musart.de")
        canvas.drawRightString(WIDTH - MARGIN, 29, f"Seite {document.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=page, onLaterPages=page)
    raw = buffer.getvalue()
    if not raw.startswith(b"%PDF-") or b"%%EOF" not in raw[-4096:] or len(raw) > 3 * 1024 * 1024:
        raise ValueError("Invalid AGB PDF or upload limit exceeded")
    # Verify every visible paragraph and table row against the generated PDF.
    extracted = subprocess.run(["pdftotext", "-layout", "-", "-"], input=raw,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True).stdout.decode("utf-8")
    extracted = plain(extracted)
    for value in expected:
        if value not in extracted:
            raise ValueError("PDF text verification failed: " + value[:120])
    return raw

def install():
    if hashlib.sha256(SOURCE.encode("utf-8")).hexdigest() != SOURCE_SHA256:
        raise ValueError("AGB source checksum mismatch; no replacement performed.")
    raw = render_pdf(SOURCE)
    checksum = hashlib.sha256(raw).hexdigest()
    with transaction.atomic():
        studio = Studio.objects.select_for_update().get(pk=STUDIO_ID)
        if "musart" not in studio.name.casefold():
            raise ValueError("Unexpected studio; no replacement performed.")
        terms = StudioContractTerms.objects.select_for_update().get(studio=studio)
        if terms.version == VERSION:
            print("AGB V4 already active:", terms.version, terms.sha256)
            return
        if not re.search(r"(?i)\bv\s*3\b|\bversion\s*3\b|\b12\.12\.2026\b|\b2026-12-12\b", terms.version) and terms.version.strip() != "3":
            raise ValueError("Expected AGB V3, found " + repr(terms.version) + "; no replacement performed.")
        if hashlib.sha256(bytes(terms.pdf)).hexdigest() != terms.sha256:
            raise ValueError("Existing AGB PDF checksum mismatch; no replacement performed.")
        previous = terms.version
        terms.version = VERSION
        terms.pdf = raw
        terms.sha256 = checksum
        terms.save(update_fields=["version", "pdf", "sha256", "updated_at"])
    print("MUSart AGB:", previous, "->", VERSION)
    print("PDF SHA-256:", checksum, "| bytes:", len(raw))
    print("Existing signed contract archives unchanged.")

install()
