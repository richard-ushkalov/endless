# Готовит шрифты игры: python3 subset.py ИСХОДНИКИ КУДА. Нужны fonttools и brotli.
# Исходники — SofiaSansCondensed[wght].ttf и JetBrainsMono[wght].ttf из github.com/google/fonts, папка ofl/.
# В Sofia Sans буквы по умолчанию болгарские, а русские формы включает язык страницы. На canvas языка нет,
# поэтому русские формы становятся главными прямо здесь.
import os
import sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

SRC, OUT = sys.argv[1:3]
SIGNS = 'Ёё\u00a0«»°·×–—’“”„•…№←↑→↓−●■'
KEEP = set(range(0x20, 0x7F)) | set(range(0x410, 0x450)) | {ord(c) for c in SIGNS}


def russian(font):
    gsub = font['GSUB'].table
    forms = {}
    for script in gsub.ScriptList.ScriptRecord:
        for lang in script.Script.LangSysRecord if script.ScriptTag == 'cyrl' else []:
            if lang.LangSysTag != 'RUS ':
                continue
            for i in lang.LangSys.FeatureIndex:
                record = gsub.FeatureList.FeatureRecord[i]
                for j in record.Feature.LookupListIndex if record.FeatureTag == 'locl' else []:
                    for table in gsub.LookupList.Lookup[j].SubTable:
                        forms.update(getattr(getattr(table, 'ExtSubTable', table), 'mapping', {}))
    for table in font['cmap'].tables:
        for code, glyph in getattr(table, 'cmap', {}).items():
            table.cmap[code] = forms.get(glyph, glyph)


def make(source, name, weights, features, rus=False):
    font = TTFont(os.path.join(SRC, source))
    if rus:
        russian(font)
    o = subset.Options()
    o.layout_features = features
    o.hinting = False
    o.name_IDs = ['*']
    o.notdef_outline = True
    s = subset.Subsetter(o)
    s.populate(unicodes=KEEP)
    s.subset(font)
    font = instancer.instantiateVariableFont(font, {'wght': weights})
    font.flavor = 'woff2'
    font.save(os.path.join(OUT, name))
    print(name, os.path.getsize(os.path.join(OUT, name)), 'байт')


make('SofiaSansCondensed[wght].ttf', 'dash.woff2', (400, 800), ['kern', 'tnum', 'case', 'ccmp'], True)
make('JetBrainsMono[wght].ttf', 'cam.woff2', (400, 700), ['kern', 'ccmp'])
