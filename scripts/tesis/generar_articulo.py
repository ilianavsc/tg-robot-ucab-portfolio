"""Genera el borrador del artículo IEEE (.docx) según la guía «Normas IEEE: el primer paso para publicar» (UCAB).
Uso: python3 -I generar_articulo.py <repo> <articulo_src.md> <salida.docx> [--correos "a@x, b@y"]
Las citas [@c2:N] toman el texto de la referencia N del Capítulo II (tesis/capitulo_2.md) y las citas
[@clave] toman la referencia del generador del Capítulo III (scripts/tesis/generar_capitulo_3.py).
"""
import sys, re, os
import docx
from docx.shared import Pt, Inches, Mm, Twips
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from lxml import etree

REPO, SRC, OUT = sys.argv[1:4]
CORREOS = sys.argv[sys.argv.index("--correos") + 1] if "--correos" in sys.argv else ""

# ---------- Referencias ----------
cap2 = open(os.path.join(REPO, "tesis/capitulo_2.md"), encoding="utf-8").read().split("# Bibliografía")[1]
REF_C2 = {int(n): t.strip() for n, t in re.findall(r"^\[(\d+)\] (.+)$", cap2, re.M)}
gen3 = open(os.path.join(REPO, "scripts/tesis/generar_capitulo_3.py"), encoding="utf-8").read()
REF_C3 = dict(re.findall(r'^ "(\w+)": "(.+)",$', gen3, re.M))

src = open(SRC, encoding="utf-8").read()
orden = []
def cita(m):
    k = m.group(1)
    if k.startswith("c2:"):
        assert int(k[3:]) in REF_C2, k
    else:
        assert k in REF_C3, k
    if k not in orden: orden.append(k)
    return "[%d]" % (orden.index(k) + 1)
src = re.sub(r"\[@([\w:]+)\]", cita, src)
def texto_ref(k): return REF_C2[int(k[3:])] if k.startswith("c2:") else REF_C3[k]

meta = dict(re.findall(r"^@(titulo|resumen|claves) (.+)$", src, re.M))
nres = len(meta["resumen"].split())
assert nres <= 300, nres
assert len([c for c in meta["claves"].split(",")]) <= 5

# ---------- Documento ----------
doc = docx.Document()
st = doc.styles["Normal"]
st.font.name = "Times New Roman"; st.font.size = Pt(9)
st.element.rPr.rFonts.set(qn("w:eastAsia"), "Times New Roman")
pf = st.paragraph_format
pf.space_before = Pt(0); pf.space_after = Pt(0); pf.line_spacing = 1.0

def estilo_titulo(nombre, nivel, tam, cursiva, centrado):
    s = doc.styles[nombre]
    s.font.name = "Times New Roman"; s.font.size = Pt(tam); s.font.bold = False; s.font.italic = cursiva
    s.font.color.rgb = None
    rpr = s.element.get_or_add_rPr()
    rpr.get_or_add_rFonts().set(qn("w:ascii"), "Times New Roman")
    rpr.get_or_add_rFonts().set(qn("w:hAnsi"), "Times New Roman")
    for t in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
        rpr.rFonts.attrib.pop(qn(t), None)
    c = rpr.find(qn("w:color"))
    if c is not None: rpr.remove(c)
    p = s.paragraph_format
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER if centrado else WD_ALIGN_PARAGRAPH.LEFT
    p.space_before = Pt(8 if nivel == 0 else 6); p.space_after = Pt(4 if nivel == 0 else 3)
    p.keep_with_next = True; p.first_line_indent = Pt(0)
estilo_titulo("Heading 1", 0, 10, False, True)
estilo_titulo("Heading 2", 1, 10, True, False)

sec = doc.sections[0]
sec.page_width = Inches(8.5); sec.page_height = Inches(11)
sec.top_margin = Mm(19); sec.bottom_margin = Mm(25.4); sec.left_margin = Mm(17.3); sec.right_margin = Mm(17.3)
sec.header_distance = Mm(12.7); sec.footer_distance = Mm(12.7)

