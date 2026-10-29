// Visitors, buyers, collectors and everything they say.

export const FIRST_NAMES = [
  'Amelia', 'Lucas', 'Sofia', 'Mateo', 'Chloé', 'Hugo', 'Isabel', 'Noah', 'Yara', 'Leon', 'Aiko', 'Omar',
  'Freya', 'Diego', 'Elena', 'Marcus', 'Ines', 'Rafael', 'Nora', 'Kenji', 'Priya', 'Felix', 'Camila', 'Theo',
  'Ava', 'Jonas', 'Lea', 'Ravi', 'Mila', 'Bruno', 'Zara', 'Henrik', 'Lucía', 'Samuel', 'Anya', 'Tomás',
  'Grace', 'Malik', 'Julia', 'Pedro', 'Hana', 'Oscar', 'Beatriz', 'Arjun', 'Clara', 'Emil', 'Fatima', 'Gabriel',
  'Ingrid', 'Joaquim', 'Keira', 'Luca', 'Mei', 'Nikolai', 'Olivia', 'Paulo', 'Rosa', 'Stefan', 'Talia', 'Viktor',
];
export const LAST_NAMES = [
  'Moreau', 'Silva', 'Rossi', 'Novak', 'Lindqvist', 'Okafor', 'Tanaka', 'García', 'Müller', 'Costa', 'Dubois',
  'Kowalski', 'Haddad', 'Fischer', 'Nakamura', 'Pereira', 'Andersen', 'Bianchi', 'Santos', 'Ivanova', 'Laurent',
  'Kim', 'Herrera', 'Becker', 'Almeida', 'Patel', 'Romano', 'Sato', 'Weber', 'Ferreira', 'Mendes', 'Clarke',
  'Duarte', 'Brennan', 'Castillo', 'Yilmaz', 'Hoffmann', 'Ribeiro', 'Marchetti', 'Lopes', 'Ng', 'Vasquez',
];

// budget is in euros at the starting location; scaled by location wealth.
export const ARCHETYPES = {
  tourist: { id: 'tourist', name: 'Tourist', weight: 30, budget: [40, 350], buy: 0.035, taste: [32, 58], stay: [3, 6], personalities: ['casual', 'impulsive'], critSens: 0.2, prop: 'camera' },
  student: { id: 'student', name: 'Art Student', weight: 16, budget: [20, 180], buy: 0.025, taste: [45, 70], stay: [4, 8], personalities: ['casual', 'bargain'], critSens: 0.3, prefer: ['experimental', 'modern', 'abstract', 'expressionism'], prop: 'backpack' },
  family: { id: 'family', name: 'Family Visitor', weight: 14, budget: [60, 500], buy: 0.035, taste: [28, 55], stay: [3, 5], personalities: ['casual'], critSens: 0.2 },
  artlover: { id: 'artlover', name: 'Art Lover', weight: 16, budget: [300, 3200], buy: 0.14, taste: [48, 74], stay: [5, 9], personalities: ['connoisseur', 'casual', 'impulsive'], critSens: 0.6, prop: 'bag' },
  bargain: { id: 'bargain', name: 'Bargain Hunter', weight: 8, budget: [250, 4500], buy: 0.3, taste: [38, 64], stay: [4, 7], personalities: ['bargain'], critSens: 0.5 },
  collector: { id: 'collector', name: 'Collector', weight: 4, budget: [3500, 45000], buy: 0.42, taste: [55, 80], stay: [5, 9], personalities: ['connoisseur', 'investor', 'impulsive'], critSens: 0.8, wealthy: true },
  investor: { id: 'investor', name: 'Art Investor', weight: 2, budget: [9000, 160000], buy: 0.42, taste: [50, 76], stay: [4, 7], personalities: ['investor'], critSens: 1.0, wealthy: true, prop: 'phone' },
  celebrity: { id: 'celebrity', name: 'Celebrity', weight: 0.35, budget: [40000, 700000], buy: 0.5, taste: [45, 70], stay: [4, 7], personalities: ['celebrity'], critSens: 0.5, wealthy: true, vip: true, entourage: 1 },
  billionaire: { id: 'billionaire', name: 'Billionaire', weight: 0.07, budget: [1500000, 40000000], buy: 0.6, taste: [55, 82], stay: [5, 8], personalities: ['tycoon'], critSens: 0.7, wealthy: true, vip: true, entourage: 2 },
};

