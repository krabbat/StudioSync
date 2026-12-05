"""Synthetic, relative-date teaching history; no production writes or media."""
from datetime import timedelta
from urllib.parse import quote

from .teaching_concept_serializers import empty_state, StateSerializer


def example_state(instruments, today, language="de"):
    state = empty_state()
    monday = today - timedelta(days=today.weekday())
    start = monday - timedelta(weeks=51)
    english = language == "en"
    def label(de, en):
        return en if english else de
    def date(week):
        return (start + timedelta(weeks=week)).isoformat()
    def event(week, kind, topics, domains, **extra):
        state["events"].append({"id": f"demo:event:{len(state['events'])}", "date": date(week),
                                "kind": kind, "topics": topics, "domains": domains, **extra})
    def stage(week, topic, status):
        state["statuses"][topic] = status
        event(week, "status", [topic], [topic.split(":")[0]], status=status)
    def block(key, de, en, description_de, description_en, topics, minutes=5):
        row = {"id": f"demo:block:{key}", "title": label(de, en),
               "instructions": label(description_de, description_en), "minutes": minutes, "topics": topics}
        state["blocks"].append(row)
        return row
    def run(row, week, rating, note=""):
        topics = row["topics"]
        event(week, "attempt", topics, list(dict.fromkeys(t.split(":")[0] for t in topics)),
              blockId=row["id"], title=row["title"], rating=rating, **({"note": note} if note else {}))

    # Topic status is independent of performance on individual attempts.
    milestones = {
        "reading:clefTreble": [(0,"introduced"),(5,"working"),(18,"secure")],
        "reading:clefBass": [(12,"introduced"),(19,"working"),(28,"difficulty"),(47,"difficulty")],
        "reading:ledger": [(29,"introduced"),(45,"working")],
        "reading:accidentals": [(15,"introduced"),(35,"secure")],
        "reading:sight": [(35,"introduced"),(50,"working")],
        "rhythm:pulse": [(0,"introduced"),(7,"working"),(16,"secure")],
        "rhythm:rhythmSense": [(1,"introduced"),(11,"working"),(30,"secure")],
        "rhythm:values": [(3,"introduced"),(12,"working"),(24,"secure")],
        "rhythm:metres": [(7,"introduced"),(20,"secure")],
        "rhythm:dotted": [(18,"introduced"),(25,"difficulty"),(37,"working"),(49,"difficulty")],
        "rhythm:syncopation": [(39,"introduced"),(51,"working")],
        "harmony:majorMinor": [(7,"introduced"),(24,"working"),(42,"secure")],
        "harmony:intervals": [(14,"introduced"),(31,"working")],
        "harmony:scales": [(10,"introduced"),(33,"working")],
        "harmony:fifths": [(44,"introduced")],
        "harmony:triads": [(20,"introduced"),(31,"working"),(48,"secure")],
        "harmony:inversions": [(43,"introduced"),(50,"working")],
        "ear:rhythmicEar": [(1,"introduced"),(12,"working"),(31,"secure")],
        "ear:melodicEar": [(3,"introduced"),(22,"working"),(45,"secure")],
        "ear:intervalEar": [(15,"introduced"),(29,"difficulty"),(46,"working")],
        "ear:harmonicEar": [(16,"introduced"),(33,"working")],
        "ear:memory": [(6,"introduced"),(26,"working")],
        "ear:selective": [(40,"introduced")],
        "improvisation:free": [(2,"introduced"),(24,"secure")],
        "improvisation:motifs": [(14,"introduced"),(38,"working")],
        "improvisation:melodicImpro": [(28,"introduced"),(46,"working")],
        "composition:ideas": [(6,"introduced"),(29,"secure")],
        "composition:writeMelody": [(12,"introduced"),(25,"working")],
        "composition:notation": [(21,"introduced"),(46,"working")],
        "composition:record": [(34,"introduced")],
        "repertoire:pieces": [(2,"introduced"),(22,"working")],
        "repertoire:review": [(17,"introduced"),(44,"working")],
        "projects:projectPiece": [(12,"introduced"),(36,"secure")],
        "projects:projectRecording": [(35,"introduced"),(49,"working")],
        "projects:projectTheme": [(42,"introduced")],
    }
    for topic, steps in milestones.items():
        for week, status in steps:
            stage(week, topic, status)
    # Use the same qualified technique IDs as the real pupil workspace.
    instruments = list(dict.fromkeys(i for i in instruments if isinstance(i, str) and i))
    technique = []
    for instrument in instruments or [""]:
        suffix = "@" + quote(instrument, safe="~!*'()-._") if instrument else ""
        for key, steps in {
            "posture": [(0,"introduced"),(12,"working"),(28,"secure")],
            "coordination": [(4,"introduced"),(18,"working"),(30,"difficulty"),(48,"difficulty")],
            "articulation": [(9,"introduced"),(32,"working")],
            "expression": [(26,"introduced"),(49,"working")],
        }.items():
            stage_steps = [(w, st) for w, st in steps]
            for week, status in stage_steps:
                stage(week, "technique:" + key + suffix, status)
        technique.append(block(f"technique-{len(technique)}", "Koordination" + (f" · {instrument}" if instrument else ""),
            "Coordination" + (f" · {instrument}" if instrument else ""),
            "Zwei Bewegungsabläufe langsam kombinieren; Tempo erst bei sicherer Ausführung steigern.",
            "Combine two movement patterns slowly; increase tempo only when secure.", ["technique:coordination"+suffix]))
    rhythm = block("rhythm", "Rhythmus-Echo", "Rhythm echo", "Rhythmus vorspielen und ohne Hilfe nachklatschen.",
                   "Play a rhythm and clap it back without help.", ["ear:rhythmicEar","rhythm:rhythmSense"])
    melody = block("melody", "Melodisches Gedächtnis", "Melodic memory", "Drei bis fünf Töne hören und nachspielen.",
                   "Listen to three to five notes and play them back.", ["ear:melodicEar","ear:memory"])
    interval = block("interval", "Intervalle hören", "Recognise intervals", "Prime, Sekunde und Terz unterscheiden.",
                     "Distinguish unison, second and third.", ["ear:intervalEar","harmony:intervals"])
    chords = block("chords", "Dur oder Moll?", "Major or minor?", "Vorgespielte Akkorde zuordnen.",
                   "Identify played chords.", ["ear:harmonicEar","harmony:majorMinor"])
    bass = block("bass", "Noten im Bassschlüssel", "Bass clef notes", "Noten in wechselnden Lagen lesen.",
                 "Read notes in varying positions.", ["reading:clefBass"])
    pulse = block("pulse", "Grundpuls ohne Klick", "Pulse without click", "Mit Metronom beginnen, dann ohne Klick fortsetzen.",
                  "Start with a metronome, then continue without it.", ["rhythm:pulse"])
    dotted = block("dotted", "Punktierte Rhythmen", "Dotted rhythms", "Punktierte Viertel und Achtel klatschen und spielen.",
                   "Clap and play dotted quarters and eighths.", ["rhythm:dotted"])
    triads = block("triads", "Dreiklänge bilden", "Build triads", "Dur- und Molldreiklänge von wechselnden Grundtönen bilden.",
                   "Build major and minor triads from different roots.", ["harmony:triads"])
    improv = block("improv", "Frage und Antwort", "Call and response", "Ein eigenes Motiv erfinden und beantworten.",
                   "Invent and answer a motif.", ["improvisation:motifs"])
    compose = block("compose", "Eine Melodie erfinden", "Invent a melody", "Eine kurze eigene Melodie entwickeln und notieren.",
                    "Develop and notate a short original melody.", ["composition:ideas","composition:writeMelody"], 10)
    piece = block("piece", "Abschnitt selbstständig spielen", "Play a passage independently", "Kurzen Abschnitt wiederholen und zusammenhängend spielen.",
                  "Repeat a short passage and play it continuously.", ["repertoire:pieces"], 10)
    project = block("project", "Aufnahme vorbereiten", "Prepare recording", "Einen musikalischen Ablauf für eine Aufnahme festlegen.",
                    "Plan a musical sequence for a recording.", ["projects:projectRecording"], 10)

    sequences = [
        (rhythm, [1,5,10,16,24,31,40,46,48,50,51], [1,2,2,3,3,4,4,3,4,4,4]),
        (melody, [3,8,15,22,32,41,46,48,51], [1,2,2,3,3,3,4,3,4]),
        (interval, [15,19,25,29,35,42,46,48,49,51], [1,1,2,1,2,2,3,2,3,3]),
        (chords, [16,21,28,33,38,43,47,49,51], [1,2,2,3,2,3,3,4,3]),
        (bass, [12,16,23,28,34,41,46,49,51], [1,2,2,1,2,2,3,1,2]),
        (pulse, [0,4,7,10,16,25,36,47,50], [1,2,2,3,4,4,3,4,4]),
        (dotted, [18,22,25,31,37,43,49,51], [1,2,1,2,3,2,1,2]),
        (triads, [20,24,30,35,41,48,50], [1,2,2,3,3,4,4]),
        (improv, [14,19,26,34,38,45,50], [1,2,2,3,3,3,4]),
        (compose, [12,17,25,29,35,42,48,51], [1,2,3,3,4,3,3,4]),
        (project, [35,39,44,49,51], [1,2,2,3,3]),
    ]
    for row in technique:
        sequences.append((row, [4,10,18,24,30,37,44,48,51], [1,2,2,3,1,2,3,2,3]))
    for row, weeks, ratings in sequences:
        for week, rating in zip(weeks, ratings):
            note = label("Beim nächsten Mal ohne Hilfestellung wiederholen.", "Repeat without help next time.") if rating == 2 and week in (48,49,51) else ""
            run(row, week, rating, note)

    works = [
        ("repertoire", "Ode an die Freude", "Ode to Joy", [(2,"planned"),(3,"working"),(11,"done"),(45,"working"),(47,"done")]),
        ("repertoire", "Kleiner Walzer", "Little waltz", [(10,"planned"),(12,"working"),(23,"done")]),
        ("repertoire", "Abendlied", "Evening song", [(23,"planned"),(25,"working"),(33,"paused"),(43,"working")]),
        ("repertoire", "Ein neues Stück", "A new piece", [(50,"planned")]),
        ("improvisation", "Musikalischer Dialog", "Musical dialogue", [(14,"working"),(26,"done")]),
        ("improvisation", "Fünf Töne – viele Ideen", "Five notes, many ideas", [(33,"working"),(48,"done")]),
        ("composition", "Mein erstes Lied", "My first song", [(12,"planned"),(15,"working"),(29,"done")]),
        ("composition", "Regenmusik", "Rain music", [(39,"planned"),(41,"working")]),
        ("projects", "Ein kleines Vorspiel", "A small recital", [(20,"planned"),(25,"working"),(36,"done")]),
        ("projects", "Eigene Aufnahme", "My own recording", [(45,"planned"),(49,"working")]),
        ("projects", "Gemeinsam musizieren", "Play together", [(51,"planned")]),
    ]
    for idx, (domain, de, en, steps) in enumerate(works):
        item = {"id": f"demo:item:{idx}", "domain": domain, "title": label(de,en),
                "status": steps[-1][1], "note": label("Fiktiver Beispieldatensatz.", "Fictional example.")}
        state["items"].append(item)
        for week, status in steps:
            event(week, "item", [], [domain], title=item["title"], itemStatus=status, itemId=item["id"])

    # Repertoire-specific samples: concrete works, hierarchical parts, and actual play events.
    for index, composer, parts, plays in [
        (0, "Ludwig van Beethoven", [("A", "A", "1–8", "secure", None), ("B", "B", "9–16", "secure", None)], [(3,1,[]),(7,3,[]),(11,4,[]),(45,2,[]),(47,4,[]),(50,3,[])]),
        (1, "", [("A", "A", "1–16", "secure", None), ("B", "B", "17–32", "secure", None)], [(12,1,[]),(18,3,[]),(23,4,[]),(35,3,[])]),
        (2, "Robert Schumann", [("Anfang","Beginning","1–8","secure",None),("Mittelteil","Middle","9–16","working",None),("Schluss","Ending","17–24","difficulty",None)], [(25,1,[0]),(28,3,[0]),(43,2,[1]),(49,2,[2]),(51,3,[0,1])]),
    ]:
        item = state["items"][index]
        item["composer"] = composer
        item["parts"] = [{"id":f"{item['id']}:part:{n}", "title":label(de,en), "kind":"section", "bars":bars, "status":status, "note":""} for n,(de,en,bars,status,parent) in enumerate(parts)]
        for week,rating,selection in plays:
            part_ids=[item["parts"][n]["id"] for n in selection]
            event(week,"play",[],["repertoire"],itemId=item["id"],partIds=part_ids,title=item["title"]+(" · "+", ".join(item["parts"][n]["title"] for n in selection) if selection else ""),rating=rating)
    sonata={"id":"demo:item:sonata","domain":"repertoire","title":label("Sonatine C-Dur","Sonatina in C major"),"composer":"Muzio Clementi","status":"working","note":label("Fiktiver Beispieldatensatz.","Fictional example."),"parts":[]}
    for idx,(de,en,parent,bars,stage) in enumerate([
        ("I. Satz","I. Movement",None,"","working"),("Exposition","Exposition",0,"1–15","secure"),
        ("Durchführung","Development",0,"16–23","difficulty"),("Reprise","Recapitulation",0,"24–38","introduced"),
        ("II. Satz","II. Movement",None,"","open"),("III. Satz","III. Movement",None,"","open")
    ]):
        sonata["parts"].append({"id":f"demo:sonata:part:{idx}","title":label(de,en),"kind":"movement" if parent is None else "section","bars":bars,"status":stage,"note":"",**({"parentId":f"demo:sonata:part:{parent}"} if parent is not None else {})})
    state["items"].append(sonata)
    event(39,"item",[],["repertoire"],title=sonata["title"],itemStatus="working",itemId=sonata["id"])
    for week,part_idx,rating in [(40,1,1),(43,1,3),(46,1,4),(48,2,1),(50,2,2),(51,3,2)]:
        part=sonata["parts"][part_idx]
        event(week,"play",[],["repertoire"],title=sonata["title"]+" · "+part["title"],itemId=sonata["id"],partIds=[part["id"]],rating=rating)
    # A song-form example using the same editable sections shown in the UI proposal.
    song = {"id":"demo:item:song","domain":"repertoire","title":"Earth Song","composer":"Michael Jackson",
            "instrument":instruments[0] if instruments else "", "status":"working",
            "note":label("Fiktive Erarbeitung und beispielhafte Taktangaben; keine tatsächliche Schülerleistung.",
                         "Fictional practice history and illustrative bar references; not actual student performance."),"parts":[]}
    for idx,(de,en,bars,stage) in enumerate([
        ("Intro","Intro","1–8","secure"),("Strophe 1","Verse 1","9–24","secure"),
        ("Refrain","Chorus","25–40","working"),("Bridge","Bridge","41–48","difficulty"),
        ("Schlussteil","Ending","49–64","open")
    ]):
        song["parts"].append({"id":f"demo:song:part:{idx}","title":label(de,en),"kind":"section","bars":bars,"status":stage,"note":""})
    state["items"].append(song)
    event(39,"item",[],["repertoire"],itemId=song["id"],title=song["title"],itemStatus="working")
    for idx, stages in enumerate([[(39,"introduced"),(42,"working"),(44,"secure")],
                                  [(41,"introduced"),(45,"working"),(47,"secure")],
                                  [(45,"introduced"),(49,"working")],
                                  [(48,"introduced"),(51,"difficulty")]]):
        part = song["parts"][idx]
        for week,status in stages:
            event(week,"part",[],["repertoire"],itemId=song["id"],partIds=[part["id"]],
                  title=song["title"]+" · "+part["title"],status=status)
    for week,selection,rating in [(39,[0],1),(41,[0],2),(44,[0],4),(45,[1],2),(47,[1],4),(49,[2],2),(50,[2],3),(51,[3],1),(51,[0,1,2],3)]:
        selected = [song["parts"][n] for n in selection]
        event(week,"play",[],["repertoire"],itemId=song["id"],partIds=[p["id"] for p in selected],
              title=song["title"]+" · "+", ".join(p["title"] for p in selected),rating=rating)
    for key,title,composer,status,steps in [
        ("paused","River Flows in You","Yiruma","paused",[(27,"working"),(34,"paused")]),
        ("abandoned",label("Kleine Etüde","Little étude"),"","abandoned",[(14,"working"),(20,"abandoned")]),
        ("planned","I Just Can't Stop Loving You","Michael Jackson","planned",[(51,"planned")])
    ]:
        item={"id":f"demo:item:{key}","domain":"repertoire","title":title,"composer":composer,"status":status,"note":"","parts":[]}
        state["items"].append(item)
        for week,stage in steps:
            event(week,"item",[],["repertoire"],itemId=item["id"],title=title,itemStatus=stage)

    for idx, row in enumerate([bass,dotted,interval,triads,compose,project]):
        state["plan"].append({"id": f"demo:plan:{idx}", "title": row["title"], "topics": row["topics"],
                              "blockId": row["id"], "done": idx == 3})

    # Actual editable vector strokes, not linked to any real PDF or audio.
    def stroke(points, color="#333333", width=2, marker=False):
        return {"points": [{"x":x,"y":y} for x,y in points], "color": color, "width": width, "marker": marker}
    notes = []
    for x,y in [(100,66),(175,54),(250,42),(325,54),(400,66),(475,78)]:
        notes.append(stroke([(x-5,y),(x-8,y+5),(x,y+8),(x+8,y+3),(x+5,y-3),(x-5,y),(x+7,y),(x+7,y-42)]))
    notes.append(stroke([(238,26),(225,42),(229,65),(253,74),(276,62),(280,40),(260,26),(238,26)], "#c84b54", 3))
    state["drawings"]["composition:notation"] = {"paper":"staff","strokes":notes}
    state["drawings"]["ear:intervalEar"] = {"paper":"grid","strokes":[
        stroke([(60,180),(60,110),(145,110),(145,145),(225,145),(225,85),(310,85)],"#3765a0",4),
        stroke([(55,205),(310,205)],"#c84b54",3),
        stroke([(370,175),(390,195),(425,135)],"#318050",5),
    ]}
    state["events"].sort(key=lambda row: row["date"], reverse=True)
    validator = StateSerializer(data=state)
    validator.is_valid(raise_exception=True)
    return dict(validator.data)