def runs(p, texto, tam=None, base_cursiva=False, negrita=False):
    for parte in re.split(r"(\*[^*]+\*)", texto):
        if not parte: continue
        cur = base_cursiva
        if parte.startswith("*") and parte.endswith("*"): parte = parte[1:-1]; cur = not base_cursiva
        r = p.add_run(parte); r.italic = cur; r.bold = negrita
        if tam: r.font.size = Pt(tam)
    return p

def parrafo(texto="", tam=9, alin=WD_ALIGN_PARAGRAPH.JUSTIFY, sangria=True, antes=0, despues=0, cursiva=False, negrita=False):
    p = doc.add_paragraph()
    p.alignment = alin
    p.paragraph_format.first_line_indent = Pt(10) if sangria else Pt(0)
    p.paragraph_format.space_before = Pt(antes); p.paragraph_format.space_after = Pt(despues)
    runs(p, texto, tam, cursiva, negrita)
    return p

# Bloque de una columna: título, autoras, afiliación y correos
parrafo(meta["titulo"], 24, WD_ALIGN_PARAGRAPH.CENTER, False, 0, 12)
parrafo("Iliana Vanessa Semprun Cascitelli, Andrea Valentina Ferrer Pinto", 11, WD_ALIGN_PARAGRAPH.CENTER, False, 0, 2)
parrafo("Facultad de Ingeniería, Escuela de Telecomunicaciones, Universidad Católica Andrés Bello", 10, WD_ALIGN_PARAGRAPH.CENTER, False)
parrafo("Caracas, Venezuela", 10, WD_ALIGN_PARAGRAPH.CENTER, False)
ult = None
for c in [x.strip() for x in CORREOS.split(",") if x.strip()]:
    ult = parrafo(c, 9, WD_ALIGN_PARAGRAPH.CENTER, False)
if ult is None: ult = doc.paragraphs[-1]
ult.paragraph_format.space_after = Pt(14)
# Fin de la sección de una columna (salto continuo)
sp = etree.SubElement(ult._p.get_or_add_pPr(), qn("w:sectPr"))
sp.append(etree.fromstring('<w:pgSz xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" w:w="12240" w:h="15840"/>'))
sp.append(etree.fromstring('<w:pgMar xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" w:top="%d" w:right="%d" w:bottom="%d" w:left="%d" w:header="720" w:footer="720" w:gutter="0"/>' % (int(Mm(19).twips), int(Mm(17.3).twips), int(Mm(25.4).twips), int(Mm(17.3).twips))))
sp.append(etree.fromstring('<w:cols xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" w:space="720"/>'))
# Sección final: dos columnas, continua
fin = doc.element.body.find(qn("w:sectPr"))
t = etree.SubElement(fin, qn("w:type")); t.set(qn("w:val"), "continuous"); fin.insert(0, t)
cols = fin.find(qn("w:cols"))
if cols is None: cols = etree.SubElement(fin, qn("w:cols"))
cols.set(qn("w:num"), "2"); cols.set(qn("w:space"), str(int(Mm(4.22).twips)))

# Resumen y palabras clave (formato IEEE: rótulo en cursiva y negrita seguido de raya)
p = parrafo("", 9, sangria=True, despues=4)
r = p.add_run("Resumen—"); r.bold = True; r.italic = True
runs(p, meta["resumen"], 9, negrita=True)
p = parrafo("", 9, sangria=True, despues=6)
r = p.add_run("Palabras clave—"); r.bold = True; r.italic = True
runs(p, meta["claves"][0].upper() + meta["claves"][1:] + ".", 9, negrita=True)

ROM = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]
COL_TW = int((Inches(8.5).twips - 2 * Mm(17.3).twips - Mm(4.22).twips) / 2)
n1 = n2 = ntab = nfig = 0
marcadores = 0
def marcar(p, nombre):
    global marcadores
    marcadores += 1
    bs = etree.SubElement(p._p, qn("w:bookmarkStart")); bs.set(qn("w:id"), str(700 + marcadores)); bs.set(qn("w:name"), nombre)
    be = etree.SubElement(p._p, qn("w:bookmarkEnd")); be.set(qn("w:id"), str(700 + marcadores))
    p._p.remove(bs); p._p.remove(be)
    p._p.insert(1 if p._p.pPr is not None else 0, bs); p._p.append(be)