// open: opening offer as fraction of what they'd pay. concede: how fast they move.
// patience: number of rounds. flex: stretch above their own valuation.
export const PERSONALITIES = {
  casual: { id: 'casual', name: 'Casual Buyer', open: [0.62, 0.8], concede: 0.4, patience: [3, 4], flex: [0, 0.1], insultAt: 1.45, direct: 0.15, timer: 0, accept: 0 },
  impulsive: { id: 'impulsive', name: 'Impulsive', open: [0.75, 0.92], concede: 0.55, patience: [2, 3], flex: [0.08, 0.22], insultAt: 1.5, direct: 0.35, timer: 18, accept: 0.15 },
  connoisseur: { id: 'connoisseur', name: 'Connoisseur', open: [0.68, 0.85], concede: 0.45, patience: [5, 7], flex: [0.05, 0.2], insultAt: 1.6, direct: 0.2, timer: 0, accept: 0.05 },
  bargain: { id: 'bargain', name: 'Bargain Hunter', open: [0.42, 0.58], concede: 0.25, patience: [3, 5], flex: [0, 0.05], insultAt: 1.25, direct: 0, timer: 0, accept: -0.1 },
  investor: { id: 'investor', name: 'Investor', open: [0.58, 0.74], concede: 0.33, patience: [4, 6], flex: [0.02, 0.1], insultAt: 1.4, direct: 0.05, timer: 0, accept: 0 },
  celebrity: { id: 'celebrity', name: 'Celebrity', open: [0.75, 0.9], concede: 0.5, patience: [2, 4], flex: [0.12, 0.32], insultAt: 1.6, direct: 0.3, timer: 22, accept: 0.1 },
  tycoon: { id: 'tycoon', name: 'Tycoon', open: [0.7, 0.88], concede: 0.6, patience: [3, 5], flex: [0.25, 0.6], insultAt: 2.0, direct: 0.25, timer: 0, accept: 0.1, hatesLowball: true },
};

