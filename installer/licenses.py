"""Writes THIRD-PARTY-LICENSES.txt: the licenses of all that the installer contains.

licenses.py <ShieldBattery's game folder> <rally-point2's folder> <link folder> <launcher folder with node_modules>
    <Node.js license> <out>

For the Mac's own programs LICENSES_TARGET says which they are, and "-" stands for the two folders of what
is the same there as on Windows."""
import json, os, re, subprocess, sys
from pathlib import Path

game, relay, link, launcher, node, out = map(Path, sys.argv[1:])
TARGET = os.environ.get('LICENSES_TARGET', 'x86_64-pc-windows-msvc')
packages, seen = {}, set()
def crates(folder, roots=()):
    data = json.loads(subprocess.run(
        ['cargo', 'metadata', '--locked', '--offline', '--format-version', '1', '--filter-platform', TARGET],
        cwd=folder, capture_output=True, check=True, encoding='utf-8').stdout)
    packages.update({x['id']: x for x in data['packages']})
    nodes = {x['id']: x for x in data['resolve']['nodes']}
    todo = [x['id'] for x in data['packages'] if x['name'] in roots] or [data['resolve']['root']]
    here = set()
    while todo:
        x = todo.pop()
        if x in here: continue
        here.add(x)
        # What is only for building or testing isn't in the program.
        todo += [d['pkg'] for d in nodes[x]['deps'] if any(k['kind'] is None for k in d['dep_kinds'])]
    seen.update(here)
if str(game) != '-': crates(game)
crates(relay, ('rally-point-relay', 'rally-point-coordinator'))
crates(link)

NAMES = ('license', 'licence', 'copying', 'notice', 'copyright', 'unlicense')
def texts(folder):
    found = []
    for f in sorted(folder.iterdir()):
        if f.is_file() and f.name.lower().startswith(NAMES):
            found.append(f.read_text('utf-8', errors='replace').strip())
        elif f.is_dir() and f.name.lower() in ('licenses', 'license', 'fonts'):
            found += [g.read_text('utf-8', errors='replace').strip() for g in sorted(f.iterdir())
                      if g.is_file() and g.suffix.lower() in ('', '.txt', '.md')]
    return found

by_text, missing = {}, []
def add(name, license, folder, parents=(), authors=()):
    found = texts(folder)
    for parent in parents:
        if found: break
        found = texts(parent)
    if not found: missing.append(f"{name} ({license}), {', '.join(re.sub(r' *<.*?>', '', x) for x in authors) or 'its contributors'}")
    for x in found: by_text.setdefault(x, []).append(f'{name} ({license})')

done = set()
for x in sorted(seen, key=lambda x: packages[x]['name']):
    p = packages[x]
    # ShieldBattery's own and this project's, and what more than one of the programs has.
    if p['source'] is None or (p['name'], p['version']) in done: continue
    done.add((p['name'], p['version']))
    folder = Path(p['manifest_path']).parent
    add(f"{p['name']} {p['version']}", p['license'] or 'see below', folder, list(folder.parents)[:2] if 'git+' in p['source'] else (),
        p['authors'])
for f in sorted((launcher / 'node_modules').glob('**/package.json')):
    p = json.loads(f.read_text('utf-8'))
    if 'name' in p and 'version' in p: add(f"{p['name']} {p['version']}", p.get('license', ''), f.parent)
for f in sorted((game / 'files').glob('**/*-LICENSE.txt')):
    by_text.setdefault(f.read_text('utf-8').strip(), []).append(f.name.removesuffix('-LICENSE.txt'))
by_text[node.read_text('utf-8').strip()] = ['Node.js']
for x in ('LICENSE-MIT', 'LICENSE-APACHE'):
    by_text.setdefault((relay / x).read_text('utf-8').strip(), []).append('rally-point2 (MIT OR Apache-2.0), changed as patches/0002 says')

line = '=' * 80
MIT = '''MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.'''
parts = ['Software in Better StarCraft Remastered that other people made, and its licenses.\n'
         'ShieldBattery\'s own license is in LICENSE-ShieldBattery.txt, that of sb_init_64.dll in\n'
         'SB_INIT_BINARY_LICENSE.txt, and those of the fonts are next to them.']
if missing: parts.append('These come without a license text of their own. The one below applies to them:\n\n'
                         + '\n'.join(missing) + '\n\n' + MIT)
for text, names in sorted(by_text.items(), key=lambda x: x[1][0].lower()):
    parts.append('\n'.join(names) + '\n\n' + text)
out.write_bytes((f'\n\n{line}\n'.join(parts) + '\n').encode('utf-8'))
print(len(seen), 'crates,', len(by_text), 'texts, without text:', missing)