lineas = src.split("\n"); i = 0
while i < len(lineas):
    l = lineas[i]
    if not l.strip() or l.startswith(("@titulo", "@resumen", "@claves")): i += 1; continue
    m = re.match(r"^(#{1,2}) (.+)$", l)
    if m:
        if len(m.group(1)) == 1:
            n1 += 1; n2 = 0
            p = doc.add_paragraph(style="Heading 1"); p.add_run("%s. %s" % (ROM[n1 - 1], m.group(2).upper()))
        else:
            n2 += 1
            p = doc.add_paragraph(style="Heading 2"); p.add_run("%s. %s" % ("ABCDEFGHIJ"[n2 - 1], m.group(2)))
        marcar(p, "_Sec%d_%d" % (n1, n2)); i += 1; continue
    if l.startswith("@figura "):
        ruta, leyenda = [x.strip() for x in l[8:].split("|")]
        nfig += 1
        p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.paragraph_format.space_before = Pt(6)
        p.paragraph_format.keep_with_next = True
        p.add_run().add_picture(os.path.join(REPO, "tesis", ruta), width=Inches(3.35))
        parrafo("Fig. %d. %s" % (nfig, leyenda), 8, WD_ALIGN_PARAGRAPH.CENTER, False, 2, 6)
        i += 1; continue
    if l.startswith("@tabla "):
        ntab += 1
        parrafo("TABLA %s" % ROM[ntab - 1], 8, WD_ALIGN_PARAGRAPH.CENTER, False, 6, 0).paragraph_format.keep_with_next = True
        parrafo(l[7:].upper(), 8, WD_ALIGN_PARAGRAPH.CENTER, False, 0, 3).paragraph_format.keep_with_next = True
        i += 1; filas = []
        while i < len(lineas) and lineas[i].startswith("|"):
            celdas = [c.strip() for c in lineas[i].strip().strip("|").split("|")]
            if not all(re.fullmatch(r"-{3,}", c) for c in celdas): filas.append(celdas)
            i += 1
        ncol = len(filas[0])
        pesos = {4: [0.34, 0.12, 0.11, 0.43], 3: [0.31, 0.30, 0.39]}[ncol]
        anchos = [Twips(int(COL_TW * w)) for w in pesos]
        tb = doc.add_table(rows=len(filas), cols=ncol); tb.style = doc.styles["Table Grid"]
        tb.alignment = 1; tb.autofit = False
        for j, f in enumerate(filas):
            for k, txt in enumerate(f):
                c = tb.cell(j, k); c.width = anchos[k]
                pp = c.paragraphs[0]; pp.alignment = WD_ALIGN_PARAGRAPH.CENTER if (j == 0 or k > 0 and ncol == 4 and k < 3) else WD_ALIGN_PARAGRAPH.LEFT
                runs(pp, txt, 8, negrita=False)
                if j == 0:
                    for r in pp.runs: r.italic = True
            tr = tb.rows[j]._tr.get_or_add_trPr()
            etree.SubElement(tr, qn("w:cantSplit"))
            if j == 0: etree.SubElement(tr, qn("w:tblHeader"))
        for k, a in enumerate(anchos): tb.columns[k].width = a
        parrafo("", 4, sangria=False, despues=4)
        continue
    parrafo(l, 9)
    i += 1

# Referencias
p = doc.add_paragraph(style="Heading 1"); p.add_run("REFERENCIAS")
for n, k in enumerate(orden, 1):
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    f = p.paragraph_format; f.left_indent = Pt(18); f.first_line_indent = Pt(-18); f.space_after = Pt(1)
    f.tab_stops.add_tab_stop(Pt(18))
    r = p.add_run("[%d]\t" % n); r.font.size = Pt(8)
    runs(p, texto_ref(k), 8)

cp = doc.core_properties
cp.title = meta["titulo"]; cp.author = "Semprun Cascitelli, Iliana Vanessa; Ferrer Pinto, Andrea Valentina"
cp.last_modified_by = cp.author; cp.comments = ""
doc.save(OUT)
print("palabras del resumen:", nres, "| referencias:", len(orden), "| tablas:", ntab, "| figuras:", nfig)
for n, k in enumerate(orden, 1): print(" [%d] %s" % (n, k))