export const DIALOGUE = {
  greet: {
    casual: ['I really like "{painting}". Would you take {offer}?', 'This one caught my eye. Is {offer} alright?', 'How about {offer} for "{painting}"?'],
    impulsive: ['I need this in my living room. {offer}, right now?', 'Okay, I love it. {offer} — deal?', 'Don’t let me think too long. {offer}!'],
    connoisseur: ['I’ve been looking for a painting like this for years. Would you accept {offer}?', 'A fine piece. I would be prepared to offer {offer}.', 'The handling here is lovely. Shall we say {offer}?'],
    bargain: ['Nice enough. I’ll give you {offer}, cash.', '{offer}. That’s fair for a newer artist, isn’t it?', 'Let’s be realistic. {offer} and I take it off your hands.'],
    investor: ['Based on comparable sales, I can offer {offer}.', 'My models put this at around {offer}. That’s my opening.', 'I’ll be direct: {offer}.'],
    celebrity: ['Darling, it’s divine. {offer}? My people will handle it.', 'This would look iconic in my villa. {offer}.', 'I adore it! {offer} — and I might post about it.'],
    tycoon: ['I don’t haggle long. {offer}.', 'Interesting work. {offer}, and we both get on with our day.', 'I’ll offer {offer}. Consider it a vote of confidence.'],
  },
  direct: {
    casual: ['Actually, your price seems fair. I’ll pay {asking}.'],
    impulsive: ['{asking}? Done! Wrap it up!'],
    connoisseur: ['Your asking price of {asking} is reasonable. I accept.'],
    bargain: ['Fine. {asking}. Don’t tell anyone I paid full price.'],
    investor: ['{asking} is within my range. Agreed.'],
    celebrity: ['{asking}? Cheap! I’ll take it.'],
    tycoon: ['{asking}. Agreed. Have it shipped.'],
  },
  acceptCounter: ['{counter}? Alright, you have a deal.', 'Fine — {counter} it is.', 'You drive a hard bargain. {counter}, agreed.', 'Very well. {counter}.'],
  concede: {
    default: ['That’s a bit steep. Could you do {offer}?', 'Let’s meet somewhere in the middle: {offer}.', 'I can stretch to {offer}.', 'Hmm. {offer}, and that’s generous.'],
    bargain: ['Ugh. {offer}. That’s already too much.', '{offer}. Take it or leave it… well, mostly.', 'My final-ish offer: {offer}.'],
    tycoon: ['Fine. {offer}.', '{offer}. Let’s not waste each other’s time.'],
    celebrity: ['Ugh, okay, {offer}. My manager will kill me.', '{offer}, sweetie. Last try.'],
  },
  final: ['This is my final offer: {offer}.', '{offer}. I really can’t go any higher.', 'I’m at my limit. {offer}, or I walk.'],
  insulted: ['{counter}?! Are you serious?', 'That’s an insult. I’m not a fool.', 'Ha! For that price I could buy the building.', 'You must be joking.'],
  askMoreYes: ['Alright… {offer}. Because I like it.', 'Okay, I can do {offer}.', 'For you, {offer}. Don’t push it.'],
  askMoreNo: ['That’s already my best offer.', 'No. {offer} is generous.', 'I won’t go higher, I’m afraid.'],
  rejectRaise: ['Wait, wait. What about {offer}?', 'Okay, okay — {offer}?', 'Don’t be like that. {offer}.'],
  leave: ['I’m afraid we can’t agree. Good day.', 'Never mind. I’ll look elsewhere.', 'Forget it. Too much hassle.', 'Pity. It was a lovely piece.'],
  bargainWalk: ['That’s barely a discount. I’ll pass.', 'You call that a reduction? No thanks.'],
  timeout: ['I don’t have all day. Goodbye!', 'Too slow — I’ve changed my mind.'],
  refuse: ['A shame. If you ever change your mind, call me.', 'Not for sale? Now I want it even more.', 'I respect that. It is special.'],
  dealHappy: ['Wonderful! I’ll treasure it.', 'What a find! Thank you!', 'This made my year.'],
  dealHard: ['You’re a tough negotiator. Enjoy the money.', 'Expensive… but worth it, I hope.', 'Well played.'],
};

export const THOUGHTS = {
  bored: ['Hmm.', 'Not for me.', '*yawn*', 'Meh.', 'Next…'],
  neutral: ['Nice.', 'Interesting…', 'Hm, pretty.', 'Okay.'],
  impressed: ['Wow!', 'Look at that light!', 'Beautiful.', 'Stunning colours.', 'Lovely!'],
  excited: ['Incredible!', 'I need this!', 'Masterpiece!', 'Breathtaking!', 'Unbelievable!'],
  overpriced: ['How much?!', 'Too pricey.', '{price}? No way.', 'Out of my league.'],
};

export const CHATTER = [
  'Look at the brushwork!', 'Is that for sale?', 'My kid could paint that.', 'The colours are stunning.',
  'I prefer the one in the last room.', 'This artist is going places.', 'Did you see the price?', 'So peaceful here.',
  'That critic loved this one.', 'Let’s grab a coffee after.', 'I read about this museum!', 'Such a gorgeous frame.',
];

