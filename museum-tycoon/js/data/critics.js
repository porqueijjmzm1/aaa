// Art critics. Each has different weights, style biases and harshness.
// w: weights for quality / originality / emotion / market demand (sum ~1).

export const CRITICS = [
  {
    id: 'margot', name: 'Margot Vellacourt', title: 'The Traditionalist', outlet: 'The Gilded Review',
    unlock: 1, fee: 40, influence: 0.9, harsh: 0, variance: 4,
    w: { q: 0.5, o: 0.15, e: 0.25, d: 0.1 },
    styleBias: { classical: 10, realism: 8, impressionism: 3, surrealism: -2, modern: -6, abstract: -10, experimental: -14 },
    themeBias: { portrait: 3, mythology: 4, stilllife: 2, cosmic: -3 },
    look: { skin: 1, hair: '#d8d4cc', hairStyle: 'bun', outfit: '#3b2a4a', glasses: true, seed: 11 },
    blurb: 'Adores technique and tradition. Has no patience for paint thrown at a canvas.',
    intros: [
      'I have seen a great many canvases in my forty years, so allow me to be precise about "{name}".',
      'Ah, "{name}". I approached it as I approach everything: with my reading glasses and my standards.',
      '"{name}" arrived on my desk this morning. I took my time with it, as one should.',
    ],
    love: ['It is a relief to see someone respect the discipline of {style}.', 'At last, a painter who understands that {style} is a craft, not a pose.'],
    hate: ['I confess {style} rarely moves me; it too often mistakes accident for intent.', 'You know my feelings about {style}. I tried, truly, to set them aside.'],
    verdicts: {
      low: ['I cannot recommend it, though I recommend practice.', 'An honest effort, which is the kindest thing I can say.'],
      mid: ['Competent, respectable, and entirely forgettable.', 'A solid exercise. The masters would call it a beginning.'],
      good: ['A genuinely accomplished canvas. I would hang it in my own study.', 'This is serious work, and I take it seriously.'],
      great: ['A masterpiece in the old sense of the word: proof of mastery.', 'I found myself returning to it twice. That has not happened in years.'],
      legendary: ['I put down my pen. There is nothing to correct. This will outlive us all.'],
    },
  },
  {
    id: 'theo', name: 'Dr. Theo Abara', title: 'The Avant-Gardist', outlet: 'Kinetic Magazine',
    unlock: 1, fee: 60, influence: 0.85, harsh: -2, variance: 6,
    w: { q: 0.15, o: 0.5, e: 0.25, d: 0.1 },
    styleBias: { experimental: 12, abstract: 9, surrealism: 8, modern: 6, expressionism: 3, realism: -12, classical: -10 },
    themeBias: { cosmic: 4, cityscape: 3, stilllife: -4, landscape: -2 },
    look: { skin: 4, hair: '#141414', hairStyle: 'short', outfit: '#1a1a1a', glasses: false, seed: 23, beard: true },
    blurb: 'Lives for the new. Thinks photography made realism obsolete in 1839.',
    intros: [
      'Let us talk about "{name}", and let us not talk about whether it is "pretty".',
      '"{name}" asks a question. My job is to find out whether it is worth asking.',
      'I came to "{name}" hoping to be provoked.',
    ],
    love: ['{style} remains the only honest language left to painting.', 'Thank you for choosing {style}. Someone has to keep the door open.'],
    hate: ['Photography exists. I am not sure why {style} still does.', 'Another dutiful exercise in {style}. Painting has moved on; have you?'],
    verdicts: {
      low: ['It says nothing, very carefully.', 'Wallpaper with ambitions.'],
      mid: ['There is a pulse here, faint but real.', 'Interesting in places, timid overall.'],
      good: ['This has teeth. I like work with teeth.', 'It irritated me in the best possible way.'],
      great: ['A canvas that will start arguments for decades. Bravo.', 'I have not been this unsettled since Basel.'],
      legendary: ['This is the future arriving early. History will pretend it saw it coming.'],
    },
  },
  {
    id: 'lucia', name: 'Lucia Ferraz', title: 'The Romantic', outlet: 'Corriere dell’Arte',
    unlock: 2, fee: 120, influence: 1.0, harsh: 0, variance: 5,
    w: { q: 0.2, o: 0.15, e: 0.55, d: 0.1 },
    styleBias: { expressionism: 10, impressionism: 9, surrealism: 4, abstract: 2, modern: -6, experimental: -4 },
    themeBias: { portrait: 4, seascape: 4, mythology: 3, architecture: -3 },
    look: { skin: 2, hair: '#4a2618', hairStyle: 'long', outfit: '#7a1f2b', glasses: false, seed: 37 },
    blurb: 'Judges with her heart. Technique means nothing if it does not move her.',
    intros: [
      'I stood before "{name}" for a long time and simply listened.',
      'Some paintings speak; others only describe. Let me tell you which one "{name}" is.',
      '"{name}" reached me on a grey morning. It changed the weather, a little.',
    ],
    love: ['{style} is the language of the heart, and you speak it fluently.', 'Ah, {style} — painting with the pulse showing.'],
    hate: ['{style} can be so cold. I kept waiting to feel something.', 'I find {style} clever, but cleverness has never made me cry.'],
    verdicts: {
      low: ['It did not touch me, I am sorry to say.', 'All surface and no heartbeat.'],
      mid: ['A tender attempt, still searching for its voice.', 'It whispers when it should sing.'],
      good: ['It moved me. That is the highest thing I can say.', 'I left with a lump in my throat.'],
      great: ['I wept, and I am not ashamed to write it.', 'A painting that holds your hand and does not let go.'],
      legendary: ['I will remember where I was when I first saw it. Perfection, with a soul.'],
    },
  },
  {
    id: 'edmund', name: 'Sir Edmund Hale', title: 'The Market Oracle', outlet: 'Hale & Partners Index',
    unlock: 3, fee: 400, influence: 1.25, harsh: -1, variance: 3,
    w: { q: 0.3, o: 0.2, e: 0.15, d: 0.35 },
    styleBias: {},
    themeBias: {},
    look: { skin: 1, hair: '#9a9a9a', hairStyle: 'short', outfit: '#1f2a3a', glasses: true, seed: 53, beard: false },
    blurb: 'Values art the way the market will. When he speaks, prices move.',
    intros: [
      'My clients will want to know one thing about "{name}": will it appreciate?',
      'I have reviewed "{name}" against current auction data and private sales.',
      'Let us assess "{name}" as collectors will: coldly, and with a calculator.',
    ],
    love: [], hate: [],
    verdicts: {
      low: ['Not an investment-grade asset. Decorative at best.', 'I would advise my clients to look elsewhere.'],
      mid: ['A modest holding. Fair value, limited upside.', 'Saleable, though unlikely to make headlines.'],
      good: ['A sound acquisition with real upside.', 'I expect this to perform well at auction.'],
      great: ['Blue-chip potential. Buy before the rest of the market notices.', 'This is the kind of work that sets price records.'],
      legendary: ['Priceless, in the most literal and profitable sense.'],
    },
  },
  {
    id: 'yuki', name: 'Yuki Tanabe', title: 'The Perfectionist', outlet: 'Monochrome Quarterly',
    unlock: 5, fee: 2000, influence: 1.6, harsh: -9, variance: 3,
    w: { q: 0.4, o: 0.3, e: 0.3, d: 0 },
    styleBias: {},
    themeBias: {},
    look: { skin: 3, hair: '#0d0d0d', hairStyle: 'bob', outfit: '#e9e6df', glasses: false, seed: 71 },
    blurb: 'Famously harsh. Her 9 is worth more than anyone else’s 10.',
    intros: [
      '"{name}".',
      'I looked at "{name}" for exactly as long as it deserved.',
      'Most work fails quietly. Let us see how "{name}" fails, or whether it does.',
    ],
    love: [], hate: [],
    verdicts: {
      low: ['No.', 'A waste of good linen.'],
      mid: ['Adequate. Which is to say, insufficient.', 'There is a painter in there. Not yet on the canvas.'],
      good: ['Good. I do not say that often.', 'Disciplined and alive. Acceptable.'],
      great: ['Exceptional. I have nothing to add, which annoys me.', 'I will be thinking about this. Do not let it go to your head.'],
      legendary: ['Flawless. I have waited my whole career to write that word.'],
    },
  },
];

