"""Оригинальные треки Millida. Мелодия — по 4 такта (64 шестнадцатых), аккорд — по такту.
Форма — список (раздел, слои): lead / oct / arp / bass / drums. Последняя фраза ведёт в первую (петля)."""

FULL = 'lead,arp,bass,drums'
OCT = 'lead,oct,arp,bass,drums'
FORM = [('A', 'arp,bass'), ('A', FULL), ('A2', FULL), ('B', FULL), ('B', OCT), ('A', OCT), ('A2', OCT),
        ('B', 'lead,arp,bass'), ('A2', OCT), ('A', FULL)]
FORM_BELLS = [('A', 'arp,bass,drums')] + FORM[1:]

SONGS = {}

SONGS['first-block'] = dict(
    file='m1-first-block', title='Первый блок', theme='Стандартная', bpm=128,
    lead=dict(duty=0.25, vol=0.30, dec=6.0, sus=0.75, vib=(5.5, 0.006)),
    arp=dict(duty=0.125, vol=0.11, dec=0.09, sus=0.25, base=60, rel=0.01),
    bass=dict(vol=0.34), arpp='up', bassp='oct', drums='beat',
    chords={'A': ['D', 'A', 'Bm', 'G'], 'A2': ['D', 'A', 'G', 'A'], 'B': ['G', 'D', 'Em', 'A']},
    melody={
        'A': 'D5/2 F#5/2 A5/2 D6/4 r/2 A5/2 F#5/2  E5/2 A5/2 C#6/2 E6/4 r/2 C#6/2 A5/2  D6/3 C#6/1 B5/4 D6/4 F#6/4  G6/2 F#6/2 E6/2 D6/2 B5/4 G5/4',
        'A2': 'D5/2 F#5/2 A5/2 D6/4 r/2 A5/2 F#5/2  E5/2 A5/2 C#6/2 E6/4 r/2 C#6/2 E6/2  D6/2 B5/2 G5/2 B5/2 D6/4 G6/4  E6/4 C#6/4 A5/4 E5/2 A5/2',
        'B': 'B5/4 B5/2 D6/2 G6/4 D6/4  A5/4 A5/2 D6/2 F#6/4 D6/4  G5/4 B5/2 E6/2 D6/2 B5/2 G5/4  E6/2 D6/2 C#6/2 B5/2 A5/8',
    },
    form=FORM,
)

SONGS['gold-hour'] = dict(
    file='m2-gold-hour', title='Золотой час', theme='PLUS', bpm=120,
    lead=dict(duty=0.5, vol=0.26, dec=5.0, sus=0.8, vib=(5.0, 0.005)),
    arp=dict(duty=0.25, vol=0.10, dec=0.12, sus=0.2, base=60, rel=0.01),
    bass=dict(vol=0.34), arpp='up', bassp='half', drums='four',
    chords={'A': ['G', 'D', 'Em', 'C'], 'A2': ['G', 'D', 'C', 'D'], 'B': ['C', 'G', 'Am', 'D']},
    melody={
        'A': 'D5/4 G5/4 B5/4 D6/4  C6/2 B5/2 A5/4 F#5/4 A5/4  B5/4 E6/4 G6/4 E6/4  E6/2 D6/2 C6/4 G5/4 E5/4',
        'A2': 'D5/4 G5/4 B5/4 D6/4  C6/2 B5/2 A5/4 D6/4 F#6/4  E6/4 G6/4 C7/4 G6/4  F#6/2 E6/2 D6/4 r/8',
        'B': 'G5/2 C6/2 E6/4 G6/4 E6/4  D6/2 G6/2 B6/4 A6/4 G6/4  C6/2 E6/2 A6/4 G6/4 E6/4  D6/4 C6/4 B5/4 A5/4',
    },
    form=FORM,
)

SONGS['edge'] = dict(
    file='m3-edge', title='Грань', theme='Diamond', bpm=112,
    lead=dict(duty=0.125, vol=0.28, dec=4.0, sus=0.6, vib=(6.0, 0.004)),
    arp=dict(duty=0.5, vol=0.09, dec=0.07, sus=0.1, base=72, rel=0.01),
    bass=dict(vol=0.34), arpp='gem', bassp='pulse', drums='soft',
    chords={'A': ['Em', 'C', 'G', 'D'], 'A2': ['Em', 'C', 'G', 'D'], 'B': ['Am', 'Em', 'C', 'B']},
    melody={
        'A': 'B5/3 G5/1 E5/4 G5/4 B5/4  C6/4 B5/2 G5/2 E5/4 G5/4  D6/3 B5/1 G5/4 B5/4 D6/4  C6/2 B5/2 A5/4 F#5/4 A5/4',
        'A2': 'B5/3 G5/1 E5/4 G5/4 B5/4  E6/4 D6/2 C6/2 G5/8  B5/4 D6/4 G6/4 D6/4  A5/4 F#5/4 D5/4 A5/4',
        'B': 'A5/4 C6/4 E6/4 C6/4  B5/4 E6/4 G6/4 E6/4  G6/4 E6/4 C6/4 E6/4  F#6/4 D#6/4 B5/4 D#6/4',
    },
    form=FORM,
)