export const REVIEWS = {
  5: ['An absolute gem. "{painting}" took my breath away.', 'World-class. Worth every cent of the ticket.', 'I could spend all day here. Stunning collection.', 'The best museum visit I’ve had in years.'],
  4: ['Lovely place, beautifully lit. "{painting}" was a highlight.', 'Great collection, friendly staff.', 'Really enjoyed it — will be back.', 'Small but thoughtfully curated.'],
  3: ['Pleasant enough. Some pieces were great, others forgettable.', 'Nice afternoon, nothing extraordinary.', 'Decent, but the collection needs to grow.'],
  2: ['A bit empty. Hope they get more art soon.', 'Not much to see for the price.', 'Underwhelming. "{painting}" was the only good one.'],
  1: ['Waste of money.', 'Dull and overpriced.', 'Disappointing visit.'],
};
export const REVIEW_COMPLAINTS = {
  dirty: 'The floors were dirty.',
  crowded: 'Way too crowded.',
  ticket: 'The ticket price is too high.',
  empty: 'Lots of empty walls.',
  bored: 'Most of the art was boring.',
};

// Named collectors who return and remember how you treated them.
export const FAMOUS_COLLECTORS = [
  { id: 'sterling', name: 'Victoria Sterling', archetype: 'collector', personality: 'connoisseur', loves: ['impressionism', 'classical'], theme: 'portrait', budget: 3, minLevel: 2, outfit: '#2c3e50', hair: '#c9a45c', female: true },
  { id: 'nakamura', name: 'Hiroshi Nakamura', archetype: 'investor', personality: 'investor', loves: ['modern', 'abstract'], theme: 'architecture', budget: 3.5, minLevel: 2, outfit: '#202020', hair: '#111111' },
  { id: 'varga', name: 'Count Aurelio Varga', archetype: 'collector', personality: 'connoisseur', loves: ['classical', 'realism'], theme: 'mythology', budget: 5, minLevel: 3, outfit: '#4a1f2a', hair: '#e6e6e6' },
  { id: 'okafor', name: 'Amara Okafor', archetype: 'celebrity', personality: 'celebrity', loves: ['expressionism', 'surrealism'], theme: 'portrait', budget: 1.4, minLevel: 3, outfit: '#c2185b', hair: '#1a1a1a', female: true },
  { id: 'brandt', name: 'Elias Brandt', archetype: 'billionaire', personality: 'tycoon', loves: ['experimental', 'surrealism'], theme: 'cosmic', budget: 1, minLevel: 4, outfit: '#f2f0ea', hair: '#5a4632' },
  { id: 'duret', name: 'Hélène Duret', archetype: 'collector', personality: 'bargain', loves: ['impressionism', 'expressionism'], theme: 'landscape', budget: 2, minLevel: 2, outfit: '#5b4a8a', hair: '#8a5a2b', female: true },
  { id: 'reyes', name: 'Sofia Reyes-Whitmore', archetype: 'billionaire', personality: 'tycoon', loves: ['impressionism', 'classical'], theme: 'seascape', budget: 1.3, minLevel: 5, outfit: '#0f3d3e', hair: '#2a1a12', female: true },
];

// Fictional historical artists whose works appear at auction.
export const OLD_MASTERS = [
  { name: 'Caspian Moreau', years: '1841–1903', style: 'impressionism', themes: ['landscape', 'seascape'], fame: 1.0 },
  { name: 'Isabella van Oort', years: '1612–1671', style: 'classical', themes: ['portrait', 'stilllife'], fame: 1.3 },
  { name: 'Ludovico Serra', years: '1488–1540', style: 'classical', themes: ['mythology', 'portrait'], fame: 1.8 },
  { name: 'Edvard Lind', years: '1866–1931', style: 'expressionism', themes: ['portrait', 'cityscape'], fame: 1.2 },
  { name: 'Marguerite Allard', years: '1898–1979', style: 'surrealism', themes: ['landscape', 'portrait'], fame: 1.1 },
  { name: 'Piet Hendriks', years: '1880–1951', style: 'modern', themes: ['architecture', 'cityscape'], fame: 1.15 },
  { name: 'Nadia Volkova', years: '1903–1970', style: 'abstract', themes: ['cosmic', 'nature'], fame: 0.95 },
  { name: 'Thomas Whitcombe', years: '1790–1862', style: 'realism', themes: ['landscape', 'seascape'], fame: 0.9 },
  { name: 'Kenji Arata', years: 'b. 1979', style: 'experimental', themes: ['cosmic', 'cityscape'], fame: 0.8 },
];