export const CRITIC_BY_ID = Object.fromEntries(CRITICS.map(c => [c.id, c]));

// Shared observation banks. {style}, {theme}, {palette}, {technique}, {brush} are filled in.
export const PHRASES = {
  quality: {
    high: [
      'The draughtsmanship is assured; every edge is exactly where it should be.',
      'Technically, it is superb — controlled, patient and confident.',
      'The handling of the {brush} is masterful, with not a careless mark anywhere.',
      'The values and the drawing hold together beautifully.',
    ],
    mid: [
      'The execution is competent, though a few passages feel rushed.',
      'Technique is solid but not yet effortless.',
      'The drawing holds up, while the finish wavers in places.',
      'There is skill here, unevenly applied.',
    ],
    low: [
      'The execution is unsteady and the drawing collapses under scrutiny.',
      'Technically it is a struggle: muddy transitions and hesitant marks.',
      'The surface is overworked, and the forms never quite resolve.',
      'Basic proportions and values need serious work.',
    ],
  },
  originality: {
    high: [
      'Above all, it feels new. I have genuinely never seen this {theme} handled like this.',
      'The concept is bold and unexpected — a real voice.',
      'It refuses every cliché of {theme} painting, and wins.',
    ],
    mid: [
      'The idea is pleasant, if somewhat familiar.',
      'Conceptually it plays safe, with flashes of something more personal.',
      'It borrows a little too comfortably from what came before.',
    ],
    low: [
      'Unfortunately it is derivative; I have seen this exact {theme} a hundred times.',
      'There is no idea here that I could not find in a hotel lobby.',
      'It is a catalogue of clichés, carefully assembled.',
    ],
  },
  emotion: {
    high: [
      'The composition has remarkable emotional depth.',
      'It carries an ache that stays with you after you look away.',
      'The {palette} palette radiates feeling — it is impossible to stay neutral in front of it.',
    ],
    mid: [
      'The mood is pleasant, but never quite overwhelming.',
      'There is feeling here, held at arm’s length.',
      'Emotionally it is gentle, perhaps too gentle.',
    ],
    low: [
      'Sadly, it leaves me cold.',
      'The colour balance feels uninspired and the mood flat.',
      'It is emotionally inert — correct, but lifeless.',
    ],
  },
  synergyGood: [
    'Choosing {technique} for {style} was exactly right.',
    'The {technique} technique suits this {style} piece perfectly.',
  ],
  synergyBad: [
    '{technique} sits awkwardly with the {style} idiom.',
    'I am not convinced {technique} was the right call for {style}.',
  ],
  paletteGood: ['The {palette} palette is a natural fit for {theme}.', 'The colours were chosen with real sensitivity to the subject.'],
  paletteBad: ['The {palette} palette fights the subject at every turn.', 'The colour choices work against the {theme}.'],
  frameGood: ['Even the {frame} frame was well chosen.'],
  frameBad: ['The {frame} frame does it no favours.'],
  market: {
    high: ['Demand for {style} is hot right now, which will not hurt.', 'Collectors are actively hunting for {style} — good timing.'],
    low: ['The market for {style} is soft at the moment.', 'Buyers are cool on {style} this season.'],
  },
  inspired: ['There is a spark in this one — something you cannot teach.', 'You were clearly inspired the day you painted this.'],
};