SONGS['bells'] = dict(
    file='m4-bells', title='Бубенцы', theme='Новый год', bpm=150,
    lead=dict(duty=0.25, vol=0.28, dec=5.0, sus=0.7, vib=(5.0, 0.005)),
    arp=dict(duty=0.125, vol=0.12, dec=0.16, sus=0.0, base=72, oct=1, rel=0.02),
    bass=dict(vol=0.34), arpp='bell', bassp='oompah', drums='sleigh', echo=3,
    chords={'A': ['C', 'Am', 'F', 'G'], 'A2': ['C', 'Am', 'Dm', 'G'], 'B': ['F', 'C', 'G', 'C']},
    melody={
        'A': 'E5/2 E5/2 G5/2 E5/2 C6/4 G5/4  E5/2 E5/2 A5/2 E5/2 C6/4 A5/4  F5/2 A5/2 C6/2 A5/2 F6/4 C6/4  D6/2 B5/2 G5/2 B5/2 D6/4 r/4',
        'A2': 'E5/2 E5/2 G5/2 E5/2 C6/4 G5/4  E5/2 E5/2 A5/2 E5/2 C6/4 A5/4  D5/2 F5/2 A5/2 F5/2 D6/4 A5/4  B5/2 D6/2 G6/4 F6/2 D6/2 B5/4',
        'B': 'A5/4 A5/2 C6/2 F6/4 C6/4  G5/4 G5/2 C6/2 E6/4 C6/4  B5/4 B5/2 D6/2 G6/4 D6/4  E6/2 D6/2 C6/2 B5/2 C6/8',
    },
    form=FORM_BELLS,
)

SONGS['platformer'] = dict(
    file='m5-platformer', title='Платформер', theme='Прыжки', bpm=156,
    lead=dict(duty=0.5, vol=0.26, dec=7.0, sus=0.7, vib=(0, 0)),
    arp=dict(duty=0.25, vol=0.10, dec=0.06, sus=0.1, base=60, rel=0.01),
    bass=dict(vol=0.36), arpp='saw', bassp='oompah', drums='bounce', echo=0,
    chords={'A': ['F', 'Dm', 'Bb', 'C'], 'A2': ['F', 'Dm', 'Gm', 'C'], 'B': ['Bb', 'F', 'Gm', 'C']},
    melody={
        'A': 'C6/2 C6/2 r/2 A5/2 C6/4 F6/4  D6/2 D6/2 r/2 A5/2 D6/4 F6/4  D6/2 C6/2 Bb5/2 A5/2 Bb5/4 D6/4  C6/2 Bb5/2 A5/2 G5/2 E5/4 r/4',
        'A2': 'C6/2 C6/2 r/2 A5/2 C6/4 F6/4  D6/2 D6/2 r/2 A5/2 D6/4 F6/4  Bb5/2 D6/2 G6/4 F6/2 D6/2 Bb5/4  E6/2 G6/2 E6/4 C6/4 G5/4',
        'B': 'D6/4 F6/4 D6/4 Bb5/4  C6/4 A5/4 C6/4 F6/4  D6/4 Bb5/4 G5/4 Bb5/4  E6/2 D6/2 C6/2 Bb5/2 A5/4 G5/4',
    },
    form=FORM,
)

SONGS['desktop'] = dict(
    file='m6-desktop', title='Рабочий стол', theme='Win98', bpm=108,
    lead=dict(duty=0.5, vol=0.26, dec=6.0, sus=0.7, vib=(5.0, 0.004)),
    arp=dict(duty=0.25, vol=0.10, dec=0.08, sus=0.15, base=60, rel=0.01),
    bass=dict(vol=0.34), arpp='up', bassp='walk', drums='soft', echo=3,
    chords={'A': ['Cmaj7', 'Am7', 'Dm7', 'G7'], 'A2': ['Cmaj7', 'Am7', 'Fmaj7', 'G7'], 'B': ['Fmaj7', 'Em7', 'Dm7', 'G7']},
    melody={
        'A': 'E5/4 G5/2 E5/2 C6/4 B5/4  A5/4 C6/2 A5/2 E6/4 D6/4  F5/4 A5/2 F5/2 D6/4 C6/4  B5/4 D6/2 B5/2 G5/4 r/4',
        'A2': 'E5/4 G5/2 E5/2 C6/4 B5/4  A5/4 C6/2 A5/2 E6/4 D6/4  A5/4 C6/2 A5/2 F6/4 E6/4  D6/4 B5/4 G5/4 B5/4',
        'B': 'C6/2 A5/2 C6/2 E6/2 F6/8  B5/2 G5/2 B5/2 E6/2 D6/8  A5/2 F5/2 A5/2 D6/2 C6/8  B5/4 D6/4 G6/4 F6/4',
    },
    form=FORM,
)

SONGS['cursor'] = dict(
    file='m7-cursor', title='Курсор', theme='Терминал', bpm=126,
    lead=dict(duty=0.125, vol=0.28, dec=6.0, sus=0.7, vib=(0, 0)),
    arp=dict(duty=0.5, vol=0.08, dec=0.05, sus=0.1, base=60, rel=0.01),
    bass=dict(vol=0.34), arpp='saw', bassp='drive', drums='drive', echo=3,
    chords={'A': ['Am', 'Am', 'F', 'G'], 'A2': ['Am', 'Am', 'F', 'E'], 'B': ['F', 'G', 'Am', 'E']},
    melody={
        'A': 'A5/2 r/2 A5/2 C6/2 E6/4 C6/4  A5/2 r/2 A5/2 C6/2 E6/4 D6/4  A5/2 r/2 A5/2 C6/2 F6/4 C6/4  B5/2 r/2 B5/2 D6/2 G6/4 D6/4',
        'A2': 'A5/2 r/2 A5/2 C6/2 E6/4 C6/4  A5/2 r/2 A5/2 C6/2 E6/4 D6/4  A5/2 r/2 A5/2 C6/2 F6/4 C6/4  B5/2 r/2 B5/2 G#5/2 E6/4 B5/4',
        'B': 'C6/4 A5/4 F5/4 A5/4  D6/4 B5/4 G5/4 B5/4  E6/4 C6/4 A5/4 C6/4  E6/2 D6/2 B5/2 G#5/2 E5/8',
    },
    form=[('A', 'arp,bass,drums')] + FORM[1:],
)
