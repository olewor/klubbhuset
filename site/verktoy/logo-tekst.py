# Lager «Klubbhuset» som SVG-stier fra Archivo (OFL), smal og ekstra fet.
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
f = TTFont('font/Archivo.ttf')
inst = instancer.instantiateVariableFont(f, {'wdth': 72, 'wght': 800})
gs = inst.getGlyphSet(); cmap = inst.getBestCmap(); upm = inst['head'].unitsPerEm
text = 'Klubbhuset'; track = -8
x = 0; paths = []
for ch in text:
    g = cmap[ord(ch)]
    pen = SVGPathPen(gs)
    gs[g].draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))
    paths.append(pen.getCommands())
    x += gs[g].width + track
asc = inst['OS/2'].sCapHeight
import json
json.dump({'d': ' '.join(paths), 'w': x - track, 'cap': asc, 'upm': upm}, open('word.json', 'w'))
print(x, asc, upm)
