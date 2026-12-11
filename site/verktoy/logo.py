import json
w = json.load(open('word.json'))
G, INK, W = '#1f5a17', '#111111', '#ffffff'
def house(c, a, sw=3.4, r=8):
    gap = r + sw/2 - 0.2
    return (f'<path d="M5 28 32 5l27 23v31H5z" fill="{c}"/>'
            f'<path d="M5 43h{32-gap-5:.2f}M{32+gap:.2f} 43H59" stroke="{a}" stroke-width="{sw}"/>'
            f'<circle cx="32" cy="43" r="{r}" fill="none" stroke="{a}" stroke-width="{sw}"/>')
def mark(c=G, a=W, sw=3.4, r=8, title='Klubbhuset'):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="{title}"><title>{title}</title>{house(c,a,sw,r)}</svg>\n'
s = 36 / w['cap']; tw = w['w'] * s; gap = 15; base = 50
def lockup(c, a, ink):
    W_ = 64 + gap + tw + 2
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W_:.1f} 64" role="img" aria-label="Klubbhuset"><title>Klubbhuset</title>{house(c,a)}'
            f'<path transform="translate({64+gap} {base}) scale({s:.5f})" d="{w["d"]}" fill="{ink}"/></svg>\n')
files = {
 'klubbhuset-merke.svg': mark(),
 'klubbhuset-merke-hvit.svg': mark(W, INK),
 'klubbhuset-merke-svart.svg': mark(INK, W),
 'klubbhuset-logo.svg': lockup(G, W, INK),
 'klubbhuset-logo-negativ.svg': lockup(W, INK, W),
 'klubbhuset-logo-svart.svg': lockup(INK, W, INK),
 'favicon.svg': mark(G, W, sw=5, r=8.5),
 'app-ikon.svg': f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="{G}"/><g transform="translate(13 12) scale(.594)">{house(W, G, sw=5, r=8.5)}</g></svg>\n',
}
for k, v in files.items(): open('out/' + k, 'w').write(v)
print(list(files))
